import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, Check,
  CircleHelp, Clock3, Copy, Crown, DoorClosed, DoorOpen, Eye, EyeOff, Flame, Headphones,
  Layers3, LockKeyhole, LogOut, MessageCircleWarning, Mic, MicOff, Music, Plus, Radio,
  RefreshCw, RotateCcw, Send, Shield, SkipForward, Sparkles, Swords, Trophy,
  Users, VolumeX, X, QrCode,
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "./lib/supabase";
import QRCode from "qrcode";
import { duckMusic, musicSourcePref, playEffect, RADIO_STATIONS, setMusicSource, setRadioStation, radioStationPref, unlockAudio, type MusicSource, type RadioStationId } from "./media/gameAudio";
import { useTurnMedia } from "./media/useTurnMedia";
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  DEFAULT_PLAYER_CAPACITY,
  MAX_PLAYER_CAPACITY,
  penaltyForLetter,
  SPECIAL_CARDS,
  specialNeedsTarget,
  type SpecialCard,
} from "./game/rules";

type GameStatus = "lobby" | "playing" | "voting" | "finished";
type GamePlayer = {
  id: string;
  user_id: string;
  display_name: string;
  seat: number;
  letter_count: number;
  special_count: number;
  special_blocked: boolean;
  rejoin_token?: string | null;
};
type GameResponse = {
  player_id: string;
  word: string;
  letter: string | null;
  joker_used: boolean;
  extra_discard: string | null;
  penalty_targets?: string[];
  special_card?: SpecialCard;
  special_targets?: string[];
  votes: Record<string, boolean>;
};
type Game = {
  id: string;
  code: string;
  host_id: string;
  status: GameStatus;
  current_theme: string | null;
  current_player_id: string | null;
  direction: number;
  turn_seconds: number;
  max_players: number;
  turn_deadline: string | null;
  vote_deadline: string | null;
  ends_at: string | null;
  turn_number: number;
  music_pref?: string | null;
  radio_station?: string | null;
  response: GameResponse | null;
  winner_id: string | null;
};
type Hand = { letters: string[]; specials: SpecialCard[] };
type GameState = { game: Game; players: GamePlayer[]; player: GamePlayer; hand: Hand };

const SAVED_GAME_KEY = "crack-liste-game";
const REJOIN_STORE_KEY = "crack-liste-rejoin-keys";

type RejoinEntry = { code: string; key: string };
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
};

function readRejoinEntries(): RejoinEntry[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(REJOIN_STORE_KEY) ?? "{}") as Record<string, string>;
    return Object.entries(parsed)
      .filter(([code, key]) => code.length === 6 && Boolean(key))
      .map(([code, key]) => ({ code, key }))
      .slice(0, 3);
  } catch {
    return [];
  }
}

function saveRejoinEntry(code: string, key: string | null | undefined): void {
  if (!key || code.length !== 6) return;
  let raw: Record<string, string> = {};
  try {
    raw = JSON.parse(localStorage.getItem(REJOIN_STORE_KEY) ?? "{}") as Record<string, string>;
  } catch {
    raw = {};
  }
  raw[code] = key;
  const entries = Object.entries(raw).slice(-3);
  localStorage.setItem(REJOIN_STORE_KEY, JSON.stringify(Object.fromEntries(entries)));
}

function dropRejoinEntry(code: string): void {
  try {
    const raw = JSON.parse(localStorage.getItem(REJOIN_STORE_KEY) ?? "{}") as Record<string, string>;
    delete raw[code];
    localStorage.setItem(REJOIN_STORE_KEY, JSON.stringify(raw));
  } catch {
    localStorage.removeItem(REJOIN_STORE_KEY);
  }
}

function speechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const scope = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}
const SPECIAL_LABELS: Record<SpecialCard, string> = {
  joker: "Joker",
  exchange: "Échange",
  forced_draw: "Pioche forcée",
  pass: "Passe",
  double_discard: "Double défausse",
  steal: "Vol",
  reverse: "Inversion",
  block: "Blocage",
};
const SPECIAL_ICONS: Record<SpecialCard, typeof Sparkles> = {
  joker: Sparkles,
  exchange: ArrowLeftRight,
  forced_draw: Plus,
  pass: ArrowRight,
  double_discard: Layers3,
  steal: Swords,
  reverse: RotateCcw,
  block: Shield,
};

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : "Une erreur inattendue est survenue.";
}

function voteCounts(response: GameResponse) {
  const votes = Object.values(response.votes);
  return { approvals: votes.filter(Boolean).length, total: votes.length };
}

function formatPenaltyTargets(targetIds: string[], players: GamePlayer[]): string {
  const counts = new Map<string, number>();
  for (const targetId of targetIds) {
    counts.set(targetId, (counts.get(targetId) ?? 0) + 1);
  }
  return [...counts].map(([targetId, count]) => {
    const player = players.find((entry) => entry.id === targetId);
    return `${player?.display_name ?? "Joueur"} (${count})`;
  }).join(", ");
}

