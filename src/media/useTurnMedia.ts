import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";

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
  isPresenter: boolean;
  enabled: boolean;
};

export type TurnMedia = {
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  presenterPlayerId: string | null;
  error: string | null;
};

/**
 * Pair-à-pair audio/vidéo pour le tour en cours : seul le joueur actif
 * diffuse (caméra + micro), les autres joueurs le regardent via des
 * connexions WebRTC directes. La signalisation passe par le canal
 * Supabase Realtime de la partie.
 */
export function useTurnMedia({ channel, myPlayerId, isPresenter, enabled }: TurnMediaArgs): TurnMedia {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [presenterPlayerId, setPresenterPlayerId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const peers = useRef(new Map<string, RTCPeerConnection>());
  const localRef = useRef<MediaStream | null>(null);
  const activeRef = useRef(false);
  const presenterRef = useRef<string | null>(null);
  const signalHandlerRef = useRef<(signal: Signal) => void>(() => {});

  useEffect(() => { presenterRef.current = presenterPlayerId; }, [presenterPlayerId]);

  const send = useCallback((signal: Signal) => {
    void channel?.send({ type: "broadcast", event: "media", payload: signal });
  }, [channel]);

  const closePeer = useCallback((peerId: string) => {
    const peer = peers.current.get(peerId);
    if (peer) {
      peer.ontrack = null;
      peer.onicecandidate = null;
      peer.close();
      peers.current.delete(peerId);
    }
  }, []);

  const closeAll = useCallback(() => {
    for (const peerId of [...peers.current.keys()]) closePeer(peerId);
  }, [closePeer]);

  const stopPresenter = useCallback((broadcast = true) => {
    if (broadcast) send({ type: "stream-end", from: myPlayerId ?? "" });
    closeAll();
    localRef.current?.getTracks().forEach((track) => track.stop());
    localRef.current = null;
    setLocalStream(null);
  }, [closeAll, myPlayerId, send]);

  const attachPresenterHandlers = useCallback((peer: RTCPeerConnection, viewerId: string) => {
    const stream = localRef.current;
    if (stream) stream.getTracks().forEach((track) => peer.addTrack(track, stream));
    peer.onicecandidate = (event) => {
      if (event.candidate) send({ type: "ice", from: myPlayerId ?? "", to: viewerId, payload: event.candidate.toJSON() });
    };
  }, [myPlayerId, send]);

  const startPresenter = useCallback(async () => {
    if (activeRef.current) return;
    activeRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 } },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      if (!activeRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      localRef.current = stream;
      setLocalStream(stream);
      setError(null);
      send({ type: "stream-start", from: myPlayerId ?? "" });
    } catch (mediaError) {
      activeRef.current = false;
      const name = mediaError instanceof DOMException ? mediaError.name : "";
      setError(name === "NotAllowedError"
        ? "Accès caméra/micro refusé — autorisez-le dans votre navigateur pour partager votre tour."
        : "Caméra/micro indisponible sur cet appareil.");
    }
  }, [myPlayerId, send]);

  // Cycle de vie du présentateur (joueur actif)
  useEffect(() => {
    if (enabled && isPresenter) {
      void startPresenter();
      return () => { activeRef.current = false; stopPresenter(); };
    }
    activeRef.current = false;
    stopPresenter();
  }, [enabled, isPresenter, startPresenter, stopPresenter]);

  // Logique de signalisation (mise à jour à chaque rendu, appelée par le dispatcher stable)
  signalHandlerRef.current = (signal: Signal) => {
    if (!signal || signal.from === myPlayerId) return;
    if (signal.to && signal.to !== myPlayerId) return;
    switch (signal.type) {
      case "stream-start": {
        setPresenterPlayerId(signal.from);
        if (!activeRef.current) {
          closeAll();
          setRemoteStream(null);
          send({ type: "request", from: myPlayerId ?? "", to: signal.from });
        }
        break;
      }
      case "stream-end": {
        if (presenterRef.current === signal.from || presenterRef.current === null) {
          closeAll();
          setRemoteStream(null);
          setPresenterPlayerId(null);
        }
        break;
      }
      case "request": {
        if (!activeRef.current || !localRef.current) break;
        closePeer(signal.from);
        const peer = createPeer();
        peers.current.set(signal.from, peer);
        attachPresenterHandlers(peer, signal.from);
        void peer.createOffer().then(async (offer) => {
          await peer.setLocalDescription(offer);
          send({ type: "offer", from: myPlayerId ?? "", to: signal.from, payload: offer });
        });
        break;
      }
      case "offer": {
        closeAll();
        const peer = createPeer();
        peers.current.set(signal.from, peer);
        peer.ontrack = (event) => setRemoteStream(event.streams[0] ?? null);
        peer.onicecandidate = (event) => {
          if (event.candidate) send({ type: "ice", from: myPlayerId ?? "", to: signal.from, payload: event.candidate.toJSON() });
        };
        void peer.setRemoteDescription(new RTCSessionDescription(signal.payload as RTCSessionDescriptionInit))
          .then(async () => {
            const answer = await peer.createAnswer();
            await peer.setLocalDescription(answer);
            send({ type: "answer", from: myPlayerId ?? "", to: signal.from, payload: answer });
          })
          .catch(() => setError("Impossible d'établir la connexion vidéo avec le joueur actif."));
        setPresenterPlayerId(signal.from);
        break;
      }
      case "answer": {
        const peer = peers.current.get(signal.from);
        if (peer) void peer.setRemoteDescription(new RTCSessionDescription(signal.payload as RTCSessionDescriptionInit));
        break;
      }
      case "ice": {
        const peer = peers.current.get(signal.from);
        if (peer) void peer.addIceCandidate(new RTCIceCandidate(signal.payload as RTCIceCandidateInit)).catch(() => { /* candidat hors délai */ });
        break;
      }
    }
  };

  // Dispatcher stable : un seul abonnement par canal, jamais accumulé
  useEffect(() => {
    if (!channel) return;
    const dispatcher = ({ payload }: { payload: unknown }) => signalHandlerRef.current(payload as Signal);
    channel.on("broadcast", { event: "media" }, dispatcher);
  }, [channel]);

  // Nettoyage complet au démontage
  useEffect(() => () => {
    localRef.current?.getTracks().forEach((track) => track.stop());
    for (const peer of peers.current.values()) peer.close();
    peers.current.clear();
  }, []);

  return { localStream, remoteStream, presenterPlayerId, error };
}
