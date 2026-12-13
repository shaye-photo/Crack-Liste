type EffectName = "turn" | "vote" | "special" | "victory";

export type MusicSource = "off" | "synth" | "radio";
export type RadioStationId = "fip" | "fip-jazz" | "fip-groove" | "fip-electro" | "fip-reggae";

const MUSIC_KEY = "crack-liste-music";
const RADIO_KEY = "crack-liste-radio-station";
export const RADIO_STATIONS: { id: RadioStationId; name: string; url: string }[] = [
  { id: "fip", name: "FIP", url: "https://icecast.radiofrance.fr/fip-midfi.mp3" },
  { id: "fip-jazz", name: "FIP Jazz", url: "https://icecast.radiofrance.fr/fipjazz-midfi.mp3" },
  { id: "fip-groove", name: "FIP Groove", url: "https://icecast.radiofrance.fr/fipgroove-midfi.mp3" },
  { id: "fip-electro", name: "FIP Electro", url: "https://icecast.radiofrance.fr/fipelectro-midfi.mp3" },
  { id: "fip-reggae", name: "FIP Reggae", url: "https://icecast.radiofrance.fr/fipreggae-midfi.mp3" },
];
const RADIO_DUCK_LEVEL = 0.2;
const MUSIC_LEVEL = 0.22;
const DUCK_LEVEL = 0.06;
const FX_LEVEL = 0.16;
const CHORD_SECONDS = 3.6;
const CHORDS: number[][] = [
  [220.0, 261.63, 329.63],
  [174.61, 220.0, 261.63],
  [261.63, 329.63, 392.0],
  [196.0, 246.94, 293.66],
];

let ctx: AudioContext | null = null;
let musicBus: GainNode | null = null;
let fxBus: GainNode | null = null;
let schedulerTimer: number | null = null;
let nextChordTime = 0;
let chordIndex = 0;
let ducked = false;
let listenersBound = false;
let radioEl: HTMLAudioElement | null = null;
let radioSource: MediaElementAudioSourceNode | null = null;
let streamDestination: MediaStreamAudioDestinationNode | null = null;

function bindLifecycle(): void {
  if (listenersBound) return;
  listenersBound = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (ctx) {
      if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
      if (schedulerTimer !== null) nextChordTime = ctx.currentTime + 0.1;
    }
    if (radioEl && musicSourcePref() === "radio" && radioEl.paused) void radioEl.play().catch(() => undefined);
  });
}

export function musicSourcePref(): MusicSource {
  const value = localStorage.getItem(MUSIC_KEY);
  return value === "synth" || value === "radio" ? value : value === "on" ? "synth" : "off";
}

function currentStation(): { id: RadioStationId; name: string; url: string } {
  const id = radioStationPref();
  return RADIO_STATIONS.find((station) => station.id === id) ?? RADIO_STATIONS[0];
}

export function radioStationPref(): RadioStationId {
  const value = localStorage.getItem(RADIO_KEY);
  return RADIO_STATIONS.some((station) => station.id === value) ? (value as RadioStationId) : "fip";
}

export function setRadioStation(id: RadioStationId): void {
  localStorage.setItem(RADIO_KEY, id);
  if (musicSourcePref() === "radio") startRadio();
}

function startRadio(): void {
  if (!radioEl) {
    radioEl = new Audio();
    radioEl.crossOrigin = "anonymous";
    radioEl.preload = "auto";
    radioEl.addEventListener("error", () => {
      if (!radioEl || musicSourcePref() !== "radio") return;
      radioEl.src = `${RADIO_STATIONS[0].url}?r=${Date.now()}`;
      void radioEl.play().catch(() => undefined);
    });
  }
  const station = currentStation();
  if (!radioEl.src.includes(station.url)) radioEl.src = station.url;
  if (!radioSource) {
    const context = getCtx();
    radioSource = context.createMediaElementSource(radioEl);
    radioSource.connect(context.destination);
    if (streamDestination) radioSource.connect(streamDestination);
  }
  radioEl.volume = ducked ? RADIO_DUCK_LEVEL : 1;
  void radioEl.play().catch(() => undefined);
}

function stopRadio(): void {
  if (radioEl) radioEl.pause();
}

export function setMusicSource(source: MusicSource): void {
  localStorage.setItem(MUSIC_KEY, source);
  if (source === "radio") {
    setSynth(false);
    startRadio();
  } else {
    stopRadio();
    setSynth(source === "synth");
  }
}

export function unlockAudio(): void {
  const context = getCtx();
  if (context.state === "suspended") void context.resume().catch(() => undefined);
}

