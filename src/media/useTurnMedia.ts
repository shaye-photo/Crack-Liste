import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createOutgoingAudioStream } from "./gameAudio";

type Signal = {
  type: "stream-start" | "stream-end" | "request" | "offer" | "answer" | "ice";
  from: string;
  to?: string;
  payload?: unknown;
};

const ICE_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
];

function createPeer(): RTCPeerConnection {
  return new RTCPeerConnection({ iceServers: ICE_SERVERS });
}

type TurnMediaArgs = {
  channel: RealtimeChannel | null;
  myPlayerId: string | null;
  enabled: boolean;
};

export type TurnMedia = {
  localStream: MediaStream | null;
  remoteStreams: Record<string, MediaStream>;
  error: string | null;
};

/**
 * P2P audio mesh. Microphone and in-game Web Audio are mixed into each peer's
 * outgoing track; Supabase Realtime carries signaling only.
 */
export function useTurnMedia({ channel, myPlayerId, enabled }: TurnMediaArgs): TurnMedia {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [error, setError] = useState<string | null>(null);
  const peers = useRef(new Map<string, RTCPeerConnection>());
  const remotePublishing = useRef(new Set<string>());
  const localRef = useRef<MediaStream | null>(null);
  const microphoneRef = useRef<MediaStream | null>(null);
  const disconnectMicrophoneRef = useRef<(() => void) | null>(null);
  const pendingIceRef = useRef(new Map<string, RTCIceCandidateInit[]>());
  const enabledRef = useRef(false);
  const signalHandlerRef = useRef<(signal: Signal) => void>(() => {});

  const send = useCallback((signal: Signal) => {
    if (!channel) {
      setError("Le canal audio n’est pas encore connecté. Réessaie dans un instant.");
      return;
    }
    void channel.send({ type: "broadcast", event: "media", payload: signal })
      .then((status) => {
        if (status !== "ok") setError("La signalisation audio a échoué. Vérifie ta connexion internet.");
      })
      .catch(() => setError("La signalisation audio a échoué. Vérifie ta connexion internet."));
  }, [channel]);

  const closePeer = useCallback((peerId: string) => {
    const peer = peers.current.get(peerId);
    if (peer) {
      peer.ontrack = null;
      peer.onicecandidate = null;
      peer.close();
      peers.current.delete(peerId);
    }
    pendingIceRef.current.delete(peerId);
    setRemoteStreams((current) => {
      if (!(peerId in current)) return current;
      const next = { ...current };
      delete next[peerId];
      return next;
    });
  }, []);

  const openPeer = useCallback((peerId: string) => {
    const peer = createPeer();
    peers.current.set(peerId, peer);
    peer.ontrack = (event) => {
      const remote = event.streams[0];
      if (remote) setRemoteStreams((current) => ({ ...current, [peerId]: remote }));
    };
    peer.onicecandidate = (event) => {
      if (event.candidate) {
        send({ type: "ice", from: myPlayerId ?? "", to: peerId, payload: event.candidate.toJSON() });
      }
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "failed") {
        setError("Connexion audio impossible. Le réseau peut nécessiter un relais TURN; essaie aussi sans VPN.");
      } else if (peer.connectionState === "connected") {
        setError(null);
      }
    };
    return peer;
  }, [myPlayerId, send]);

  const flushPendingIce = useCallback(async (peerId: string, peer: RTCPeerConnection) => {
    const pending = pendingIceRef.current.get(peerId) ?? [];
    pendingIceRef.current.delete(peerId);
    for (const candidate of pending) {
      await peer.addIceCandidate(new RTCIceCandidate(candidate));
    }
  }, []);

  const startOffer = useCallback(async (peerId: string) => {
    const stream = localRef.current;
    if (!stream || !enabledRef.current || !myPlayerId || myPlayerId >= peerId) return;
    const existing = peers.current.get(peerId);
    if (existing && existing.connectionState !== "failed" && existing.connectionState !== "closed") return;
    if (existing) closePeer(peerId);

    const peer = openPeer(peerId);
    stream.getTracks().forEach((track) => peer.addTrack(track, stream));
    try {
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      send({ type: "offer", from: myPlayerId, to: peerId, payload: offer });
    } catch {
      closePeer(peerId);
      setError("Impossible de démarrer la connexion audio avec un joueur.");
    }
  }, [closePeer, myPlayerId, openPeer, send]);

  const stopPublishing = useCallback((broadcast = true) => {
    if (broadcast) send({ type: "stream-end", from: myPlayerId ?? "" });
    for (const peerId of [...peers.current.keys()]) closePeer(peerId);
    microphoneRef.current?.getTracks().forEach((track) => track.stop());
    microphoneRef.current = null;
    disconnectMicrophoneRef.current?.();
    disconnectMicrophoneRef.current = null;
    localRef.current = null;
    setLocalStream(null);
  }, [closePeer, myPlayerId, send]);

  const startPublishing = useCallback(async () => {
    if (localRef.current) {
      setError(null);
      send({ type: "stream-start", from: myPlayerId ?? "" });
      for (const peerId of remotePublishing.current) {
        if (myPlayerId && myPlayerId < peerId) void startOffer(peerId);
        else send({ type: "request", from: myPlayerId ?? "", to: peerId });
      }
      return;
    }
    let microphone: MediaStream | null = null;
    try {
      microphone = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      if (!enabledRef.current) {
        microphone.getTracks().forEach((track) => track.stop());
        return;
      }
      const { stream, disconnectMicrophone } = await createOutgoingAudioStream(microphone);
      if (!enabledRef.current) {
        disconnectMicrophone();
        microphone.getTracks().forEach((track) => track.stop());
        return;
      }
      microphoneRef.current = microphone;
      disconnectMicrophoneRef.current = disconnectMicrophone;
      localRef.current = stream;
      setLocalStream(stream);
      setError(null);
      send({ type: "stream-start", from: myPlayerId ?? "" });
      for (const peerId of remotePublishing.current) {
        if (myPlayerId && myPlayerId < peerId) void startOffer(peerId);
        else send({ type: "request", from: myPlayerId ?? "", to: peerId });
      }
    } catch (mediaError) {
      microphone?.getTracks().forEach((track) => track.stop());
      const name = mediaError instanceof DOMException ? mediaError.name : "";
      setError(name === "NotAllowedError"
        ? "Accès micro refusé — autorise-le dans les réglages du navigateur."
        : "Micro ou sons du jeu indisponibles sur cet appareil.");
    }
  }, [myPlayerId, send, startOffer]);

  useEffect(() => {
    enabledRef.current = enabled;
    if (enabled) {
      void startPublishing();
    } else {
      stopPublishing();
      setError(null);
    }
  }, [enabled, startPublishing, stopPublishing]);

  signalHandlerRef.current = (signal: Signal) => {
    if (!signal || signal.from === myPlayerId) return;
    if (signal.to && signal.to !== myPlayerId) return;
    switch (signal.type) {
      case "stream-start": {
        remotePublishing.current.add(signal.from);
        if (!enabledRef.current) break;
        if (myPlayerId && myPlayerId < signal.from) void startOffer(signal.from);
        else send({ type: "request", from: myPlayerId ?? "", to: signal.from });
        break;
      }
      case "request": {
        if (enabledRef.current && myPlayerId && myPlayerId < signal.from) {
          void startOffer(signal.from);
        }
        break;
      }
      case "offer": {
        const stream = localRef.current;
        if (!enabledRef.current || !stream || !myPlayerId || myPlayerId < signal.from) break;
        if (peers.current.has(signal.from)) closePeer(signal.from);
        const peer = openPeer(signal.from);
        stream.getTracks().forEach((track) => peer.addTrack(track, stream));
        void peer.setRemoteDescription(new RTCSessionDescription(signal.payload as RTCSessionDescriptionInit))
          .then(async () => {
            await flushPendingIce(signal.from, peer);
            const answer = await peer.createAnswer();
            await peer.setLocalDescription(answer);
            send({ type: "answer", from: myPlayerId, to: signal.from, payload: answer });
          })
          .catch(() => {
            closePeer(signal.from);
            setError("Impossible d’établir la connexion audio avec un joueur.");
          });
        break;
      }
      case "answer": {
        const peer = peers.current.get(signal.from);
        if (peer?.signalingState === "have-local-offer") {
          void peer.setRemoteDescription(new RTCSessionDescription(signal.payload as RTCSessionDescriptionInit))
            .then(() => flushPendingIce(signal.from, peer))
            .catch(() => setError("Impossible de terminer la connexion audio avec un joueur."));
        }
        break;
      }
      case "ice": {
        const peer = peers.current.get(signal.from);
        if (!peer || !peer.remoteDescription) {
          const pending = pendingIceRef.current.get(signal.from) ?? [];
          pending.push(signal.payload as RTCIceCandidateInit);
          pendingIceRef.current.set(signal.from, pending);
          break;
        }
        void peer.addIceCandidate(new RTCIceCandidate(signal.payload as RTCIceCandidateInit))
          .catch(() => setError("Un élément réseau a empêché la connexion audio."));
        break;
      }
      case "stream-end": {
        remotePublishing.current.delete(signal.from);
        closePeer(signal.from);
        break;
      }
    }
  };

  useEffect(() => {
    if (!channel) return;
    const dispatcher = ({ payload }: { payload: unknown }) => signalHandlerRef.current(payload as Signal);
    channel.on("broadcast", { event: "media" }, dispatcher);
  }, [channel]);

  useEffect(() => () => {
    microphoneRef.current?.getTracks().forEach((track) => track.stop());
    disconnectMicrophoneRef.current?.();
    for (const peer of peers.current.values()) peer.close();
    peers.current.clear();
    pendingIceRef.current.clear();
  }, []);

  return { localStream, remoteStreams, error };
}