export default function App() {
  const [userId, setUserId] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [state, setState] = useState<GameState | null>(null);
  const [name, setName] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [turnSeconds, setTurnSeconds] = useState(30);
  const [themeMode, setThemeMode] = useState("normal");
  const [voteSeconds, setVoteSeconds] = useState(8);
  const [enabledSpecials, setEnabledSpecials] = useState<SpecialCard[]>([
    "joker", "exchange", "forced_draw", "pass", "double_discard", "steal", "reverse", "block",
  ]);
  const [word, setWord] = useState("");
  const [selectedLetter, setSelectedLetter] = useState<string | null | undefined>(undefined);
  const [penaltyTargets, setPenaltyTargets] = useState<string[]>([]);
  const [extraDiscard, setExtraDiscard] = useState("");
  const [exchangeLetter, setExchangeLetter] = useState("");
  const [selectedCard, setSelectedCard] = useState<SpecialCard | "">("");
  const [targetId, setTargetId] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [musicSource, setMusicSourceState] = useState<MusicSource>(musicSourcePref);
  const [radioStation, setRadioStationState] = useState<RadioStationId>(radioStationPref);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [gameLeft, setGameLeft] = useState(0);
  const [rejoinEntries, setRejoinEntries] = useState<RejoinEntry[]>(readRejoinEntries);
  const [inviteQr, setInviteQr] = useState("");
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferQr, setTransferQr] = useState("");
  const [dictationSupported] = useState(() => Boolean(speechRecognitionCtor()));
  const [listening, setListening] = useState(false);
  const [dictationNote, setDictationNote] = useState("");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const timeoutSent = useRef(false);
  const prevStatus = useRef<GameStatus | null>(null);
  const prevCurrent = useRef<string | null>(null);
  const prevSpecials = useRef(-1);
  const turnExtended = useRef(false);

  const remoteAudioRefs = useRef(new Map<string, HTMLAudioElement>());

  const playRemoteAudio = useCallback(() => {
    remoteAudioRefs.current.forEach((element) => {
      void element.play()
        .then(() => setAudioPlaybackBlocked(false))
        .catch(() => setAudioPlaybackBlocked(true));
    });
  }, []);

  useEffect(() => {
    const handler = () => {
      unlockAudio();
      const source = musicSourcePref();
      if (source !== "off") setMusicSource(source);
      playRemoteAudio();
    };
    window.addEventListener("pointerdown", handler);
    return () => window.removeEventListener("pointerdown", handler);
  }, [playRemoteAudio]);

  useEffect(() => {
    if (!state) return;
    const status = state.game.status;
    if (prevStatus.current === "voting" && status === "playing") playEffect("vote");
    if (status === "finished" && prevStatus.current && prevStatus.current !== "finished") playEffect("victory");
    if (status === "playing" && prevStatus.current && state.game.current_player_id === state.player.id && prevCurrent.current !== state.player.id) playEffect("turn");
    if (prevSpecials.current >= 0 && state.hand.specials.length > prevSpecials.current) playEffect("special");
    if (prevCurrent.current !== state.game.current_player_id) turnExtended.current = false;
    prevStatus.current = status;
    prevCurrent.current = state.game.current_player_id;
    prevSpecials.current = state.hand.specials.length;
  }, [state]);

  const updateState = useCallback((data: GameState) => {
    setState(data);
    setErrorMessage("");
    localStorage.setItem(SAVED_GAME_KEY, data.game.id);
    if (data.game.status === "finished") dropRejoinEntry(data.game.code);
    else saveRejoinEntry(data.game.code, data.player.rejoin_token);
  }, []);

  const invoke = useCallback(async (body: Record<string, unknown>, keepBusy = true) => {
    if (!supabase) throw new Error("La connexion au serveur n'est pas configurée.");
    if (keepBusy) setBusy(true);
    setErrorMessage("");
    try {
      const { data, error } = await supabase.functions.invoke("game-action", { body });
      if (error) {
        const context = error.context;
        if (context instanceof Response) {
          const payload = await context.json().catch(() => null) as { error?: string } | null;
          throw new Error(payload?.error ?? error.message);
        }
        throw error;
      }
      if (data?.error) throw new Error(data.error);
      if (data?.game) updateState(data as GameState);
      return data as GameState;
    } catch (error) {
      const message = messageFromError(error);
      setErrorMessage(message);
      throw error;
    } finally {
      if (keepBusy) setBusy(false);
    }
  }, [updateState]);

  const refresh = useCallback(async (attempt = 0) => {
    if (!state?.game.id) return;
    try {
      await invoke({ action: "get_state", game_id: state.game.id }, false);
    } catch {
      if (attempt < 5) window.setTimeout(() => { void refresh(attempt + 1); }, 350);
    }
  }, [invoke, state?.game.id]);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    let active = true;
    void (async () => {
      try {
        let { data: { session } } = await supabase.auth.getSession();
        if (!session) {
          const result = await supabase.auth.signInAnonymously();
          if (result.error) throw result.error;
          session = result.data.session;
        }
        if (!active) return;
        if (!session) throw new Error("Le serveur n’a pas créé de session anonyme.");
        setUserId(session.user.id);
        const gameId = localStorage.getItem(SAVED_GAME_KEY);
        if (gameId) {
          for (let attempt = 0; attempt < 5; attempt += 1) {
            try {
              const result = await supabase.functions.invoke("game-action", {
                body: { action: "get_state", game_id: gameId },
              });
              if (result.error) throw result.error;
              if (result.data?.game) updateState(result.data as GameState);
              break;
            } catch (error) {
              if (attempt === 4) {
                if (active) setErrorMessage(`Impossible de retrouver ta salle : ${messageFromError(error)}`);
              } else {
                await new Promise((resolve) => window.setTimeout(resolve, 350));
              }
            }
          }
        }
      } catch (error) {
        if (active) setErrorMessage(`Connexion impossible : ${messageFromError(error)}`);
      } finally {
        if (active) setAuthReady(true);
      }
    })();
    return () => { active = false; };
  }, [updateState]);

  useEffect(() => {
    if (!supabase || !state?.game.id || !userId) return;
    const channel = supabase.channel(`game-${state.game.id}-${userId}`)
      .on("postgres_changes", {
        event: "*", schema: "public", table: "games", filter: `id=eq.${state.game.id}`,
      }, () => { void refresh(); })
      .on("postgres_changes", {
        event: "*", schema: "public", table: "game_players", filter: `game_id=eq.${state.game.id}`,
      }, () => { void refresh(); })
      .on("postgres_changes", {
        event: "*", schema: "public", table: "player_hands", filter: `user_id=eq.${userId}`,
      }, () => { void refresh(); })
      .subscribe();
    return () => { void supabase?.removeChannel(channel); };
  }, [refresh, state?.game.id, userId]);

  useEffect(() => {
    if (!state?.game.id || state.game.status === "finished") return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [refresh, state?.game.id, state?.game.status]);

  const [mediaChannel, setMediaChannel] = useState<RealtimeChannel | null>(null);
  useEffect(() => {
    if (!supabase || !state?.game.id) return;
    let active = true;
    const media = supabase.channel(`game-media-${state.game.id}`);
    media.subscribe((status) => {
      if (active && status === "SUBSCRIBED") setMediaChannel(media);
    });
    return () => {
      active = false;
      void supabase?.removeChannel(media);
      setMediaChannel((current) => current === media ? null : current);
    };
  }, [state?.game.id]);

  const [mediaOn, setMediaOn] = useState(false);

  useEffect(() => {
    duckMusic(mediaOn);
  }, [mediaOn]);
  const media = useTurnMedia({
    channel: mediaChannel,
    myPlayerId: state?.player?.id ?? null,
    enabled: mediaOn && Boolean(state?.game.id),
  });
  const remoteAudioCount = Object.keys(media.remoteStreams).length;
  useEffect(() => {
    if (remoteAudioCount === 0) setAudioPlaybackBlocked(false);
  }, [remoteAudioCount]);
  const actionPanelRef = useRef<HTMLDivElement | null>(null);

  const turnDeadline = state?.game.status === "voting"
    ? state.game.vote_deadline
    : state?.game.turn_deadline;
  const endDeadline = state?.game.ends_at ?? null;
  const deadline = turnDeadline && endDeadline
    ? (Date.parse(turnDeadline) < Date.parse(endDeadline) ? turnDeadline : endDeadline)
    : (turnDeadline ?? endDeadline);
  useEffect(() => {
    if (!deadline) {
      setSecondsLeft(0);
      timeoutSent.current = false;
      return;
    }
    const updateClock = () => {
      const remaining = Math.max(0, Math.ceil((Date.parse(deadline) - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining > 0) timeoutSent.current = false;
      if (remaining === 0 && !timeoutSent.current && state?.game.status !== "finished") {
        timeoutSent.current = true;
        void invoke({ action: "timeout", game_id: state?.game.id }, false).catch(() => {
          window.setTimeout(() => { timeoutSent.current = false; }, 700);
        });
      }
    };
    updateClock();
    const timer = window.setInterval(updateClock, 250);
    return () => window.clearInterval(timer);
  }, [deadline, invoke, state?.game.id, state?.game.status]);

  useEffect(() => {
    if (!endDeadline || state?.game.status === "finished" || state?.game.status === "lobby") {
      setGameLeft(0);
      return;
    }
    const update = () => setGameLeft(Math.max(0, Math.ceil((Date.parse(endDeadline) - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [endDeadline, state?.game.status]);

  async function createRoom() {
    setStatusMessage("");
    try {
      const result = await invoke({
        action: "create_room",
        name,
        turn_seconds: turnSeconds,
        vote_seconds: voteSeconds,
        theme_mode: themeMode,
        enabled_specials: enabledSpecials,
      });
      if (result?.game) setStatusMessage("Ta salle est prête. Invite tes amis avec le code !");
    } catch { /* The error is shown beside the form. */ }
  }

  async function joinRoom(event: FormEvent) {
    event.preventDefault();
    setStatusMessage("");
    try {
      const result = await invoke({ action: "join_room", name, code: roomCode });
      if (result?.game) setStatusMessage("Tu as rejoint la partie !");
    } catch { /* The error is shown beside the form. */ }
  }

  async function act(body: Record<string, unknown>) {
    try {
      try {
        await invoke({ ...body, game_id: state?.game.id });
      } catch (error) {
        if (error instanceof Error && error.message.includes("déjà en cours")) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          await invoke({ ...body, game_id: state?.game.id });
        } else {
          throw error;
        }
      }
      setWord("");
      setSelectedLetter(undefined);
      setPenaltyTargets([]);
      setExtraDiscard("");
      setExchangeLetter("");
      setSelectedCard("");
      setTargetId("");
    } catch { /* The error is shown in the shared status banner. */ }
  }

  async function castVote(approve: boolean) {
    await act({ action: "vote", approve });
  }

  async function copyCode() {
    if (!state) return;
    try {
      await navigator.clipboard.writeText(state.game.code);
      setStatusMessage("Code copié !");
    } catch {
      setStatusMessage(`Code de la salle : ${state.game.code}`);
    }
  }

  useEffect(() => {
    if (!authReady || state) return;
    const params = new URLSearchParams(window.location.search);
    const rejoinCode = params.get("rejoin")?.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) ?? "";
    const rejoinKey = params.get("key") ?? "";
    if (rejoinCode.length === 6 && rejoinKey) {
      window.history.replaceState({}, "", window.location.pathname);
      setErrorMessage("");
      void invoke({ action: "rejoin_room", code: rejoinCode, rejoin_key: rejoinKey })
        .then(() => setStatusMessage("Partie récupérée sur cet appareil !"))
        .catch(() => setErrorMessage("Reprise impossible : vérifie le QR code et que la partie est toujours en cours."));
      return;
    }
    const joinCode = params.get("join")?.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) ?? "";
    if (joinCode.length === 6) {
      window.history.replaceState({}, "", window.location.pathname);
      setRoomCode(joinCode);
    }
  }, [authReady, state, invoke]);

  useEffect(() => {
    const currentGame = state?.game;
    if (!currentGame) {
      setInviteQr("");
      setTransferOpen(false);
      setTransferQr("");
      return;
    }
    const base = window.location.origin + window.location.pathname;
    void QRCode.toDataURL(`${base}?join=${currentGame.code}`, { width: 180, margin: 1 })
      .then((url) => setInviteQr(url))
      .catch(() => setInviteQr(""));
  }, [state?.game?.code]);

  useEffect(() => {
    const currentGame = state?.game;
    const token = state?.player?.rejoin_token;
    if (!transferOpen || !currentGame || !token) {
      setTransferQr("");
      return;
    }
    const base = window.location.origin + window.location.pathname;
    void QRCode.toDataURL(`${base}?rejoin=${currentGame.code}&key=${token}`, { width: 280, margin: 1 })
      .then((url) => setTransferQr(url))
      .catch(() => setTransferQr(""));
  }, [transferOpen, state?.game?.code, state?.player?.rejoin_token]);

  useEffect(() => {
    if (state?.game) return;
    stopDictation();
  }, [state?.game]);

  function stopDictation() {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) {
      try { recognition.onresult = null; recognition.onend = null; recognition.onerror = null; } catch { /* ignore */ }
      try { recognition.stop(); } catch { /* ignore */ }
    }
    setListening(false);
  }

  function toggleDictation() {
    if (listening) {
      stopDictation();
      return;
    }
    const Ctor = speechRecognitionCtor();
    if (!Ctor) {
      setDictationNote("La dictée n’est pas disponible sur ce navigateur.");
      return;
    }
    let recognition: SpeechRecognitionLike;
    try {
      recognition = new Ctor();
    } catch {
      setDictationNote("La dictée n’a pas pu démarrer sur cet appareil.");
      return;
    }
    recognition.lang = "fr-FR";
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      try {
        let transcript = "";
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const alternative = event.results[index]?.[0];
          if (alternative) transcript += alternative.transcript;
        }
        const text = transcript.trim().replace(/[.,!?;:]/g, "").toUpperCase().slice(0, 40);
        if (text) setWord(text);
      } catch {
        setDictationNote("Dictée interrompue. Réessaie.");
      }
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      setListening(false);
    };
    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      setListening(false);
      if (event.error === "aborted" || event.error === "no-speech") return;
      setDictationNote(event.error === "not-allowed" || event.error === "service-not-allowed"
        ? "Accès micro refusé pour la dictée."
        : event.error === "audio-capture"
          ? "Micro indisponible pour la dictée."
          : `Dictée interrompue (${event.error}). Réessaie.`);
    };
    recognitionRef.current = recognition;
    setDictationNote("");
    setListening(true);
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setDictationNote("La dictée n’a pas pu démarrer. Réessaie.");
    }
  }

  async function resumeGame(entry: RejoinEntry) {
    setBusy(true);
    setStatusMessage("");
    try {
      await invoke({ action: "rejoin_room", code: entry.code, rejoin_key: entry.key });
      setStatusMessage(`Te voilà de retour dans la salle ${entry.code} !`);
    } catch {
      dropRejoinEntry(entry.code);
      setRejoinEntries(readRejoinEntries());
    } finally {
      setBusy(false);
    }
  }

  function leaveRoom() {
    localStorage.removeItem(SAVED_GAME_KEY);
    setState(null);
    setErrorMessage("");
    setStatusMessage("");
    setRejoinEntries(readRejoinEntries());
  }

  const game = state?.game;
  const me = state?.player;
  const players = state?.players ?? [];
  const activePlayer = players.find((player) => player.id === game?.current_player_id);
  const isMyTurn = Boolean(me && game?.current_player_id === me.id);
  const isHost = Boolean(me && game?.host_id === me.user_id);

  useEffect(() => {
    if (!isMyTurn || game?.status !== "playing") stopDictation();
  }, [isMyTurn, game?.status, game?.current_player_id]);

  const syncRoomMusic = useCallback((source: MusicSource, station: RadioStationId) => {
    if (!supabase || !state?.game.id || !isHost) return;
    void supabase.functions.invoke("game-action", {
      body: { action: "set_music", game_id: state.game.id, music_pref: source, radio_station: station },
    }).catch(() => undefined);
  }, [isHost, state?.game.id]);

  const appliedRoomMusic = useRef("");
  useEffect(() => {
    if (!game || isHost) return;
    const pref = game.music_pref;
    if (pref !== "synth" && pref !== "radio") return;
    const station = RADIO_STATIONS.some((entry) => entry.id === game.radio_station) ? game.radio_station as RadioStationId : "fip";
    const signature = `${pref}:${station}`;
    if (appliedRoomMusic.current === signature) return;
    appliedRoomMusic.current = signature;
    setMusicSourceState(pref);
    setMusicSource(pref);
    if (pref === "radio") {
      setRadioStationState(station);
      setRadioStation(station);
    }
  }, [game, isHost]);
  useEffect(() => {
    if (!isMyTurn || game?.status !== "playing") return;
    if (window.matchMedia("(min-width: 721px)").matches) return;
    actionPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [isMyTurn, game?.turn_number, game?.status]);
  const hasVoted = Boolean(me && game?.response && game.response.votes[me.id] !== undefined);
  const eligibleToVote = Boolean(me && game?.response && game.response.player_id !== me.id && !hasVoted);
  const myVote = game?.response && me ? game.response.votes[me.id] : undefined;
  const winner = players.find((player) => player.id === game?.winner_id);
  const opponentPlayers = players.filter((player) => player.id !== me?.id);
  const extraDiscardOptions = state && selectedLetter !== undefined ? [...state.hand.letters] : [];
  if (typeof selectedLetter === "string") {
    const usedIndex = extraDiscardOptions.indexOf(selectedLetter);
    if (usedIndex >= 0) extraDiscardOptions.splice(usedIndex, 1);
  }

  function chooseLetter(letter: string | null | undefined) {
    setSelectedLetter(letter);
    setPenaltyTargets(Array.from({ length: typeof letter === "string" ? penaltyForLetter(letter) : 0 }, () => ""));
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="setup-screen">
        <div className="setup-card">
          <div className="brand-mark"><Sparkles size={25} /></div>
          <span className="eyebrow">BIENVENUE CHEZ CRACK LISTE</span>
          <h1>Les mots vont fuser.</h1>
          <p>Pour lancer une partie en ligne, connecte cette application à ton projet Supabase.</p>
          <ol className="setup-steps">
            <li>Copie <code>.env.example</code> vers <code>.env</code>.</li>
            <li>Renseigne l’URL et la clé publique de ton projet.</li>
            <li>Applique la migration Supabase puis déploie la fonction <code>game-action</code>.</li>
          </ol>
          <p className="small-note">Le guide complet est dans le README. Les clés secrètes ne doivent jamais être ajoutées au navigateur.</p>
        </div>
      </main>
    );
  }

  if (!authReady) {
    return <main className="loading-screen"><div className="loader" /><span>On prépare la partie…</span></main>;
  }

  if (!game || !state) {
    return (
      <main className="home-screen">
        <header className="topbar">
          <a className="brand" href="#" aria-label="Crack Liste, accueil"><span className="brand-mark"><Sparkles size={20} /></span> crack liste<span className="brand-period">.</span></a>
          <span className="topbar-note"><span className="online-dot" /> Le jeu de mots entre amis</span>
        </header>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-line" /> LE JEU QUI FAIT CHAUFFER LES MÉNINGES</div>
            <h1>Un thème.<br />Tes lettres.<br /><span>À toi de jouer.</span></h1>
            <p>Pioche tes lettres, trouve le mot qui sauve ton tour et vide ta main avant les autres. Facile ? Pas si vite.</p>
            <div className="hero-points">
              <span><Users size={15} /> 2 à {MAX_PLAYER_CAPACITY} joueurs</span>
              <span><Clock3 size={15} /> 30 secondes par tour</span>
            </div>
            <div className="hero-decoration" aria-hidden="true">
              <span className="floating-tile tile-c">C</span><span className="floating-tile tile-m">M</span><span className="floating-tile tile-a">A</span>
            </div>
          </div>
          <div className="entry-card">
            <div className="card-kicker"><Sparkles size={15} /> C’EST PARTI</div>
            <label className="field-label" htmlFor="player-name">Ton prénom ou pseudo</label>
            <input id="player-name" className="text-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex. Camille" maxLength={18} minLength={2} autoComplete="nickname" />
            <div className="field-label duration-label">Rejoindre tes amis</div>
            <form className="join-form" onSubmit={(event) => void joinRoom(event)}>
              <input className="text-input code-input" value={roomCode} onChange={(event) => setRoomCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} placeholder="CODE SALLE" aria-label="Code de la salle" maxLength={6} />
              <button type="submit" className="button button-outline" disabled={busy || name.trim().length < 2 || roomCode.length !== 6}><DoorOpen size={17} /> Rejoindre</button>
            </form>
            {rejoinEntries.length > 0 && (
              <div className="resume-list">
                <div className="field-label">Reprendre une partie en cours</div>
                {rejoinEntries.map((entry) => (
                  <button key={entry.code} type="button" className="button button-outline resume-button" onClick={() => void resumeGame(entry)} disabled={busy}>
                    <RotateCcw size={15} /> Salle {entry.code}
                  </button>
                ))}
              </div>
            )}
            <div className="or-divider"><span /> ou crée ta salle <span /></div>
            <div className="field-label">Durée d’un tour</div>
            <div className="duration-options">
              {[15, 20, 30, 45, 60].map((seconds) => (
                <button key={seconds} type="button" className={`duration-option ${turnSeconds === seconds ? "selected" : ""}`} onClick={() => setTurnSeconds(seconds)}>{seconds}s</button>
              ))}
            </div>
            <div className="field-label">Temps de validation</div>
            <div className="duration-options">
              {[5, 8, 12, 20].map((seconds) => (
                <button key={seconds} type="button" className={`duration-option ${voteSeconds === seconds ? "selected" : ""}`} onClick={() => setVoteSeconds(seconds)}>{seconds}s</button>
              ))}
            </div>
            <div className="field-label">Style de questions</div>
            <div className="mode-options">
              {([["enfant", "Enfant"], ["normal", "Normal"], ["humour", "Humour"]] as const).map(([mode, label]) => (
                <button key={mode} type="button" className={`duration-option ${themeMode === mode ? "selected" : ""}`} onClick={() => setThemeMode(mode)}>{label}</button>
              ))}
            </div>
            <div className="field-label">Cartes spéciales</div>
            <div className="specials-grid">
              {SPECIAL_CARDS.map((card) => {
                const selected = enabledSpecials.includes(card);
                return (
                  <button key={card} type="button" className={`special-option ${selected ? "selected" : ""}`} title={SPECIAL_LABELS[card]} onClick={() => setEnabledSpecials(selected ? enabledSpecials.filter((value) => value !== card) : [...enabledSpecials, card])}>{SPECIAL_LABELS[card]}</button>
                );
              })}
            </div>
            <button type="button" className="button button-primary full-button" disabled={busy || name.trim().length < 2 || enabledSpecials.length === 0} onClick={() => void createRoom()}>
              <Plus size={18} /> Créer une partie
            </button>
            <p className="entry-footnote"><LockKeyhole size={13} /> Pas de compte à créer. Juste tes amis et un bon mot.</p>
          </div>
        </section>
        {(errorMessage || statusMessage) && <div className={`toast ${errorMessage ? "toast-error" : ""}`}>{errorMessage || statusMessage}</div>}
        <footer className="home-footer"><span>FAIT POUR LES JOUEURS QUI ONT DU RÉPONDANT</span><span className="app-version" title={`Compilé le ${__BUILD_INFO__.date} — commit ${__BUILD_INFO__.sha}`}>version {__BUILD_INFO__.sha}</span><span>© CRACK LISTE</span></footer>
      </main>
    );
  }

  return (
    <main className="game-screen">
      <header className="topbar game-topbar">
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); leaveRoom(); }}><span className="brand-mark"><Sparkles size={20} /></span> crack liste<span className="brand-period">.</span></a>
        <div className="room-pill"><span className="online-dot" /> SALLE <strong>{game.code}</strong></div>
        {gameLeft > 0 && <div className="room-pill time-pill" title="Temps de jeu restant"><Clock3 size={13} /> {Math.floor(gameLeft / 60)}:{String(gameLeft % 60).padStart(2, "0")}</div>}
        {gameLeft > 0 && game.status !== "finished" && me?.user_id === game.host_id && (
          <button className="icon-button" onClick={() => void act({ action: "extend_time" })} disabled={busy} title="Prolonger la partie de 15 minutes" aria-label="Prolonger la partie"><Plus size={17} /></button>
        )}
        <button className={`icon-button media-toggle ${musicSource !== "off" ? "media-on" : ""}`} onClick={() => {
          const order: MusicSource[] = ["off", "synth", "radio"];
          const next = order[(order.indexOf(musicSource) + 1) % order.length];
          setMusicSourceState(next);
          setMusicSource(next);
          syncRoomMusic(next, radioStation);
        }} title={musicSource === "off" ? "Musique coupée — cliquer pour la musique d'ambiance" : musicSource === "synth" ? "Musique : ambiance synthétisée — cliquer pour la radio" : "Musique : radio en direct — cliquer pour couper"} aria-label="Musique">{musicSource === "off" ? <VolumeX size={17} /> : musicSource === "synth" ? <Music size={17} /> : <Radio size={17} />}</button>
        <button className={`icon-button media-toggle ${mediaOn ? "media-on" : ""}`} onClick={() => setMediaOn((value) => !value)} title={mediaOn ? "Couper ton micro et les effets sonores partagés" : "Activer le micro et partager les effets sonores du jeu"} aria-label="Salle audio">{mediaOn ? <Mic size={17} /> : <MicOff size={17} />}</button>
        <button className="icon-button" onClick={() => setTransferOpen(true)} title="Reprendre la partie sur un autre appareil" aria-label="Transférer la partie"><QrCode size={17} /></button>
        <button className="icon-button leave-button" onClick={leaveRoom} title="Quitter la salle" aria-label="Quitter la salle"><LogOut size={17} /></button>
      </header>

      <div className="game-layout">
        <section className="play-column">
          {Object.entries(media.remoteStreams).map(([peerId, stream]) => (
            <audio key={peerId} autoPlay ref={(element) => {
              if (element) {
                element.setAttribute("playsinline", "");
                element.srcObject = stream;
                void element.play()
                  .then(() => setAudioPlaybackBlocked(false))
                  .catch(() => setAudioPlaybackBlocked(true));
                remoteAudioRefs.current.set(peerId, element);
              } else {
                remoteAudioRefs.current.delete(peerId);
              }
            }} onPlaying={() => setAudioPlaybackBlocked(false)} />
          ))}
          {game.status !== "lobby" && (
            <div className="score-strip">
              {players.map((player, index) => (
                <span key={player.id} className={`score-chip ${game.current_player_id === player.id ? "score-active" : ""}`}>
                  <span className={`player-avatar avatar-${index % 5}`}>{player.display_name.slice(0, 1).toUpperCase()}</span>
                  <span className="score-name">{player.display_name}{player.id === me?.id && <small>TOI</small>}</span>
                  <span className="score-counts">
                    <span className="mini-card-count">{player.letter_count}</span><span className="mini-card">L</span>
                    <span className="mini-card-count special-count">{player.special_count}</span><span className="mini-card special-mini">✦</span>
                  </span>
                </span>
              ))}
            </div>
          )}
          {(mediaOn || media.error || remoteAudioCount > 0 || musicSource === "radio") && (
            <div className={`audio-bar ${media.error ? "audio-error" : ""}`}>
              {media.error ? <MicOff size={14} /> : musicSource === "radio" ? <Radio size={14} /> : <Headphones size={14} />}
              <span>{media.error ?? (audioPlaybackBlocked
                ? "Safari a bloqué l’audio entrant. Active le son avec ce bouton."
                : remoteAudioCount > 0
                  ? `Audio connecté avec ${remoteAudioCount} joueur(s).`
                  : musicSource === "radio"
                    ? `Radio ${RADIO_STATIONS.find((station) => station.id === radioStation)?.name ?? "FIP"} en direct.`
                    : "Audio activé, en attente d’un joueur. Active aussi la salle audio sur le Mac.")}</span>
              {musicSource === "radio" && (
                <select className="radio-select" value={radioStation} onChange={(event) => {
                  const id = event.target.value as RadioStationId;
                  setRadioStationState(id);
                  setRadioStation(id);
                  syncRoomMusic("radio", id);
                }} aria-label="Station radio">
                  {RADIO_STATIONS.map((station) => <option key={station.id} value={station.id}>{station.name}</option>)}
                </select>
              )}
              {audioPlaybackBlocked && remoteAudioCount > 0 && (
                <button type="button" className="audio-enable" onClick={playRemoteAudio}>Activer le son</button>
              )}
            </div>
          )}
          {game.status === "lobby" ? (
            <div className="lobby-panel">
              <div className="lobby-heading">
                <span className="eyebrow"><span className="eyebrow-line" /> SALLE D’ATTENTE</span>
                <h1>Les joueurs arrivent<span className="brand-period">.</span></h1>
                <p>Invite tes amis et prépare-toi à faire chauffer les neurones.</p>
              </div>
              <button type="button" className="invite-code" onClick={() => void copyCode()}>
                <span><small>CODE DE LA PARTIE</small><strong>{game.code}</strong></span>
                <span className="copy-chip"><Copy size={15} /> Copier</span>
              </button>
              <div className="lobby-qr-row">
                {inviteQr && <img className="lobby-qr" src={inviteQr} alt="QR code pour rejoindre la salle" />}
                <span>Scanne ce QR pour rejoindre la salle depuis un téléphone.</span>
              </div>
              <button type="button" className="transfer-link" onClick={() => setTransferOpen(true)}>
                <QrCode size={14} /> Reprendre cette partie sur un autre appareil
              </button>
              <div className="lobby-list-heading">
                <span>JOUEURS</span>
                <span className="player-capacity">
                  {players.length} / {game.max_players ?? DEFAULT_PLAYER_CAPACITY}
                  {me?.user_id === game.host_id && game.max_players < MAX_PLAYER_CAPACITY && (
                    <button
                      type="button"
                      className="capacity-increase"
                      onClick={() => void act({ action: "increase_capacity" })}
                      disabled={busy}
                      aria-label="Ajouter une place dans la salle"
                      title="Ajouter une place"
                    >
                      <Plus size={14} />
                    </button>
                  )}
                </span>
              </div>
              <PlayerList players={players} game={game} me={me} />
              {me?.user_id === game.host_id ? (
                <div className="lobby-host-actions">
                  <button className="button button-primary lobby-start" onClick={() => void act({ action: "start" })} disabled={busy || players.length < 2}>
                    <Flame size={18} /> {players.length < 2 ? "En attente d’un autre joueur" : "Lancer la partie"}
                  </button>
                  <button className="button button-outline lobby-close" onClick={() => { void act({ action: "close_room" }).then(() => leaveRoom()); }} disabled={busy} title="Fermer définitivement la salle pour tout le monde">
                    <DoorClosed size={16} /> Fermer la salle
                  </button>
                </div>
              ) : (
                <div className="waiting-host"><span className="pulse-dot" /> En attente du lancement par l’hôte…</div>
              )}
              <div className="lobby-rules"><CircleHelp size={15} /><span>La salle commence à 16 places; l’hôte peut en ajouter jusqu’à {MAX_PLAYER_CAPACITY}. 8 lettres dont au moins une à pénalité + 1 carte spéciale chacun · {game.turn_seconds} secondes par tour</span></div>
            </div>
          ) : game.status === "finished" ? (
            <div className="winner-panel">
              <div className="winner-cup"><Trophy size={34} /></div>
              <span className="eyebrow">LA PARTIE EST TERMINÉE</span>
              <h1>{winner?.display_name ?? "Un joueur"}<br /><span>remporte la partie !</span></h1>
              <p>Une main vide, un esprit vif. Bien joué !</p>
              <PlayerList players={players} game={game} me={me} />
              <button className="button button-primary" onClick={leaveRoom}><RefreshCw size={17} /> Nouvelle partie</button>
            </div>
          ) : (
            <div className="round-panel">
              <div className="round-topline">
                <span className="eyebrow"><span className="eyebrow-line" /> TOUR {game.turn_number}</span>
                <span className={`timer-chip ${secondsLeft <= 8 ? "timer-warning" : ""}`}><Clock3 size={15} /> 00:{String(secondsLeft).padStart(2, "0")}</span>
              </div>
              <div className="theme-card">
                <div className="theme-sparkle"><Sparkles size={21} /></div>
                <span>LE THÈME DU TOUR</span>
                <h1>{game.current_theme}</h1>
                <p>Réponds avec une lettre : les réponses sérieuses ou complètement loufoques sont les bienvenues.</p>
              </div>
              <div className="turn-callout">
                <span className={`turn-avatar ${isMyTurn ? "avatar-active" : ""}`}>{activePlayer?.display_name.slice(0, 1).toUpperCase() ?? "?"}</span>
                <span>{isMyTurn ? <><strong>C’est ton tour !</strong> Trouve le bon mot.</> : <><strong>{activePlayer?.display_name ?? "Un joueur"}</strong> réfléchit…</>}</span>
                <span className="turn-direction" title={game.direction === 1 ? "Sens horaire" : "Sens antihoraire"}>{game.direction === 1 ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}</span>
              </div>

              {game.status === "voting" && game.response && (
                <div className="vote-card">
                  <div className="vote-card-header"><MessageCircleWarning size={18} /><span>À VOUS DE TRANCHER</span><span className="vote-timer">{secondsLeft}s</span></div>
                  <p><strong>{players.find((player) => player.id === game.response?.player_id)?.display_name}</strong> propose <strong className="submitted-word">« {game.response.word} »</strong></p>
                  <div className="vote-count">{voteCounts(game.response).approvals} approbation(s) · majorité requise pour valider</div>
                  {game.response.penalty_targets?.length ? (
                    <div className="vote-penalty">
                      <Shield size={15} />
                      <span>Si le mot est approuvé, piochent : {formatPenaltyTargets(game.response.penalty_targets, players)}.</span>
                    </div>
                  ) : null}
                  {game.response.letter && penaltyForLetter(game.response.letter) > 0 && !(game.response.penalty_targets ?? []).length && (
                    game.response.player_id === me?.id ? (
                      <div className="penalty-target-picker" role="group" aria-label="Cibles des pioches">
                        <p><Shield size={15} /> Ton mot est en vote. La lettre {game.response.letter} inflige {penaltyForLetter(game.response.letter)} pioche{penaltyForLetter(game.response.letter) > 1 ? "s" : ""} — choisis qui pioche si le mot est approuvé :</p>
                        {Array.from({ length: penaltyForLetter(game.response.letter) }, (_, index) => (
                          <label key={`vote-penalty-${index}`} className="penalty-target-field">
                            <span>Pioche {index + 1}</span>
                            <select
                              value={penaltyTargets[index] ?? ""}
                              onChange={(event) => setPenaltyTargets((current) => {
                                const next = [...current];
                                while (next.length < index) next.push("");
                                next[index] = event.target.value;
                                return next;
                              })}
                              aria-label={`Choisir l’adversaire pour la pioche ${index + 1}`}
                            >
                              <option value="">Choisir un adversaire</option>
                              {opponentPlayers.map((player) => <option key={player.id} value={player.id}>{player.display_name}</option>)}
                            </select>
                          </label>
                        ))}
                        <span className="form-hint">Tu as 10 secondes après l’approbation pour distribuer les pioches, sinon elles seront attribuées au hasard.</span>
                        <div className="vote-actions">
                          <button type="button" className="button button-special" onClick={() => void act({ action: "penalty_targets", targets: penaltyTargets })} disabled={busy || penaltyTargets.length !== penaltyForLetter(game.response.letter) || penaltyTargets.some((targetId) => !targetId)}><ArrowRight size={15} /> Distribuer les pioches</button>
                        </div>
                      </div>
                    ) : (
                      <div className="vote-penalty"><Shield size={15} /><span>Pioches à distribuer après validation du mot.</span></div>
                    )
                  )}
                  {eligibleToVote ? (
                    <div className="vote-actions">
                      <button className="button button-vote-yes" onClick={() => void castVote(true)} disabled={busy}><Check size={17} /> Valider</button>
                      <button className="button button-vote-no" onClick={() => void castVote(false)} disabled={busy}><X size={17} /> Contester</button>
                    </div>
                  ) : hasVoted ? (
                    <div className={`vote-confirmation ${myVote ? "" : "vote-rejected"}`}>{myVote ? <Check size={15} /> : <X size={15} />} Ton vote est enregistré</div>
                  ) : (
                    <div className="vote-confirmation"><Eye size={15} /> Le joueur ne vote pas sur sa réponse</div>
                  )}
                  <p className="vote-footnote">Si le vote se termine avant la fin du délai, plus de la moitié doit approuver. À l’expiration sans vote, la réponse est acceptée — sauf s’il y a plus de contestations que d’approbations.</p>
                </div>
              )}

              {game.status === "playing" && isMyTurn && (
                <div className="action-panel" ref={actionPanelRef}>
                  <div className="action-heading"><span>TA MAIN</span><span>{state.hand.letters.length + state.hand.specials.length} CARTE(S)</span></div>
                  <div className="letter-hand">
                    {state.hand.letters.map((letter, index) => (
                      <button key={`${letter}-${index}`} className={`letter-card ${selectedLetter === letter ? "letter-selected" : ""}`} onClick={() => { setSelectedCard(""); chooseLetter(selectedLetter === letter ? undefined : letter); }} aria-pressed={selectedLetter === letter}>
                        {letter}{penaltyForLetter(letter) > 0 && <small className="letter-penalty-badge">+{penaltyForLetter(letter)}</small>}
                      </button>
                    ))}
                    {state.hand.specials.includes("joker") && (
                      <button className={`letter-card joker-card ${selectedLetter === null ? "letter-selected" : ""}`} onClick={() => { setSelectedCard(""); chooseLetter(selectedLetter === null ? undefined : null); }} aria-pressed={selectedLetter === null} title="Jouer avec un joker"><Sparkles size={18} /><small>JOKER</small></button>
                    )}
                    {state.hand.specials.map((card, index) => {
                      const Icon = SPECIAL_ICONS[card];
                      const withWord = card === "double_discard" && state.hand.letters.length > 0;
                      return (
                        <button key={`${card}-${index}`} className={`letter-card special-tile ${selectedCard === card ? "special-selected" : ""}`} onClick={() => { chooseLetter(undefined); setExtraDiscard(""); setSelectedCard(selectedCard === card ? "" : card); }} disabled={withWord} title={withWord ? "Joue cette carte avec ta réponse" : SPECIAL_LABELS[card]}>
                          <Icon size={16} /><small>{SPECIAL_LABELS[card].toUpperCase()}</small>
                        </button>
                      );
                    })}
                  </div>
                  {selectedLetter === undefined && !selectedCard && (
                    <p className="small-note">Choisis une lettre pour écrire un mot, ou une carte spéciale pour la jouer tout de suite.</p>
                  )}
                  {state.hand.letters.length === 0 && selectedLetter === undefined && !selectedCard && (
                    <p className="small-note">Plus de lettres ! Utilise ton joker si tu l’as, sinon passe ton tour pour piocher.</p>
                  )}
                  {selectedLetter !== undefined && (
                    <form className="word-form" onSubmit={(event) => {
                      event.preventDefault();
                      if (!word.trim()) return;
                      stopDictation();
                      void act({
                        action: "play_word",
                        word,
                        letter: selectedLetter ?? null,
                        extra_discard: extraDiscard || null,
                      });
                    }}>
                      <label className="field-label" htmlFor="word-answer">Ta réponse au thème</label>
                      <div className="word-input-row">
                        <input id="word-answer" className="text-input word-input" value={word} onChange={(event) => {
                          setWord(event.target.value);
                          if (!turnExtended.current && event.target.value.trim().length > 0 && secondsLeft > 0 && secondsLeft <= 5 && state.game.status === "playing" && state.game.current_player_id === state.player.id) {
                            turnExtended.current = true;
                            void invoke({ action: "extend_turn", game_id: state.game.id }, false).catch(() => { turnExtended.current = false; });
                          }
                        }} placeholder={selectedLetter === null ? "N’importe quelle lettre avec un joker…" : `Un mot en ${selectedLetter}…`} maxLength={40} />
                        {dictationSupported && (
                          <button type="button" className={`icon-button dictation-button ${listening ? "listening" : ""}`} onClick={toggleDictation} disabled={busy} title="Dicter ta réponse" aria-label="Dicter ta réponse"><Mic size={17} /></button>
                        )}
                        <button type="submit" className="button button-primary word-submit" disabled={busy || !word.trim() || (selectedLetter === null && !state.hand.specials.includes("joker"))}><Send size={17} /> Jouer</button>
                      </div>
                      {dictationNote && <span className="form-hint">{dictationNote}</span>}
                      {selectedLetter === null && <span className="form-hint">Ton joker sera défaussé si la réponse est approuvée.</span>}
                      {state.hand.specials.includes("double_discard") && extraDiscardOptions.length > 0 && (
                        <label className="extra-discard-field">Défausse supplémentaire <select value={extraDiscard} onChange={(event) => setExtraDiscard(event.target.value)}><option value="">Aucune</option>{extraDiscardOptions.map((letter, index) => <option key={`${letter}-extra-${index}`} value={letter}>{letter}</option>)}</select></label>
                      )}
                    </form>
                  )}
                  {selectedCard && (selectedCard !== "double_discard" || state.hand.letters.length === 0) && (
                    <div className="special-play-row">
                      {selectedCard === "exchange" && state.hand.letters.length > 0 && <select value={exchangeLetter} onChange={(event) => setExchangeLetter(event.target.value)} aria-label="Lettre à échanger"><option value="">Choisir une lettre</option>{state.hand.letters.map((letter, index) => <option key={`${letter}-exchange-${index}`} value={letter}>{letter}</option>)}</select>}
                      {specialNeedsTarget(selectedCard) && <select value={targetId} onChange={(event) => setTargetId(event.target.value)} aria-label="Adversaire ciblé par la carte"><option value="">Choisir un adversaire</option>{opponentPlayers.map((player) => <option key={player.id} value={player.id}>{player.display_name}</option>)}</select>}
                      {specialNeedsTarget(selectedCard) && <button className="button button-special" onClick={() => void act({ action: "play_special", card: selectedCard, target_id: targetId })} disabled={busy || me?.special_blocked || !targetId}>{SPECIAL_LABELS[selectedCard]} <ArrowRight size={15} /></button>}
                      {!specialNeedsTarget(selectedCard) && <button className="button button-special" onClick={() => void act({ action: "play_special", card: selectedCard, mode: selectedCard === "joker" ? "avoid_penalty" : (selectedCard === "exchange" && state.hand.letters.length === 0) ? "empty_hand" : undefined, letter: exchangeLetter })} disabled={busy || me?.special_blocked || (selectedCard === "exchange" && state.hand.letters.length > 0 && (!exchangeLetter || !state.hand.letters.includes(exchangeLetter)))}>{selectedCard === "joker" ? "Utiliser pour passer sans pénalité" : (selectedCard === "exchange" && state.hand.letters.length === 0) ? "Défausser sans effet" : "Jouer la carte"} <ArrowRight size={15} /></button>}
                    </div>
                  )}
                  <div className="turn-pass-action">
                    <button type="button" className="button button-pass" onClick={() => void act({ action: "pass_turn" })} disabled={busy}>
                      <SkipForward size={16} /> Passer
                    </button>
                    <span>Tu pioches une lettre. La carte spéciale « Passe » reste sans pénalité.</span>
                  </div>
                </div>
              )}
              {game.status === "playing" && !isMyTurn && (
                <div className="action-panel spectator-panel">
                  <div className="action-heading"><span>TA MAIN PENDANT LE TOUR DE {activePlayer?.display_name.toUpperCase() ?? "L’AUTRE JOUEUR"}</span><span>{state.hand.letters.length + state.hand.specials.length} CARTE(S)</span></div>
                  <div className="letter-hand hand-readonly">
                    {state.hand.letters.map((letter, index) => (
                      <span key={`spectator-${letter}-${index}`} className="letter-card">
                        {letter}{penaltyForLetter(letter) > 0 && <small className="letter-penalty-badge">+{penaltyForLetter(letter)}</small>}
                      </span>
                    ))}
                    {state.hand.specials.map((card, index) => {
                      const Icon = SPECIAL_ICONS[card];
                      return <span key={`spectator-${card}-${index}`} className="letter-card special-tile"><Icon size={16} /><small>{SPECIAL_LABELS[card].toUpperCase()}</small></span>;
                    })}
                    {state.hand.letters.length === 0 && state.hand.specials.length === 0 && (
                      <span className="small-note">Ta main est vide — tu vas piocher.</span>
                    )}
                  </div>
                  <div className="spectator-card"><EyeOff size={17} /><span>Ta main reste secrète pour les autres. Prépare ton mot, le prochain tour arrive !</span></div>
                </div>
              )}
            </div>
          )}
        </section>

        <aside className="sidebar">
          <div className="sidebar-heading"><div><span className="eyebrow">LA TABLE</span><h2>Les joueurs <span>{players.length}</span></h2></div><Users size={19} /></div>
          <PlayerList players={players} game={game} me={me} />
          {game.status !== "lobby" && game.status !== "finished" && (
            <div className="sidebar-note"><EyeOff size={15} /><span>Les mains restent secrètes. Tout se joue sur les mots !</span></div>
          )}
          <div className="sidebar-rules">
            <span className="eyebrow">RAPPEL EXPRESS</span>
            <p><strong>1.</strong> Le mot commence par une lettre de ta main.</p>
            <p><strong>2.</strong> Les autres joueurs valident la réponse.</p>
            <p><strong>3.</strong> Vide tes lettres et cartes pour gagner.</p>
          </div>
        </aside>
      </div>
      {(errorMessage || statusMessage) && <div className={`toast ${errorMessage ? "toast-error" : ""}`} role="status">{errorMessage || statusMessage}<button onClick={() => { setErrorMessage(""); setStatusMessage(""); }} aria-label="Fermer"><X size={15} /></button></div>}
      <footer className="game-footer"><span>CRACK LISTE · LES MOTS N’ONT QU’À BIEN SE TENIR</span><span>{players.length} JOUEUR(S) EN LIGNE</span></footer>
      {transferOpen && game && (
        <div className="transfer-overlay" onClick={() => setTransferOpen(false)} role="dialog" aria-modal="true">
          <div className="transfer-card" onClick={(event) => event.stopPropagation()}>
            <div className="card-kicker"><QrCode size={15} /> TRANSFÉRER LA PARTIE</div>
            <p className="small-note">Scanne ce QR avec l’autre appareil pour y reprendre <strong>ta main, tes cartes et ton tour</strong> dans la salle {game.code}.</p>
            {transferQr ? <img className="transfer-qr" src={transferQr} alt="QR code de reprise de partie" /> : <div className="loader" />}
            <p className="small-note">Sans scan : ouvre le site sur l’autre appareil puis saisis le code <strong>{game.code}</strong> et la clé <code>{state?.player?.rejoin_token ?? "…"}</code>.</p>
            <button type="button" className="button button-outline" onClick={() => setTransferOpen(false)}>Fermer</button>
          </div>
        </div>
      )}
    </main>
  );
}