function getCtx(): AudioContext {
  if (!ctx) {
    bindLifecycle();
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const context = new Ctor();
    musicBus = context.createGain();
    musicBus.gain.value = 0;
    musicBus.connect(context.destination);
    fxBus = context.createGain();
    fxBus.gain.value = FX_LEVEL;
    fxBus.connect(context.destination);
    streamDestination = context.createMediaStreamDestination();
    musicBus.connect(streamDestination);
    fxBus.connect(streamDestination);
    ctx = context;
  }
  return ctx;
}

export async function createOutgoingAudioStream(microphone: MediaStream): Promise<{
  stream: MediaStream;
  disconnectMicrophone: () => void;
}> {
  const context = getCtx();
  if (context.state === "suspended") await context.resume();
  const destination = streamDestination;
  if (!destination) throw new Error("La sortie audio de la partie n’est pas disponible.");
  const microphoneSource = context.createMediaStreamSource(microphone);
  microphoneSource.connect(destination);
  return {
    stream: new MediaStream([destination.stream.getAudioTracks()[0]]),
    disconnectMicrophone: () => microphoneSource.disconnect(),
  };
}

function scheduleChord(time: number): void {
  const context = getCtx();
  const bus = musicBus;
  if (!bus) return;
  const chord = CHORDS[chordIndex % CHORDS.length];
  chordIndex += 1;
  chord.forEach((freq, index) => {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = "triangle";
    osc.frequency.value = index === 0 ? freq / 2 : freq;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(index === 0 ? 0.4 : 0.28, time + 1.4);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + CHORD_SECONDS);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(time);
    osc.stop(time + CHORD_SECONDS + 0.1);
  });
  const sparkle = context.createOscillator();
  const sparkleGain = context.createGain();
  sparkle.type = "triangle";
  sparkle.frequency.value = chord[2] * 2;
  sparkleGain.gain.setValueAtTime(0.0001, time + CHORD_SECONDS * 0.5);
  sparkleGain.gain.linearRampToValueAtTime(0.14, time + CHORD_SECONDS * 0.6);
  sparkleGain.gain.exponentialRampToValueAtTime(0.0001, time + CHORD_SECONDS * 0.95);
  sparkle.connect(sparkleGain);
  sparkleGain.connect(bus);
  sparkle.start(time + CHORD_SECONDS * 0.5);
  sparkle.stop(time + CHORD_SECONDS);
}

function tick(): void {
  const context = getCtx();
  if (nextChordTime < context.currentTime - CHORD_SECONDS) nextChordTime = context.currentTime + 0.1;
  const horizon = context.currentTime + 1.2;
  while (nextChordTime < horizon) {
    scheduleChord(Math.max(nextChordTime, context.currentTime + 0.05));
    nextChordTime += CHORD_SECONDS;
  }
}

function setSynth(on: boolean): void {
  const context = getCtx();
  unlockAudio();
  if (on && schedulerTimer === null) {
    nextChordTime = context.currentTime + 0.1;
    chordIndex = 0;
    tick();
    schedulerTimer = window.setInterval(tick, 600);
  }
  if (!on && schedulerTimer !== null) {
    window.clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
  if (musicBus) {
    const target = on ? (ducked ? DUCK_LEVEL : MUSIC_LEVEL) : 0.0001;
    musicBus.gain.cancelScheduledValues(context.currentTime);
    musicBus.gain.setTargetAtTime(target, context.currentTime, 0.8);
  }
}

export function duckMusic(on: boolean): void {
  ducked = on;
  if (musicBus && ctx && schedulerTimer !== null) {
    musicBus.gain.setTargetAtTime(on ? DUCK_LEVEL : MUSIC_LEVEL, ctx.currentTime, 0.5);
  }
  if (radioEl) radioEl.volume = on ? RADIO_DUCK_LEVEL : 1;
}

function note(freq: number, start: number, duration: number, level = 1): void {
  const context = getCtx();
  const bus = fxBus;
  if (!bus) return;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = "triangle";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(level, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(bus);
  osc.start(start);
  osc.stop(start + duration + 0.05);
}

export function playEffect(name: EffectName): void {
  const context = getCtx();
  if (context.state === "suspended") void context.resume().catch(() => undefined);
  const start = context.currentTime + 0.02;
  if (name === "turn") {
    note(659.25, start, 0.3);
    note(880.0, start + 0.12, 0.4);
  } else if (name === "vote") {
    note(523.25, start, 0.22);
    note(783.99, start + 0.1, 0.32);
  } else if (name === "special") {
    note(783.99, start, 0.18);
    note(987.77, start + 0.08, 0.18);
    note(1174.66, start + 0.16, 0.3);
  } else if (name === "victory") {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => note(freq, start + index * 0.13, 0.55));
  }
}
