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
  enabled: boolean;
};

export type TurnMedia = {
  localStream: MediaStream | null;
  remoteStreams: Record<string, MediaStream>;
  error: string | null;
};

/**
 * Salle audio pair-à-pair en mesh : chaque joueur qui active son micro
 * diffuse son flux, et tous les participants connectés s'entendent
 * simultanément. La signalisation passe par le canal Supabase Realtime.
 */
export function useTurnMedia({ channel, myPlayerId, enabled }: TurnMediaArgs): TurnMedia {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [error, setError] = useState<string | null>(null);
  const outPeers = useRef(new Map<string, RTCPeerConnection>());
  const inPeers = useRef(new Map<string, RTCPeerConnection>());
  const localRef = useRef<MediaStream | null>(null);
  const enabledRef = useRef(false);
  const signalHandlerRef = useRef<(signal: Signal) => void>(() => {});

  const send = useCallback((signal: Signal) => {
    void channel?.send({ type: "broadcast", event: "media", payload: signal });
  }, [channel]);

  const closeOut = useCallback((peerId: string) => {
    const peer = outPeers.current.get(peerId);
    if (peer) {
      peer.ontrack = null;
      peer.onicecandidate = null;
      peer.close();
      outPeers.current.delete(peerId);
    }
  }, []);

  const closeIn = useCallback((peerId: string) => {
    const peer = inPeers.current.get(peerId);
    if (peer) {
      peer.ontrack = null;
      peer.onicecandidate = null;
      peer.close();
      inPeers.current.delete(peerId);
    }
    setRemoteStreams((current) => {
      if (!(peerId in current)) return current;
      const next = { ...current };
      delete next[peerId];
      return next;
    });
  }, []);

  const stopPublishing = useCallback((broadcast = true) => {
    if (broadcast) send({ type: "stream-end", from: myPlayerId ?? "" });
    for (const peerId of [...outPeers.current.keys()]) closeOut(peerId);
    localRef.current?.getTracks().forEach((track) => track.stop());
    localRef.current = null;
    setLocalStream(null);
  }, [closeOut, myPlayerId, send]);

  const startPublishing = useCallback(async () => {
    if (localRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      if (!enabledRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      localRef.current = stream;
      setLocalStream(stream);
      setError(null);
      send({ type: "stream-start", from: myPlayerId ?? "" });
    } catch (mediaError) {
      const name = mediaError instanceof DOMException ? mediaError.name : "";
      setError(name === "NotAllowedError"
        ? "Accès micro refusé — autorisez-le dans votre navigateur pour rejoindre la salle audio."
        : "Micro indisponible sur cet appareil.");
    }
  }, [myPlayerId, send]);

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
        if (enabledRef.current && !inPeers.current.has(signal.from)) {
          send({ type: "request", from: myPlayerId ?? "", to: signal.from });
        }
        break;
      }
      case "request": {
        if (!localRef.current || !enabledRef.current) break;
        closeOut(signal.from);
        const peer = createPeer();
        outPeers.current.set(signal.from, peer);
        const stream = localRef.current;
        stream.getTracks().forEach((track) => peer.addTrack(track, stream));
        peer.onicecandidate = (event) => {
          if (event.candidate) send({ type: "ice", from: myPlayerId ?? "", to: signal.from, payload: event.candidate.toJSON() });
        };
        void peer.createOffer().then(async (offer) => {
          await peer.setLocalDescription(offer);
          send({ type: "offer", from: myPlayerId ?? "", to: signal.from, payload: offer });
        });
        break;
      }
      case "offer": {
        closeIn(signal.from);
        const peer = createPeer();
        inPeers.current.set(signal.from, peer);
        peer.ontrack = (event) => {
          const remote = event.streams[0];
          if (remote) setRemoteStreams((current) => ({ ...current, [signal.from]: remote }));
        };
        peer.onicecandidate = (event) => {
          if (event.candidate) send({ type: "ice", from: myPlayerId ?? "", to: signal.from, payload: event.candidate.toJSON() });
        };
        void peer.setRemoteDescription(new RTCSessionDescription(signal.payload as RTCSessionDescriptionInit))
          .then(async () => {
            const answer = await peer.createAnswer();
            await peer.setLocalDescription(answer);
            send({ type: "answer", from: myPlayerId ?? "", to: signal.from, payload: answer });
          })
          .catch(() => setError("Impossible d'établir la connexion audio avec un joueur."));
        break;
      }
      case "answer": {
        const peer = outPeers.current.get(signal.from);
        if (peer) void peer.setRemoteDescription(new RTCSessionDescription(signal.payload as RTCSessionDescriptionInit));
        break;
      }
      case "ice": {
        const peer = inPeers.current.get(signal.from) ?? outPeers.current.get(signal.from);
        if (peer) void peer.addIceCandidate(new RTCIceCandidate(signal.payload as RTCIceCandidateInit)).catch(() => { /* candidat hors délai */ });
        break;
      }
      case "stream-end": {
        closeIn(signal.from);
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
    localRef.current?.getTracks().forEach((track) => track.stop());
    for (const peer of outPeers.current.values()) peer.close();
    for (const peer of inPeers.current.values()) peer.close();
    outPeers.current.clear();
    inPeers.current.clear();
  }, []);

  return { localStream, remoteStreams, error };
}
