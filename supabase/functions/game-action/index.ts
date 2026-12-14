import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  DEFAULT_PLAYER_CAPACITY,
  MAX_PLAYER_CAPACITY,
  canPlayWord,
  createLetterDeck,
  drawLetter,
  drawPenaltyLetter,
  drawSpecial,
  MAX_SPECIALS,
  SPECIAL_DRAW_CHANCE,
  specialNeedsTarget,
  THEMES_BY_MODE,
  isResponseAccepted,
  isSpecialCard,
  penaltyForLetter,
  pickTheme,
  SPECIAL_CARDS,
  type SpecialCard,
} from "../_shared/game-rules.ts";

const GAME_DURATION_SECONDS = 30 * 60;
const EXTEND_SECONDS = 15 * 60;
const TARGETING_SECONDS = 10;
const TURN_EXTENSION_SECONDS = 10;
const STALE_GAME_TTL_SECONDS = 24 * 60 * 60;
const MUSIC_PREFS = ["off", "synth", "radio"];
const RADIO_STATION_IDS = ["fip", "fip-jazz", "fip-groove", "fip-electro", "fip-reggae"];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Game = {
  id: string;
  code: string;
  host_id: string;
  status: "lobby" | "playing" | "voting" | "finished";
  current_theme: string | null;
  theme_history: string[];
  enabled_specials: string[] | null;
  vote_seconds: number | null;
  theme_mode: string | null;
  current_player_id: string | null;
  direction: number;
  turn_seconds: number;
  max_players: number;
  turn_deadline: string | null;
  vote_deadline: string | null;
  ends_at: string | null;
  turn_number: number;
  turns_in_theme: number;
  music_pref: string | null;
  radio_station: string | null;
  response: ResponseState | null;
  winner_id: string | null;
  created_at: string;
  updated_at: string;
};

type Player = {
  id: string;
  game_id: string;
  user_id: string;
  display_name: string;
  seat: number;
  letter_count: number;
  special_count: number;
  special_blocked: boolean;
  rejoin_token?: string | null;
};

type Hand = {
  player_id: string;
  game_id: string;
  user_id: string;
  letters: string[];
  specials: string[];
};

type ResponseState = {
  player_id: string;
  word: string;
  letter: string | null;
  joker_used: boolean;
  extra_discard: string | null;
  penalty_targets?: string[];
  special_card?: string;
  special_targets?: string[];
  penalties_pending?: boolean;
  votes: Record<string, boolean>;
};

class GameLockBusyError extends Error {}

const RATE_LIMITS: Array<{ action: string; max: number; windowMs: number; message: string }> = [
  { action: "create_room", max: 5, windowMs: 10 * 60_000, message: "Trop de salles créées. Réessaie plus tard." },
  { action: "join_room", max: 20, windowMs: 60_000, message: "Trop de tentatives de connexion. Réessaie dans un instant." },
  { action: "vote", max: 40, windowMs: 60_000, message: "Ralentis un peu. Réessaie dans un instant." },
  { action: "play_word", max: 40, windowMs: 60_000, message: "Ralentis un peu. Réessaie dans un instant." },
  { action: "play_special", max: 40, windowMs: 60_000, message: "Ralentis un peu. Réessaie dans un instant." },
  { action: "rejoin_room", max: 10, windowMs: 60_000, message: "Trop de tentatives de reconnexion. Réessaie dans un instant." },
];
const recentAttempts = new Map<string, number[]>();

function isRateLimited(action: string, userId: string): string | null {
  const rule = RATE_LIMITS.find((entry) => entry.action === action);
  if (!rule) return null;
  const now = Date.now();
  const key = `${action}:${userId}`;
  const timestamps = (recentAttempts.get(key) ?? []).filter((time) => now - time < rule.windowMs);
  if (timestamps.length >= rule.max) return rule.message;
  timestamps.push(now);
  recentAttempts.set(key, timestamps);
  return null;
}

const MAX_ACTIVE_LOBBIES_PER_HOST = 3;
const MAX_ROOMS_PER_HOST_PER_HOUR = 10;
const INTERNAL_ERROR_PATTERN = /duplicate key|violates|relation |column |permission|row-level|service_role|schema|JWT|pg_|invalid input|unexpected/i;

