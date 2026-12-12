import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  LETTER_COUNTS,
  ROOM_CODE_LENGTH,
  canPlayWord,
  drawLetter,
  drawSpecial,
  generateRoomCode,
  hasApprovalMajority,
  isSpecialCard,
  penaltyForLetter,
  pickTheme,
  type SpecialCard,
} from "../_shared/game-rules.ts";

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
  current_player_id: string | null;
  direction: number;
  turn_seconds: number;
  turn_deadline: string | null;
  vote_deadline: string | null;
  turn_number: number;
  turns_in_theme: number;
  response: ResponseState | null;
  winner_id: string | null;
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
  votes_summary?: { approvals: number; total: number };
  my_vote?: boolean;
};

class GameLockBusyError extends Error {}
class TechnicalError extends Error {}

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
  if (result.error) throw new TechnicalError(result.error.message);
  return result.data;
}

async function getGame(gameId: string): Promise<Game> {
  return requireOk(await admin.from("games").select("*").eq("id", gameId).single()) as Game;
}

async function getPlayers(gameId: string): Promise<Player[]> {
  return requireOk(
    await admin.from("game_players").select("*").eq("game_id", gameId).order("seat"),
  ) as Player[];
}

async function getMember(gameId: string, userId: string): Promise<Player> {
  const member = await admin.from("game_players")
    .select("*").eq("game_id", gameId).eq("user_id", userId).maybeSingle();
  if (member.error) throw new TechnicalError(member.error.message);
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
  if (result.error) throw new TechnicalError(result.error.message);
  return result.data.letters as string[];
}

async function saveDeck(gameId: string, letters: string[]): Promise<void> {
  const result = await admin.from("game_decks").update({ letters }).eq("game_id", gameId);
  if (result.error) throw new TechnicalError(result.error.message);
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
  if (acquired.error) throw new TechnicalError(acquired.error.message);
  if (!acquired.data) throw new GameLockBusyError("Une action est déjà en cours. Réessaie dans un instant.");
  try {
    return await operation();
  } finally {
    const released = await admin.rpc("release_game_action_lock", {
      target_game_id: gameId,
      lock_token: token,
    });
    if (released.error) throw new TechnicalError(released.error.message);
  }
}

async function drawToHand(game: Game, player: Player, count = 1): Promise<Game> {
  const hand = await getHand(player);
  const deck = await getDeck(game.id);
  for (let i = 0; i < count; i += 1) {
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
  const winner = players.find((player) => player.letter_count === 0 && player.special_count === 0);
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
    if (result.error) throw new TechnicalError(result.error.message);
  }

  const nextIndex = (currentIndex + (game.direction === 1 ? 1 : -1) + players.length) % players.length;
  const turnsInTheme = game.turns_in_theme + 1;
  const themeChanges = turnsInTheme >= players.length;
  return await saveGame(game.id, {
    status: "playing",
    response: null,
    vote_deadline: null,
    current_player_id: players[nextIndex].id,
    current_theme: themeChanges ? pickTheme(game.current_theme ?? undefined) : game.current_theme,
    turns_in_theme: themeChanges ? 0 : turnsInTheme,
    turn_number: game.turn_number + 1,
    turn_deadline: new Date(Date.now() + game.turn_seconds * 1000).toISOString(),
  });
}

