"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Daily, {
  type DailyCall,
  type DailyEventObjectAppMessage,
  type DailyEventObjectFatalError,
  type DailyEventObjectParticipant,
  type DailyEventObjectParticipantLeft,
  type DailyEventObjectTrack,
  type DailyParticipant,
} from "@daily-co/daily-js";

export type TavusSessionStatus = "idle" | "loading" | "connected" | "error" | "fallback";

interface UseTavusDailyAvatarOptions {
  autoConnect?: boolean;
  speakerMuted?: boolean;
  onReplicaSpeakingChange?: (speaking: boolean) => void;
  onUtterance?: (role: "user" | "assistant", text: string) => void;
}

function parseConvIdFromUrl(url: string): string {
  try {
    return new URL(url).pathname.replace(/^\/+/, "").split("/")[0] || "";
  } catch {
    return "";
  }
}

export function useTavusDailyAvatar(options: UseTavusDailyAvatarOptions = {}) {
  const { autoConnect = true, speakerMuted = false, onReplicaSpeakingChange, onUtterance } = options;

  const [status, setStatus] = useState<TavusSessionStatus>(autoConnect ? "loading" : "idle");
  const [remoteVideoReady, setRemoteVideoReady] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [micAvailable, setMicAvailable] = useState(true);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string>(
    "External digital human credentials not configured — audio waveform active."
  );

  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const callObjRef = useRef<DailyCall | null>(null);
  const activeUrlRef = useRef<string | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const connectingRef = useRef(false);
  const speakerMutedRef = useRef(speakerMuted);
  const speakingCbRef = useRef(onReplicaSpeakingChange);
  const utteranceCbRef = useRef(onUtterance);

  speakerMutedRef.current = speakerMuted;
  speakingCbRef.current = onReplicaSpeakingChange;
  utteranceCbRef.current = onUtterance;

  const syncAudioElement = useCallback(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    audioEl.muted = speakerMutedRef.current;
    if (audioEl.srcObject !== audioStreamRef.current) {
      audioEl.srcObject = audioStreamRef.current;
    }
    if (audioStreamRef.current && !speakerMutedRef.current) {
      void audioEl
        .play()
        .then(() => {
          if (mountedRef.current) setAudioBlocked(false);
        })
        .catch(() => {
          if (mountedRef.current) setAudioBlocked(true);
        });
    }
  }, []);

  const syncVideoElement = useCallback(() => {
    const videoEl = remoteVideoRef.current;
    if (!videoEl) return;
    if (videoEl.srcObject !== videoStreamRef.current) {
      videoEl.srcObject = videoStreamRef.current;
    }
    if (videoStreamRef.current) {
      void videoEl.play().catch(() => {});
    }
  }, []);

  useEffect(() => {
    syncAudioElement();
  }, [speakerMuted, syncAudioElement]);

  const attachRemoteParticipantTracks = useCallback(
    (participant: DailyParticipant | null | undefined) => {
      if (!participant || participant.local) return;

      const vTrackState = participant.tracks?.video;
      if (vTrackState?.state === "playable" && vTrackState.persistentTrack) {
        const currentId = videoStreamRef.current?.getVideoTracks()[0]?.id;
        if (currentId !== vTrackState.persistentTrack.id) {
          videoStreamRef.current = new MediaStream([vTrackState.persistentTrack]);
        }
        syncVideoElement();
        if (mountedRef.current) {
          setRemoteVideoReady(true);
          setStatus("connected");
          setStatusNote("Live Tavus AI consultant active.");
        }
      }

      const aTrackState = participant.tracks?.audio;
      if (aTrackState?.state === "playable" && aTrackState.persistentTrack) {
        const currentAudioId = audioStreamRef.current?.getAudioTracks()[0]?.id;
        if (currentAudioId !== aTrackState.persistentTrack.id) {
          audioStreamRef.current = new MediaStream([aTrackState.persistentTrack]);
        }
        syncAudioElement();
      }
    },
    [syncAudioElement, syncVideoElement]
  );

  const destroyCallAndEndSession = useCallback(async (keepalive = false) => {
    const existingUrl = activeUrlRef.current;
    activeUrlRef.current = null;

    const callObj = callObjRef.current;
    callObjRef.current = null;
    if (callObj) {
      try {
        await callObj.leave();
      } catch {
        // ignore leave failure during teardown
      }
      try {
        await callObj.destroy();
      } catch {
        // ignore destroy failure during teardown
      }
    }

    videoStreamRef.current = null;
    audioStreamRef.current = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;

    if (mountedRef.current) {
      setRemoteVideoReady(false);
      setAudioBlocked(false);
      speakingCbRef.current?.(false);
    }

    if (existingUrl) {
      if (keepalive && typeof navigator !== "undefined" && navigator.sendBeacon) {
        try {
          const blob = new Blob([JSON.stringify({ conversation_url: existingUrl })], {
            type: "application/json",
          });
          navigator.sendBeacon("/api/musafir/tavus/end", blob);
          return;
        } catch {
          // fallback to fetch keepalive below
        }
      }
      void fetch("/api/musafir/tavus/end", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_url: existingUrl }),
        keepalive,
      }).catch(() => {});
    }
  }, []);

  const endConversation = useCallback(async () => {
    connectingRef.current = false;
    await destroyCallAndEndSession(false);
    if (mountedRef.current) {
      setError(null);
      setStatus("idle");
      setStatusNote("Session ended. Click Start Conversation to reconnect MUSAFIR.");
    }
  }, [destroyCallAndEndSession]);

  const startConversation = useCallback(async () => {
    if (connectingRef.current) return;
    connectingRef.current = true;

    await destroyCallAndEndSession(false);
    if (!mountedRef.current) {
      connectingRef.current = false;
      return;
    }

    setStatus("loading");
    setError(null);
    setRemoteVideoReady(false);
    setAudioBlocked(false);

    try {
      const resp = await fetch("/api/musafir/tavus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      });
      const data = (await resp.json().catch(() => ({}))) as {
        conversation_url?: string | null;
        fallback?: boolean;
        error?: string;
      };

      if (!mountedRef.current) return;

      if (data.fallback) {
        setStatus("fallback");
        setStatusNote(
          "Tavus API key not configured in .env.local — voice assistant fallback active."
        );
        return;
      }

      if (!resp.ok || !data.conversation_url) {
        setStatus("error");
        setError(data.error || "Could not start the live Tavus AI session. Please retry.");
        return;
      }

      const convUrl = data.conversation_url;
      activeUrlRef.current = convUrl;

      const wireListeners = (call: DailyCall) => {
        call.on("joined-meeting", () => {
          const all = call.participants();
          Object.values(all).forEach((p) => {
            if (!p.local) attachRemoteParticipantTracks(p);
          });
        });

        call.on("participant-joined", (ev?: DailyEventObjectParticipant) => {
          attachRemoteParticipantTracks(ev?.participant);
        });

        call.on("participant-updated", (ev?: DailyEventObjectParticipant) => {
          attachRemoteParticipantTracks(ev?.participant);
        });

        call.on("track-started", (ev?: DailyEventObjectTrack) => {
          if (!ev?.participant || ev.participant.local) return;
          attachRemoteParticipantTracks(ev.participant);
        });

        call.on("track-stopped", (ev?: DailyEventObjectTrack) => {
          if (!ev?.participant || ev.participant.local) return;
          if (ev.type === "video") {
            videoStreamRef.current = null;
            if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
            if (mountedRef.current) setRemoteVideoReady(false);
          } else if (ev.type === "audio") {
            audioStreamRef.current = null;
            if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
          }
        });

        call.on("participant-left", (ev?: DailyEventObjectParticipantLeft) => {
          if (!ev?.participant || ev.participant.local) return;
          videoStreamRef.current = null;
          audioStreamRef.current = null;
          if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
          if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
          if (mountedRef.current) {
            setRemoteVideoReady(false);
            speakingCbRef.current?.(false);
          }
        });

        call.on("app-message", (ev?: DailyEventObjectAppMessage) => {
          const msg = ev?.data as
            | {
                message_type?: string;
                event_type?: string;
                properties?: { role?: string; speech?: string };
              }
            | undefined;
          if (!msg || msg.message_type !== "conversation") return;
          const role = msg.properties?.role;
          if (msg.event_type === "conversation.started_speaking") {
            if (role === "pal" || role === "replica") {
              speakingCbRef.current?.(true);
            }
          } else if (msg.event_type === "conversation.stopped_speaking") {
            if (role === "pal" || role === "replica") {
              speakingCbRef.current?.(false);
            }
          } else if (msg.event_type === "conversation.utterance") {
            const text = (msg.properties?.speech || "").trim();
            if (text) {
              utteranceCbRef.current?.(
                role === "user" ? "user" : "assistant",
                text
              );
            }
          }
        });

        call.on("error", (ev?: DailyEventObjectFatalError) => {
          if (!mountedRef.current) return;
          const msg = (ev?.errorMsg || "").trim();
          if (msg.toLowerCase().includes("meeting has ended")) {
            void destroyCallAndEndSession(false);
            setStatus("idle");
            setStatusNote("Conversation ended. Click Start Conversation to reconnect MUSAFIR.");
            return;
          }
          setError(msg || "Live avatar media stream encountered an error.");
          setStatus("error");
        });
      };

      let call: DailyCall;
      try {
        call = Daily.createCallObject({
          videoSource: false,
          audioSource: true,
        });
        callObjRef.current = call;
        wireListeners(call);
        await call.join({
          url: convUrl,
          startVideoOff: true,
          startAudioOff: false,
        });
        if (mountedRef.current) {
          setMicAvailable(true);
          setMicMuted(false);
        }
      } catch {
        // Fallback seamlessly to receive-only if browser has no mic or denied permission
        try {
          await callObjRef.current?.destroy();
        } catch {
          // ignore
        }
        call = Daily.createCallObject({
          videoSource: false,
          audioSource: false,
        });
        callObjRef.current = call;
        wireListeners(call);
        await call.join({
          url: convUrl,
          startVideoOff: true,
          startAudioOff: true,
        });
        if (mountedRef.current) {
          setMicAvailable(false);
          setMicMuted(true);
        }
      }

      if (mountedRef.current && callObjRef.current) {
        const currentParticipants = callObjRef.current.participants();
        Object.values(currentParticipants).forEach((p) => {
          if (!p.local) attachRemoteParticipantTracks(p);
        });
        setStatus("connected");
      }
    } catch {
      await destroyCallAndEndSession(false);
      if (mountedRef.current) {
        setStatus("error");
        setError("Could not establish the live Tavus WebRTC connection. Please retry.");
      }
    } finally {
      connectingRef.current = false;
    }
  }, [attachRemoteParticipantTracks, destroyCallAndEndSession]);

  const toggleMute = useCallback(async () => {
    const call = callObjRef.current;
    if (!call) return;
    if (!micAvailable) {
      // Attempt enabling audio input dynamically on user gesture
      try {
        await call.setInputDevicesAsync({ audioDeviceId: "default" });
        call.setLocalAudio(true);
        setMicAvailable(true);
        setMicMuted(false);
      } catch {
        setError("Microphone access is unavailable in this browser.");
      }
      return;
    }
    const nextMuted = !micMuted;
    call.setLocalAudio(!nextMuted);
    setMicMuted(nextMuted);
  }, [micAvailable, micMuted]);

  const unlockAudio = useCallback(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    audioEl.muted = false;
    void audioEl
      .play()
      .then(() => {
        if (mountedRef.current) setAudioBlocked(false);
      })
      .catch(() => {});
  }, []);

  const echoSpeech = useCallback((text: string) => {
    const call = callObjRef.current;
    const convUrl = activeUrlRef.current;
    const clean = text.trim();
    if (!call || !convUrl || !clean) return false;
    const convId = parseConvIdFromUrl(convUrl);
    if (!convId) return false;
    try {
      call.sendAppMessage(
        {
          message_type: "conversation",
          event_type: "conversation.echo",
          conversation_id: convId,
          properties: {
            modality: "text",
            text: clean,
            done: true,
          },
        },
        "*"
      );
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (autoConnect) {
      const timer = setTimeout(() => {
        if (mountedRef.current) {
          void startConversation();
        }
      }, 60);
      return () => {
        clearTimeout(timer);
        mountedRef.current = false;
        void destroyCallAndEndSession(true);
      };
    }
    return () => {
      mountedRef.current = false;
      void destroyCallAndEndSession(true);
    };
  }, [autoConnect, destroyCallAndEndSession, startConversation]);

  return {
    status,
    remoteVideoReady,
    micMuted,
    micAvailable,
    audioBlocked,
    error,
    statusNote,
    remoteVideoRef,
    remoteAudioRef,
    syncVideoElement,
    syncAudioElement,
    startConversation,
    endConversation,
    toggleMute,
    unlockAudio,
    echoSpeech,
  };
}