function messageForClient(error: unknown): string {
  if (!(error instanceof Error)) return "Une erreur inattendue est survenue.";
  if (INTERNAL_ERROR_PATTERN.test(error.message)) return "Une erreur inattendue est survenue. Réessaie.";
  return error.message;
}

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured.");
}
const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function respond(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function requireOk<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

async function getGame(gameId: string): Promise<Game> {
  return requireOk(await admin.from("games").select("*").eq("id", gameId).single()) as Game;
}

async function getPlayers(gameId: string): Promise<Player[]> {
  const players = requireOk(
    await admin.from("game_players").select("*").eq("game_id", gameId).order("seat"),
  ) as Player[];
  return players.map((player) => ({ ...player, rejoin_token: undefined }));
}

async function insertPlayerRow(gameId: string, userId: string, name: string, seat: number): Promise<Player> {
  const token = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  const withToken = await admin.from("game_players").insert({
    game_id: gameId, user_id: userId, display_name: name, seat, rejoin_token: token,
  }).select("*").single();
  if (!withToken.error) return withToken.data as Player;
  const withoutToken = await admin.from("game_players").insert({
    game_id: gameId, user_id: userId, display_name: name, seat,
  }).select("*").single();
  return requireOk(withoutToken) as Player;
}

async function getMember(gameId: string, userId: string): Promise<Player> {
  const member = await admin.from("game_players")
    .select("*").eq("game_id", gameId).eq("user_id", userId).maybeSingle();
  if (member.error) throw new Error(member.error.message);
  if (!member.data) throw new Error("Tu ne fais pas partie de cette partie.");
  return member.data as Player;
}

async function getHand(player: Player): Promise<Hand> {
  return requireOk(
    await admin.from("player_hands").select("*").eq("player_id", player.id).single(),
  ) as Hand;
}

async function getDeck(gameId: string): Promise<string[]> {
  const result = await admin.from("game_decks").select("letters").eq("game_id", gameId).single();
  if (result.error) throw new Error(result.error.message);
  return result.data.letters as string[];
}

async function saveDeck(gameId: string, letters: string[]): Promise<void> {
  const result = await admin.from("game_decks").update({ letters }).eq("game_id", gameId);
  if (result.error) throw new Error(result.error.message);
}

async function saveHand(hand: Hand): Promise<void> {
  requireOk(await admin.from("player_hands").update({
    letters: hand.letters,
    specials: hand.specials,
  }).eq("player_id", hand.player_id));
  requireOk(await admin.from("game_players").update({
    letter_count: hand.letters.length,
    special_count: hand.specials.length,
  }).eq("id", hand.player_id));
}

async function saveGame(gameId: string, changes: Partial<Game>): Promise<Game> {
  return requireOk(
    await admin.from("games").update(changes).eq("id", gameId).select("*").single(),
  ) as Game;
}

async function withGameLock<T>(gameId: string, operation: () => Promise<T>): Promise<T> {
  const token = crypto.randomUUID();
  const acquired = await admin.rpc("acquire_game_action_lock", {
    target_game_id: gameId,
    lock_token: token,
  });
  if (acquired.error) throw new Error(acquired.error.message);
  if (!acquired.data) throw new GameLockBusyError("Une action est déjà en cours. Réessaie dans un instant.");
  try {
    return await operation();
  } finally {
    const released = await admin.rpc("release_game_action_lock", {
      target_game_id: gameId,
      lock_token: token,
    });
    if (released.error) throw new Error(released.error.message);
  }
}

async function drawToHand(game: Game, player: Player, count = 1): Promise<Game> {
  const hand = await getHand(player);
  const deck = await getDeck(game.id);
  const enabledSpecials = game.enabled_specials ?? SPECIAL_CARDS;
  for (let i = 0; i < count; i += 1) {
    if (
      hand.specials.length < MAX_SPECIALS &&
      enabledSpecials.length > 0 &&
      Math.random() < SPECIAL_DRAW_CHANCE
    ) {
      hand.specials.push(drawSpecial(enabledSpecials));
      continue;
    }
    const drawn = drawLetter(deck);
    hand.letters.push(drawn.letter);
    deck.splice(0, deck.length, ...drawn.deck);
  }
  await saveHand(hand);
  await saveDeck(game.id, deck);
  return game;
}

async function finishIfWon(game: Game): Promise<Game> {
  const players = await getPlayers(game.id);
  const winner = players.find((player) => player.letter_count === 0);
  if (!winner) return game;
  return await saveGame(game.id, {
    status: "finished",
    winner_id: winner.id,
    current_player_id: null,
    turn_deadline: null,
    vote_deadline: null,
  });
}

async function advanceTurn(game: Game, activePlayerId: string): Promise<Game> {
  const players = await getPlayers(game.id);
  const currentIndex = players.findIndex((player) => player.id === activePlayerId);
  if (currentIndex < 0 || players.length === 0) throw new Error("Impossible de déterminer le prochain tour.");

  const active = players[currentIndex];
  if (active.special_blocked) {
    const result = await admin.from("game_players")
      .update({ special_blocked: false }).eq("id", active.id);
    if (result.error) throw new Error(result.error.message);
  }

  const nextIndex = (currentIndex + (game.direction === 1 ? 1 : -1) + players.length) % players.length;
  const turnsInTheme = game.turns_in_theme + 1;
  const themeChanges = turnsInTheme >= players.length;
  const usedThemes = game.theme_history ?? [];
  let nextTheme = game.current_theme;
  let themeHistory = usedThemes;
  if (themeChanges) {
    nextTheme = pickTheme(game.theme_mode ?? "normal", usedThemes);
    themeHistory = usedThemes.includes(nextTheme)
      ? [nextTheme]
      : [...usedThemes, nextTheme];
  }
  return await saveGame(game.id, {
    status: "playing",
    response: null,
    vote_deadline: null,
    current_player_id: players[nextIndex].id,
    current_theme: nextTheme,
    theme_history: themeHistory,
    turns_in_theme: themeChanges ? 0 : turnsInTheme,
    turn_number: game.turn_number + 1,
    turn_deadline: new Date(Date.now() + game.turn_seconds * 1000).toISOString(),
  });
}

async function finishVote(game: Game, deadlineExpired = false): Promise<Game> {
  if (!game.response || !game.current_player_id) throw new Error("Aucune réponse à valider.");
  const players = await getPlayers(game.id);
  const response = game.response;
  const eligibleVoters = players.length - 1;
  const approvals = Object.values(response.votes).filter(Boolean).length;
  const rejections = Object.values(response.votes).filter((vote) => !vote).length;
  const accepted = deadlineExpired
    ? (Object.keys(response.votes).length === 0 || approvals > rejections)
    : isResponseAccepted(approvals, eligibleVoters);
  const player = players.find((entry) => entry.id === response.player_id);
  if (!player) throw new Error("Le joueur actif est introuvable.");
  const penaltyTargets = response.penalty_targets ?? [];
  if (accepted && penaltyTargets.some(
    (targetId) => targetId === player.id || !players.some((entry) => entry.id === targetId),
  )) {
    throw new Error("Une cible de pénalité n’est plus disponible.");
  }

  if (accepted && penaltyTargets.length === 0 && penaltyForLetter(response.letter) > 0 && !response.penalties_pending) {
    return await saveGame(game.id, {
      response: { ...game.response, penalties_pending: true },
      vote_deadline: new Date(Date.now() + TARGETING_SECONDS * 1000).toISOString(),
    });
  }
  if (accepted) {
    const hand = await getHand(player);
    if (response.letter) {
      const index = hand.letters.indexOf(response.letter);
      if (index < 0) throw new Error("La lettre jouée n'est plus dans la main.");
      hand.letters.splice(index, 1);
    }
    if (response.joker_used) {
      const index = hand.specials.indexOf("joker");
      if (index < 0) throw new Error("Le joker n'est plus dans la main.");
      hand.specials.splice(index, 1);
    }
    if (response.extra_discard) {
      const index = hand.letters.indexOf(response.extra_discard);
      const cardIndex = hand.specials.indexOf("double_discard");
      if (index < 0 || cardIndex < 0) throw new Error("La double défausse n'est plus disponible.");
      hand.letters.splice(index, 1);
      hand.specials.splice(cardIndex, 1);
    }
    await saveHand(hand);
    if (response.special_card && (response.special_targets ?? []).length > 0) {
      const cardIndex = hand.specials.indexOf(response.special_card);
      if (cardIndex < 0) throw new Error("La carte spéciale n'est plus dans la main.");
      hand.specials.splice(cardIndex, 1);
      await saveHand(hand);
      for (const targetId of response.special_targets ?? []) {
        const target = players.find((entry) => entry.id === targetId);
        if (!target || target.id === player.id) throw new Error("La cible de la carte spéciale n'est plus disponible.");
        if (response.special_card === "forced_draw") {
          await drawToHand(game, target);
        } else if (response.special_card === "steal") {
          const targetHand = await getHand(target);
          if (targetHand.letters.length > 0) {
            const stealIndex = Math.floor(Math.random() * targetHand.letters.length);
            hand.letters.push(targetHand.letters.splice(stealIndex, 1)[0]);
            await saveHand(targetHand);
            await saveHand(hand);
          }
        } else if (response.special_card === "block") {
          const result = await admin.from("game_players")
            .update({ special_blocked: true }).eq("id", target.id);
          if (result.error) throw new Error(result.error.message);
        }
      }
    }
    const penaltyCount = penaltyForLetter(response.letter);
    let effectivePenaltyTargets = penaltyTargets;
    if (penaltyCount > 0 && effectivePenaltyTargets.length === 0) {
      const opponents = players.filter((entry) => entry.id !== player.id);
      effectivePenaltyTargets = Array.from({ length: penaltyCount }, () => opponents[Math.floor(Math.random() * opponents.length)].id);
    }
    const penaltiesByPlayer = new Map<string, number>();
    for (const targetId of effectivePenaltyTargets) {
      penaltiesByPlayer.set(targetId, (penaltiesByPlayer.get(targetId) ?? 0) + 1);
    }
    for (const [targetId, count] of penaltiesByPlayer) {
      const target = players.find((entry) => entry.id === targetId);
      if (!target) throw new Error("Un joueur ciblé n’est plus dans la partie.");
      await drawToHand(game, target, count);
    }
  } else {
    await drawToHand(game, player);
  }

  const afterEffect = await finishIfWon(game);
  if (afterEffect.status === "finished") return afterEffect;
  return await advanceTurn(afterEffect, response.player_id);
}

async function expireIfStale(game: Game): Promise<Game> {
  if (game.status === "finished") return game;
  const reference = game.status === "lobby" ? Date.parse(game.created_at) : Date.parse(game.updated_at);
  if (Number.isNaN(reference) || Date.now() - reference < STALE_GAME_TTL_SECONDS * 1000) return game;
  try {
    return await withGameLock(game.id, async () => {
      const current = await getGame(game.id);
      if (current.status === "finished") return current;
      return await saveGame(current.id, { status: "finished" });
    });
  } catch {
    return game;
  }
}

async function setRoomMusic(game: Game, player: Player, body: Record<string, unknown>): Promise<Game> {
  if (player.user_id !== game.host_id) throw new Error("Seul l'hôte choisit la musique de la salle.");
  const pref = typeof body.music_pref === "string" ? body.music_pref : "";
  if (!MUSIC_PREFS.includes(pref)) throw new Error("Source musicale inconnue.");
  const station = typeof body.radio_station === "string" ? body.radio_station : "";
  if (station && !RADIO_STATION_IDS.includes(station)) throw new Error("Station radio inconnue.");
  const changes: Partial<Game> = { music_pref: pref };
  if (station) changes.radio_station = station;
  return await saveGame(game.id, changes);
}

async function closeRoom(game: Game, player: Player): Promise<Game> {
  if (player.user_id !== game.host_id) throw new Error("Seul l’hôte peut fermer la salle.");
  if (game.status === "finished") throw new Error("La salle est déjà fermée.");
  return await saveGame(game.id, { status: "finished" });
}

async function gameState(gameId: string, userId: string): Promise<Record<string, unknown>> {
  const game = await getGame(gameId);
  const players = await getPlayers(gameId);
  const member = await getMember(gameId, userId);
  const hand = await getHand(member);
  return { game, players, player: member, hand };
}

function cleanName(value: unknown): string {
  if (typeof value !== "string") throw new Error("Indique un prénom ou un pseudo.");
  const name = value.trim();
  if (name.length < 2 || name.length > 18) throw new Error("Le pseudo doit contenir 2 à 18 caractères.");
  return name;
}

async function createOrJoin(action: string, body: Record<string, unknown>, userId: string) {
  if (action === "create_room") {
    const name = cleanName(body.name);
    const seconds = Number(body.turn_seconds ?? 30);
    if (![15, 20, 30, 45, 60].includes(seconds)) throw new Error("Durée de tour invalide.");
    const rawSpecials = body.enabled_specials ?? SPECIAL_CARDS;
    if (!Array.isArray(rawSpecials) || rawSpecials.length === 0 || rawSpecials.some((card) => typeof card !== "string" || !isSpecialCard(card))) {
      throw new Error("Sélection de cartes spéciales invalide.");
    }
    const enabledSpecials = [...new Set(rawSpecials as string[])];
    const voteSeconds = Number(body.vote_seconds ?? 8);
    if (![5, 8, 12, 20].includes(voteSeconds)) throw new Error("Temps de validation invalide.");
    const themeMode = typeof body.theme_mode === "string" && body.theme_mode in THEMES_BY_MODE ? body.theme_mode : "normal";
    const activeLobbies = await admin.from("games")
      .select("id", { count: "exact", head: true })
      .eq("host_id", userId).eq("status", "lobby");
    if (activeLobbies.error) throw new Error(activeLobbies.error.message);
    if ((activeLobbies.count ?? 0) >= MAX_ACTIVE_LOBBIES_PER_HOST) {
      throw new Error(`Vous avez déjà ${MAX_ACTIVE_LOBBIES_PER_HOST} salles en attente.`);
    }
    const recentRooms = await admin.from("games")
      .select("id", { count: "exact", head: true })
      .eq("host_id", userId)
      .gte("created_at", new Date(Date.now() - 3_600_000).toISOString());
    if (recentRooms.error) throw new Error(recentRooms.error.message);
    if ((recentRooms.count ?? 0) >= MAX_ROOMS_PER_HOST_PER_HOUR) {
      throw new Error("Trop de salles créées cette heure. Réessaie plus tard.");
    }
    const code = crypto.randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase();
    const game = requireOk(await admin.from("games").insert({
      code,
      host_id: userId,
      turn_seconds: seconds,
      enabled_specials: enabledSpecials,
      vote_seconds: voteSeconds,
      theme_mode: themeMode,
      max_players: DEFAULT_PLAYER_CAPACITY,
    }).select("*").single()) as Game;
    const player = await insertPlayerRow(game.id, userId, name, 0);
    requireOk(await admin.from("player_hands").insert({
      player_id: player.id, game_id: game.id, user_id: userId,
    }));
    requireOk(await admin.from("game_decks").insert({ game_id: game.id }));
    return await gameState(game.id, userId);
  }

  if (action === "rejoin_room") {
    const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
    if (code.length !== 6) throw new Error("Le code de partie doit contenir 6 caractères.");
    const key = typeof body.rejoin_key === "string" ? body.rejoin_key.trim() : "";
    if (!key) throw new Error("Il faut ta clé de reprise pour te reconnecter.");
    const gameResult = await admin.from("games").select("*").eq("code", code).maybeSingle();
    if (gameResult.error) throw new Error(gameResult.error.message);
    const foundGame = gameResult.data as Game | null;
    if (!foundGame) throw new Error("Aucune partie avec ce code.");
    const freshGame = await expireIfStale(foundGame);
    if (freshGame.status === "finished") throw new Error("Cette partie est terminée ou expirée.");
    const playerResult = await admin.from("game_players")
      .select("*").eq("game_id", freshGame.id).eq("rejoin_token", key).maybeSingle();
    if (playerResult.error) throw new Error(playerResult.error.message);
    const rejoining = playerResult.data as Player | null;
    if (!rejoining) throw new Error("Clé de reprise invalide pour cette salle.");
    const selfRow = await admin.from("game_players")
      .select("id").eq("game_id", freshGame.id).eq("user_id", userId).maybeSingle();
    if (selfRow.error) throw new Error(selfRow.error.message);
    if (selfRow.data) return await gameState(freshGame.id, userId);
    if (rejoining.user_id !== userId) {
      const movedPlayer = requireOk(await admin.from("game_players")
        .update({ user_id: userId }).eq("id", rejoining.id).select("*").single()) as Player;
      requireOk(await admin.from("player_hands")
        .update({ user_id: userId }).eq("player_id", movedPlayer.id));
    }
    return await gameState(freshGame.id, userId);
  }

  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  if (code.length !== 6) throw new Error("Le code de partie doit contenir 6 caractères.");
  const gameResult = await admin.from("games").select("*").eq("code", code).maybeSingle();
  if (gameResult.error) throw new Error(gameResult.error.message);
  const foundGame = gameResult.data as Game | null;
  if (!foundGame || foundGame.status !== "lobby") throw new Error("Cette salle est introuvable ou déjà commencée.");
  return await withGameLock(foundGame.id, async () => {
    const game = await getGame(foundGame.id);
    if (game.status !== "lobby") throw new Error("Cette salle est introuvable ou déjà commencée.");
    const current = await admin.from("game_players")
      .select("*").eq("game_id", game.id).eq("user_id", userId).maybeSingle();
    if (current.error) throw new Error(current.error.message);
    if (current.data) return await gameState(game.id, userId);
    const players = await getPlayers(game.id);
    if (players.length >= game.max_players) {
      throw new Error(`Cette salle est complète (${game.max_players} places).`);
    }
    const player = await insertPlayerRow(game.id, userId, cleanName(body.name), players.length);
    requireOk(await admin.from("player_hands").insert({
      player_id: player.id, game_id: game.id, user_id: userId,
    }));
    return await gameState(game.id, userId);
  });
}

async function increaseCapacity(game: Game, caller: Player): Promise<Game> {
  if (game.status !== "lobby") throw new Error("La capacité ne peut changer que dans la salle d'attente.");
  if (game.host_id !== caller.user_id) throw new Error("Seul l'hôte peut ajouter une place.");
  if (game.max_players >= MAX_PLAYER_CAPACITY) {
    throw new Error(`La capacité maximale est de ${MAX_PLAYER_CAPACITY} joueurs.`);
  }
  return await saveGame(game.id, { max_players: game.max_players + 1 });
}

async function startGame(game: Game, caller: Player): Promise<Game> {
  if (game.status !== "lobby") throw new Error("Cette partie a déjà commencé.");
  if (game.host_id !== caller.user_id) throw new Error("Seul l'hôte peut lancer la partie.");
  const players = await getPlayers(game.id);
  if (players.length < 2) throw new Error("Il faut au moins 2 joueurs pour commencer.");
  const deck = createLetterDeck(players.length);
  const startingPenaltyLetters = new Map<string, string>();
  for (const player of players) {
    const drawn = drawPenaltyLetter(deck, players.length);
    startingPenaltyLetters.set(player.id, drawn.letter);
    deck.splice(0, deck.length, ...drawn.deck);
  }
  for (const player of players) {
    const hand = await getHand(player);
    const penaltyLetter = startingPenaltyLetters.get(player.id);
    if (!penaltyLetter) throw new Error("Impossible de distribuer une lettre à pénalité.");
    hand.letters.push(penaltyLetter);
    for (let i = 1; i < 8; i += 1) {
      const drawn = drawLetter(deck);
      hand.letters.push(drawn.letter);
      deck.splice(0, deck.length, ...drawn.deck);
    }
    hand.specials.push(drawSpecial(game.enabled_specials ?? SPECIAL_CARDS));
    await saveHand(hand);
  }
  await saveDeck(game.id, deck);
  const starter = players[Math.floor(Math.random() * players.length)];
  const initialTheme = pickTheme(game.theme_mode ?? "normal");
  return await saveGame(game.id, {
    status: "playing",
    current_theme: initialTheme,
    theme_history: [initialTheme],
    current_player_id: starter.id,
    turn_number: 1,
    turns_in_theme: 0,
    direction: 1,
    turn_deadline: new Date(Date.now() + game.turn_seconds * 1000).toISOString(),
    ends_at: new Date(Date.now() + GAME_DURATION_SECONDS * 1000).toISOString(),
  });
}

async function submitWord(game: Game, player: Player, body: Record<string, unknown>): Promise<Game> {
  if (game.status !== "playing" || game.current_player_id !== player.id) {
    throw new Error("Ce n'est pas ton tour.");
  }
  if (game.turn_deadline && Date.now() >= Date.parse(game.turn_deadline)) {
    throw new Error("Le temps est écoulé.");
  }
  const hand = await getHand(player);
  const word = typeof body.word === "string" ? body.word.trim() : "";
  const letter = typeof body.letter === "string" ? body.letter.toUpperCase() : null;
  const jokerUsed = letter === null;
  const extraDiscard = typeof body.extra_discard === "string" ? body.extra_discard.toUpperCase() : null;
  const penaltyCount = penaltyForLetter(letter);
  const rawPenaltyTargets = body.penalty_targets ?? [];
  if (!Array.isArray(rawPenaltyTargets) || rawPenaltyTargets.some((targetId) => typeof targetId !== "string")) {
    throw new Error("Choisis un joueur pour chaque pénalité.");
  }
  const penaltyTargets = rawPenaltyTargets as string[];
  if (penaltyTargets.length > 0 && penaltyTargets.length !== penaltyCount) {
    throw new Error(`Cette lettre inflige ${penaltyCount} pioche(s) aux adversaires.`);
  }
  if (penaltyCount > 0 && penaltyTargets.length > 0) {
    const opponents = (await getPlayers(game.id)).filter((entry) => entry.id !== player.id);
    if (penaltyTargets.some((targetId) => !opponents.some((opponent) => opponent.id === targetId))) {
      throw new Error("Choisis uniquement des adversaires de cette partie.");
    }
  }
  if (!canPlayWord(word, letter, hand.specials.includes("joker"))) {
    throw new Error("Le mot doit faire au moins 2 lettres et commencer par une lettre de ta main, ou utiliser un joker.");
  }
  if (letter && !hand.letters.includes(letter)) throw new Error("Cette lettre n'est pas dans ta main.");
  if (jokerUsed && !hand.specials.includes("joker")) throw new Error("Tu n'as pas de joker.");
  if (extraDiscard && (
    !hand.letters.includes(extraDiscard) ||
    (letter === extraDiscard && hand.letters.filter((entry) => entry === extraDiscard).length < 2) ||
    !hand.specials.includes("double_discard")
  )) {
    throw new Error("La double défausse ou cette lettre n'est pas disponible.");
  }
  const rawSpecialCard = typeof body.special_card === "string" ? body.special_card : "";
  const rawSpecialTargets = body.special_targets ?? [];
  let specialCard = "";
  let specialTargets: string[] = [];
  if (rawSpecialCard) {
    if (!isSpecialCard(rawSpecialCard)) throw new Error("Cette carte spéciale n'existe pas.");
    if (!(game.enabled_specials ?? SPECIAL_CARDS).includes(rawSpecialCard)) {
      throw new Error("Cette carte est désactivée dans cette partie.");
    }
    if (!specialNeedsTarget(rawSpecialCard)) {
      throw new Error("Cette carte se joue seule, pas avec une réponse.");
    }
    if (!hand.specials.includes(rawSpecialCard)) throw new Error("Tu ne possèdes pas cette carte.");
    if (player.special_blocked) throw new Error("Tu ne peux pas jouer de carte spéciale pendant ce tour.");
    if (Array.isArray(rawSpecialTargets) && rawSpecialTargets.length > 0) {
      if (rawSpecialTargets.some((targetId) => typeof targetId !== "string")) {
        throw new Error("Choisis un adversaire pour la carte spéciale.");
      }
      specialTargets = [...new Set(rawSpecialTargets as string[])];
      if (specialTargets.length !== 1) throw new Error("Choisis exactement un adversaire pour cette carte.");
      const opponents = (await getPlayers(game.id)).filter((entry) => entry.id !== player.id);
      if (specialTargets.some((targetId) => !opponents.some((opponent) => opponent.id === targetId))) {
        throw new Error("La cible de la carte spéciale doit être un adversaire.");
      }
    }
    specialCard = rawSpecialCard;
  }
  return await saveGame(game.id, {
    status: "voting",
    response: {
      player_id: player.id,
      word,
      letter,
      joker_used: jokerUsed,
      extra_discard: extraDiscard,
      penalty_targets: penaltyTargets,
      special_card: specialCard || undefined,
      special_targets: specialTargets.length ? specialTargets : undefined,
      votes: {},
    },
    vote_deadline: new Date(Date.now() + (game.vote_seconds ?? 8) * 1000).toISOString(),
  });
}

async function choosePenaltyTargets(game: Game, player: Player, body: Record<string, unknown>): Promise<Game> {
  if (game.status !== "voting" || !game.response) throw new Error("Aucune réponse à compléter.");
  if (game.response.player_id !== player.id) throw new Error("Seul le joueur actif choisit les cibles.");
  const count = penaltyForLetter(game.response.letter);
  if (count === 0) throw new Error("Cette lettre n'inflige pas de pioche.");
  const rawTargets = body.targets ?? [];
  if (!Array.isArray(rawTargets) || rawTargets.length !== count || rawTargets.some((targetId) => typeof targetId !== "string")) {
    throw new Error(`Cette lettre inflige ${count} pioche(s) à distribuer.`);
  }
  const targets = rawTargets as string[];
  const opponents = (await getPlayers(game.id)).filter((entry) => entry.id !== player.id);
  if (targets.some((targetId) => !opponents.some((opponent) => opponent.id === targetId))) {
    throw new Error("Les cibles doivent être des adversaires.");
  }
  return await saveGame(game.id, {
    response: { ...game.response, penalty_targets: targets },
  });
}

async function chooseSpecialTarget(game: Game, player: Player, body: Record<string, unknown>): Promise<Game> {
  if (game.status !== "voting" || !game.response) throw new Error("Aucune réponse à compléter.");
  if (game.response.player_id !== player.id) throw new Error("Seul le joueur actif choisit la cible.");
  if (!game.response.special_card || !specialNeedsTarget(game.response.special_card)) {
    throw new Error("Cette réponse n'a pas de carte spéciale à cibler.");
  }
  const rawTargets = body.targets ?? [];
  if (!Array.isArray(rawTargets) || rawTargets.length !== 1 || rawTargets.some((targetId) => typeof targetId !== "string")) {
    throw new Error("Choisis exactement un adversaire pour cette carte.");
  }
  const targets = [...new Set(rawTargets as string[])];
  const opponents = (await getPlayers(game.id)).filter((entry) => entry.id !== player.id);
  if (targets.some((targetId) => !opponents.some((opponent) => opponent.id === targetId))) {
    throw new Error("La cible de la carte spéciale doit être un adversaire.");
  }
  return await saveGame(game.id, {
    response: { ...game.response, special_targets: targets },
  });
}

async function playSpecial(game: Game, player: Player, body: Record<string, unknown>): Promise<Game> {
  if (game.status !== "playing" || game.current_player_id !== player.id) {
    throw new Error("Ce n'est pas ton tour.");
  }
  if (game.turn_deadline && Date.now() >= Date.parse(game.turn_deadline)) {
    throw new Error("Le temps est écoulé.");
  }
  if (player.special_blocked) throw new Error("Tu ne peux pas jouer de carte spéciale pendant ce tour.");
  const hand = await getHand(player);
  const card = typeof body.card === "string" ? body.card : "";
  if (!isSpecialCard(card)) {
    throw new Error("Cette carte se joue avec une réponse, ou n'existe pas.");
  }
  if (!(game.enabled_specials ?? SPECIAL_CARDS).includes(card)) {
    throw new Error("Cette carte est désactivée dans cette partie.");
  }
  const cardIndex = hand.specials.indexOf(card);
  if (cardIndex < 0) throw new Error("Tu ne possèdes pas cette carte.");
  if (card === "joker") {
    if (body.mode !== "avoid_penalty") throw new Error("Joue le joker avec un mot, ou utilise-le pour éviter une pénalité.");
    hand.specials.splice(cardIndex, 1);
    await saveHand(hand);
    const afterEffect = await finishIfWon(game);
    if (afterEffect.status === "finished") return afterEffect;
    return await advanceTurn(afterEffect, player.id);
  }
  if (card === "double_discard") {
    if (body.mode !== "empty_hand" || hand.letters.length > 0) {
      throw new Error("Joue la double défausse avec un mot.");
    }
    hand.specials.splice(cardIndex, 1);
    await saveHand(hand);
    const afterEffect = await finishIfWon(game);
    if (afterEffect.status === "finished") return afterEffect;
    return await advanceTurn(afterEffect, player.id);
  }
  const players = await getPlayers(game.id);
  const targetId = typeof body.target_id === "string" ? body.target_id : "";
  const target = players.find((entry) => entry.id === targetId);
  if (["forced_draw", "steal", "block"].includes(card) && (!target || target.id === player.id)) {
    throw new Error("Choisis un autre joueur.");
  }
  hand.specials.splice(cardIndex, 1);

  let updatedGame = game;
  if (card === "exchange") {
    if (hand.letters.length === 0) {
      if (body.mode !== "empty_hand") throw new Error("Tu n'as aucune lettre à échanger.");
    } else {
      const letter = typeof body.letter === "string" ? body.letter.toUpperCase() : "";
      const index = hand.letters.indexOf(letter);
      if (index < 0) throw new Error("Choisis une lettre de ta main à échanger.");
      hand.letters.splice(index, 1);
      const drawn = drawLetter(await getDeck(game.id));
      hand.letters.push(drawn.letter);
      await saveDeck(game.id, drawn.deck);
    }
  } else if (card === "forced_draw" && target) {
    updatedGame = await drawToHand(game, target);
  } else if (card === "steal" && target) {
    const targetHand = await getHand(target);
    if (targetHand.letters.length > 0) {
      const index = Math.floor(Math.random() * targetHand.letters.length);
      hand.letters.push(targetHand.letters.splice(index, 1)[0]);
      await saveHand(targetHand);
    }
  } else if (card === "reverse") {
    updatedGame = await saveGame(game.id, { direction: game.direction * -1 });
  } else if (card === "block" && target) {
    const result = await admin.from("game_players")
      .update({ special_blocked: true }).eq("id", target.id);
    if (result.error) throw new Error(result.error.message);
  }
  await saveHand(hand);
  if (card === "pass") {
    // A pass ends the turn without drawing a penalty.
  }
  const afterEffect = await finishIfWon(updatedGame);
  if (afterEffect.status === "finished") return afterEffect;
  return await advanceTurn(afterEffect, player.id);
}

async function finishByTime(game: Game): Promise<Game> {
  const players = await getPlayers(game.id);
  const ranked = [...players].sort((a, b) => a.letter_count - b.letter_count || a.seat - b.seat);
  const winner = ranked[0] ?? null;
  return await saveGame(game.id, {
    status: "finished",
    winner_id: winner ? winner.id : null,
    current_player_id: null,
    turn_deadline: null,
    vote_deadline: null,
  });
}

async function extendTurn(game: Game, player: Player): Promise<Game> {
  if (game.status !== "playing" || game.current_player_id !== player.id) throw new Error("Ce n'est pas ton tour.");
  const base = game.turn_deadline ? Date.parse(game.turn_deadline) : Date.now();
  return await saveGame(game.id, {
    turn_deadline: new Date(base + TURN_EXTENSION_SECONDS * 1000).toISOString(),
  });
}

async function extendGame(game: Game, player: Player): Promise<Game> {
  if (game.status !== "playing" && game.status !== "voting") throw new Error("La partie n'est pas en cours.");
  if (game.host_id !== player.user_id) throw new Error("Seul l'hôte peut prolonger la partie.");
  const base = Math.max(Date.now(), game.ends_at ? Date.parse(game.ends_at) : 0);
  return await saveGame(game.id, {
    ends_at: new Date(base + EXTEND_SECONDS * 1000).toISOString(),
  });
}

async function timeoutTurn(game: Game): Promise<Game> {
  const now = Date.now();
  if (game.ends_at && now >= Date.parse(game.ends_at)) {
    return await finishByTime(game);
  }
  if (game.status === "voting") {
    if (!game.vote_deadline || now < Date.parse(game.vote_deadline)) {
      throw new Error("Le vote est toujours en cours.");
    }
    return await finishVote(game, true);
  }
  if (game.status !== "playing" || !game.current_player_id) throw new Error("Aucun tour à terminer.");
  if (!game.turn_deadline || now < Date.parse(game.turn_deadline)) throw new Error("Le temps n'est pas écoulé.");
  const player = (await getPlayers(game.id)).find((entry) => entry.id === game.current_player_id);
  if (!player) throw new Error("Le joueur actif est introuvable.");
  const updatedGame = await drawToHand(game, player);
  return await advanceTurn(updatedGame, player.id);
}

async function passTurn(game: Game, player: Player): Promise<Game> {
  if (game.status !== "playing" || game.current_player_id !== player.id) {
    throw new Error("Ce n'est pas ton tour.");
  }
  if (game.turn_deadline && Date.now() >= Date.parse(game.turn_deadline)) {
    return await timeoutTurn(game);
  }
  const updatedGame = await drawToHand(game, player);
  return await advanceTurn(updatedGame, player.id);
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return respond({ error: "Méthode non autorisée." }, 405);

  try {
    const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) return respond({ error: "Connexion requise." }, 401);
    const auth = await admin.auth.getUser(token);
    if (auth.error || !auth.data.user) return respond({ error: "Session invalide." }, 401);
    const userId = auth.data.user.id;
    const body = await request.json() as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";
    if (action !== "get_state") {
      const limitMessage = isRateLimited(action, userId);
      if (limitMessage) return respond({ error: limitMessage }, 429);
    }

    if (action === "create_room" || action === "join_room" || action === "rejoin_room") {
      return respond(await createOrJoin(action, body, userId));
    }
    if (typeof body.game_id !== "string") throw new Error("Partie introuvable.");
    const accessibleGame = await getGame(body.game_id);
    await getMember(accessibleGame.id, userId);
    if (action === "get_state") {
      const freshGame = await expireIfStale(accessibleGame);
      return respond(await gameState(freshGame.id, userId));
    }
    return respond(await withGameLock(body.game_id, async () => {
      const game = await getGame(body.game_id as string);
      const player = await getMember(game.id, userId);

      let updatedGame = game;
      switch (action) {
        case "start":
          updatedGame = await startGame(game, player);
          break;
        case "play_word":
          updatedGame = await submitWord(game, player, body);
          break;
        case "play_special":
          updatedGame = await playSpecial(game, player, body);
          break;
        case "special_targets":
          updatedGame = await chooseSpecialTarget(game, player, body);
          break;
        case "penalty_targets":
          updatedGame = await choosePenaltyTargets(game, player, body);
          break;
        case "increase_capacity":
          updatedGame = await increaseCapacity(game, player);
          break;
        case "vote": {
          if (game.status !== "voting" || !game.response) throw new Error("Aucune réponse à voter.");
          if (player.id === game.response.player_id) throw new Error("Tu ne peux pas voter pour ta propre réponse.");
          if (game.vote_deadline && Date.now() >= Date.parse(game.vote_deadline)) {
            updatedGame = await finishVote(game, true);
            break;
          }
          if (typeof body.approve !== "boolean") throw new Error("Choisis d'approuver ou de contester.");
          if (game.response.votes[player.id] !== undefined) throw new Error("Tu as déjà voté.");
          const votes = { ...game.response.votes, [player.id]: body.approve };
          updatedGame = await saveGame(game.id, {
            response: { ...game.response, votes },
          });
          const voterCount = (await getPlayers(game.id)).length - 1;
          if (Object.keys(votes).length >= voterCount) updatedGame = await finishVote(updatedGame);
          break;
        }
        case "timeout":
          updatedGame = await timeoutTurn(game);
          break;
        case "extend_time":
          updatedGame = await extendGame(game, player);
          break;
        case "extend_turn":
          updatedGame = await extendTurn(game, player);
          break;
        case "pass_turn":
          updatedGame = await passTurn(game, player);
          break;
        case "close_room":
          updatedGame = await closeRoom(game, player);
          break;
        case "set_music":
          updatedGame = await setRoomMusic(game, player, body);
          break;
        default:
          throw new Error("Action inconnue.");
      }
      return await gameState(updatedGame.id, userId);
    }));
  } catch (error) {
    const message = messageForClient(error);
    return respond({ error: message }, error instanceof GameLockBusyError ? 409 : 400);
  }
});