async function finishVote(game: Game): Promise<Game> {
  if (!game.response || !game.current_player_id) throw new Error("Aucune réponse à valider.");
  const players = await getPlayers(game.id);
  const response = game.response;
  const eligibleVoters = players.length - 1;
  const summary = await getVoteSummary(game.id);
  const accepted = hasApprovalMajority(summary.approvals, eligibleVoters);
  const player = players.find((entry) => entry.id === response.player_id);
  if (!player) throw new Error("Le joueur actif est introuvable.");
  const penaltyTargets = response.penalty_targets ?? [];
  if (accepted && penaltyTargets.some(
    (targetId) => targetId === player.id || !players.some((entry) => entry.id === targetId),
  )) {
    throw new Error("Une cible de pénalité n’est plus disponible.");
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
    const penaltiesByPlayer = new Map<string, number>();
    for (const targetId of penaltyTargets) {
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

async function consumeRateLimit(key: string, maxCount: number, windowInterval: string): Promise<boolean> {
  const result = await admin.rpc("consume_rate_limit", {
    subject_key: key,
    max_count: maxCount,
    window_interval: windowInterval,
  });
  if (result.error) throw new TechnicalError(result.error.message);
  return result.data === true;
}

async function getVoteSummary(gameId: string): Promise<{ approvals: number; total: number }> {
  const result = await admin.from("game_votes").select("approve").eq("game_id", gameId);
  if (result.error) throw new TechnicalError(result.error.message);
  const rows = (result.data ?? []) as { approve: boolean }[];
  return { approvals: rows.filter((row) => row.approve).length, total: rows.length };
}

async function gameState(gameId: string, userId: string): Promise<Record<string, unknown>> {
  const game = await getGame(gameId);
  const players = await getPlayers(gameId);
  const member = players.find((player) => player.user_id === userId);
  if (!member) throw new Error("Tu ne fais pas partie de cette partie.");
  const hand = await getHand(member);
  let response = game.response;
  if (response && game.status === "voting") {
    const own = await admin.from("game_votes")
      .select("approve")
      .eq("game_id", gameId)
      .eq("voter_player_id", member.id)
      .maybeSingle();
    if (own.error) throw new TechnicalError(own.error.message);
    response = { ...response, my_vote: own.data?.approve ?? undefined };
  }
  return { game: { ...game, response }, players, player: member, hand };
}

function cleanName(value: unknown): string {
  if (typeof value !== "string") throw new Error("Indique un prénom ou un pseudo.");
  const name = value.trim();
  if (name.length < 2 || name.length > 18) throw new Error("Le pseudo doit contenir 2 à 18 caractères.");
  return name;
}

async function createOrJoin(action: string, body: Record<string, unknown>, userId: string) {
  if (action === "create_room") {
    if (!(await consumeRateLimit('create_room:' + userId, 5, "10 minutes"))) throw new Error("Trop de salles créées. Réessaie plus tard.");
    const name = cleanName(body.name);
    const seconds = Number(body.turn_seconds ?? 30);
    if (![20, 30, 45, 60].includes(seconds)) throw new Error("Durée de tour invalide.");
    const code = generateRoomCode();
    const game = requireOk(await admin.from("games").insert({
      code,
      host_id: userId,
      turn_seconds: seconds,
    }).select("*").single()) as Game;
    const player = requireOk(await admin.from("game_players").insert({
      game_id: game.id, user_id: userId, display_name: name, seat: 0,
    }).select("*").single()) as Player;
    requireOk(await admin.from("player_hands").insert({
      player_id: player.id, game_id: game.id, user_id: userId,
    }));
    requireOk(await admin.from("game_decks").insert({ game_id: game.id }));
    return await gameState(game.id, userId);
  }

  if (!(await consumeRateLimit('join_room:' + userId, 10, "10 minutes"))) throw new Error("Trop de tentatives de connexion. Réessaie plus tard.");
  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  if (code.length !== ROOM_CODE_LENGTH) throw new Error("Le code de partie doit contenir " + ROOM_CODE_LENGTH + " caractères.");
  const gameResult = await admin.from("games").select("*").eq("code", code).maybeSingle();
  if (gameResult.error) throw new TechnicalError(gameResult.error.message);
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
    if (players.length >= 8) throw new Error("Cette salle est complète (8 joueurs maximum).");
    const player = requireOk(await admin.from("game_players").insert({
      game_id: game.id,
      user_id: userId,
      display_name: cleanName(body.name),
      seat: players.length,
    }).select("*").single()) as Player;
    requireOk(await admin.from("player_hands").insert({
      player_id: player.id, game_id: game.id, user_id: userId,
    }));
    return await gameState(game.id, userId);
  });
}

async function startGame(game: Game, caller: Player): Promise<Game> {
  if (game.status !== "lobby") throw new Error("Cette partie a déjà commencé.");
  if (game.host_id !== caller.user_id) throw new Error("Seul l'hôte peut lancer la partie.");
  const players = await getPlayers(game.id);
  if (players.length < 2) throw new Error("Il faut au moins 2 joueurs pour commencer.");
  const deck = Object.entries(LETTER_COUNTS)
    .flatMap(([letter, count]) => Array.from({ length: count }, () => letter));
  for (const player of players) {
    const hand = await getHand(player);
    for (let i = 0; i < 8; i += 1) {
      const drawn = drawLetter(deck);
      hand.letters.push(drawn.letter);
      deck.splice(0, deck.length, ...drawn.deck);
    }
    hand.specials.push(drawSpecial());
    await saveHand(hand);
  }
  await saveDeck(game.id, deck);
  const starter = players[Math.floor(Math.random() * players.length)];
  return await saveGame(game.id, {
    status: "playing",
    current_theme: pickTheme(),
    current_player_id: starter.id,
    turn_number: 1,
    turns_in_theme: 0,
    direction: 1,
    turn_deadline: new Date(Date.now() + game.turn_seconds * 1000).toISOString(),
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
  if (penaltyTargets.length !== penaltyCount) {
    throw new Error(`Cette lettre inflige ${penaltyCount} pioche(s) aux adversaires.`);
  }
  if (penaltyCount > 0) {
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
  const cleared = await admin.from("game_votes").delete().eq("game_id", game.id);
  if (cleared.error) throw new TechnicalError(cleared.error.message);
  return await saveGame(game.id, {
    status: "voting",
    response: {
      player_id: player.id,
      word,
      letter,
      joker_used: jokerUsed,
      extra_discard: extraDiscard,
      penalty_targets: penaltyTargets,
      votes_summary: { approvals: 0, total: 0 },
    },
    vote_deadline: new Date(Date.now() + 5_000).toISOString(),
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
    if (result.error) throw new TechnicalError(result.error.message);
  }
  await saveHand(hand);
  if (card === "pass") {
    // A pass ends the turn without drawing a penalty.
  }
  const afterEffect = await finishIfWon(updatedGame);
  if (afterEffect.status === "finished") return afterEffect;
  return await advanceTurn(afterEffect, player.id);
}

async function timeoutTurn(game: Game): Promise<Game> {
  const now = Date.now();
  if (game.status === "voting") {
    if (!game.vote_deadline || now < Date.parse(game.vote_deadline)) {
      throw new Error("Le vote est toujours en cours.");
    }
    return await finishVote(game);
  }
  if (game.status !== "playing" || !game.current_player_id) throw new Error("Aucun tour à terminer.");
  if (!game.turn_deadline || now < Date.parse(game.turn_deadline)) throw new Error("Le temps n'est pas écoulé.");
  const player = (await getPlayers(game.id)).find((entry) => entry.id === game.current_player_id);
  if (!player) throw new Error("Le joueur actif est introuvable.");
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
    if (!(await consumeRateLimit('action:' + userId, 60, "60 seconds"))) {
      return respond({ error: "Trop d'actions. Réessaie dans un instant." }, 429);
    }
    const body = await request.json() as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";

    if (action === "create_room" || action === "join_room") {
      return respond(await createOrJoin(action, body, userId));
    }
    if (typeof body.game_id !== "string") throw new Error("Partie introuvable.");
    const accessibleGame = await getGame(body.game_id);
    await getMember(accessibleGame.id, userId);
    return respond(await withGameLock(body.game_id, async () => {
      const game = await getGame(body.game_id as string);
      const player = await getMember(game.id, userId);
      if (action === "get_state") return await gameState(game.id, userId);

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
        case "vote": {
          if (game.status !== "voting" || !game.response) throw new Error("Aucune réponse à voter.");
          if (player.id === game.response.player_id) throw new Error("Tu ne peux pas voter pour ta propre réponse.");
          if (game.vote_deadline && Date.now() >= Date.parse(game.vote_deadline)) {
            updatedGame = await finishVote(game);
            break;
          }
          if (typeof body.approve !== "boolean") throw new Error("Choisis d'approuver ou de contester.");
          const inserted = await admin.from("game_votes").insert({
            game_id: game.id,
            voter_player_id: player.id,
            approve: body.approve,
          });
          if (inserted.error) {
            if (inserted.error.code === "23505") throw new Error("Tu as déjà voté.");
            throw new TechnicalError(inserted.error.message);
          }
          const summary = await getVoteSummary(game.id);
          updatedGame = await saveGame(game.id, {
            response: { ...game.response, votes_summary: summary },
          });
          const voterCount = (await getPlayers(game.id)).length - 1;
          if (summary.total >= voterCount) updatedGame = await finishVote(updatedGame);
          break;
        }
        case "timeout":
          updatedGame = await timeoutTurn(game);
          break;
        default:
          throw new Error("Action inconnue.");
      }
      return await gameState(updatedGame.id, userId);
    }));
  } catch (error) {
    if (error instanceof TechnicalError) {
      console.error("game-action technical error:", error.message);
      return respond({ error: "Action impossible. Réessaie dans un instant." }, 500);
    }
    const message = error instanceof Error ? error.message : "Une erreur inattendue est survenue.";
    return respond({ error: message }, error instanceof GameLockBusyError ? 409 : 400);
  }
});