function PlayerList({ players, game, me }: { players: GamePlayer[]; game: Game; me?: GamePlayer }) {
  return (
    <div className="player-list">
      {players.map((player, index) => {
        const isCurrent = game.current_player_id === player.id;
        const isHost = player.user_id === game.host_id;
        return (
          <div key={player.id} className={`player-row ${isCurrent ? "player-current" : ""} ${player.id === me?.id ? "player-me" : ""}`}>
            <span className={`player-avatar avatar-${index % 5}`}>{player.display_name.slice(0, 1).toUpperCase()}</span>
            <span className="player-name">{player.display_name}{player.id === me?.id && <small>TOI</small>}</span>
            <span className="player-meta">
              {isHost && <Crown size={14} className="host-icon" aria-label="Hôte" />}
              {player.special_blocked && <LockKeyhole size={13} aria-label="Cartes spéciales bloquées" />}
              {game.status !== "lobby" && <><span className="mini-card-count">{player.letter_count}</span><span className="mini-card">L</span><span className="mini-card-count special-count">{player.special_count}</span><span className="mini-card special-mini">✦</span></>}
              {isCurrent && <span className="active-tag">À JOUER</span>}
            </span>
          </div>
        );
      })}
      {players.length === 0 && <div className="empty-players">En attente du premier joueur…</div>}
    </div>
  );
}
