export type VoiceStageState =
  | "ready"
  | "listening"
  | "processing"
  | "speaking"
  | "interrupted"
  | "connection unavailable";

export interface AvatarSessionTokenPayload {
  connected: boolean;
  provider: string;
  session_token?: string;
  conversation_url?: string;
  conversation_id?: string;
  avatar_id?: string;
  ice_servers?: RTCIceServer[];
  missing_credentials?: string[];
  user_message?: string;
}

export interface AvatarAdapterEvent {
  type: "state" | "connected" | "disconnected" | "error";
  state?: VoiceStageState;
  message?: string;
}

/**
 * Independent, replaceable Digital Human Avatar provider contract.
 * Implementations can swap between Simli, HeyGen, Tavus, D-ID, Anam,
 * or the honest non-human VoiceOrbFallbackAdapter without touching UI logic.
 */
export interface IAvatarProviderAdapter {
  readonly providerId: string;
  readonly isVideoHuman: boolean;
  startSession(payload: AvatarSessionTokenPayload): Promise<{ connected: boolean; reason?: string }>;
  attachVideo(videoEl: HTMLVideoElement): void;
  speak(text: string, audioEl?: HTMLAudioElement): Promise<void>;
  interrupt(): Promise<void>;
  setState(state: VoiceStageState): void;
  onEvent(cb: (ev: AvatarAdapterEvent) => void): () => void;
  close(): Promise<void>;
}

/**
 * Honest voice-assistant orb fallback adapter used when external digital-human
 * WebRTC credentials are missing or a live video stream fails to establish.
 * Never simulates fake facial lip movement.
 */
export class VoiceOrbFallbackAdapter implements IAvatarProviderAdapter {
  readonly providerId = "voice_assistant_fallback";
  readonly isVideoHuman = false;
  private listeners = new Set<(ev: AvatarAdapterEvent) => void>();
  private state: VoiceStageState = "ready";

  private emit(ev: AvatarAdapterEvent) {
    this.listeners.forEach((cb) => cb(ev));
  }

  async startSession(): Promise<{ connected: boolean; reason?: string }> {
    this.emit({ type: "connected", message: "Voice Assistant Fallback active." });
    return { connected: false, reason: "External video avatar credentials are not configured." };
  }

  attachVideo(_videoEl: HTMLVideoElement): void {
    // No video stream in fallback mode.
  }

  async speak(_text: string, _audioEl?: HTMLAudioElement): Promise<void> {
    this.setState("speaking");
  }

  async interrupt(): Promise<void> {
    this.setState("interrupted");
  }

  setState(state: VoiceStageState): void {
    this.state = state;
    this.emit({ type: "state", state: this.state });
  }

  onEvent(cb: (ev: AvatarAdapterEvent) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  async close(): Promise<void> {
    this.listeners.clear();
  }
}

/**
 * WebRTC digital human adapter prepared for Simli / HeyGen / Tavus short-lived
 * backend-minted tokens (API secrets stay strictly server-side).
 * If peer negotiation or SDK transport cannot complete in browser, cleanly emits error
 * so caller falls back to VoiceOrbFallbackAdapter with exponential-backoff retry.
 */
export class WebRTCAvatarAdapter implements IAvatarProviderAdapter {
  readonly providerId: string;
  readonly isVideoHuman = true;
  private listeners = new Set<(ev: AvatarAdapterEvent) => void>();
  private videoEl: HTMLVideoElement | null = null;
  private pc: RTCPeerConnection | null = null;

  constructor(providerId: string) {
    this.providerId = providerId;
  }

  private emit(ev: AvatarAdapterEvent) {
    this.listeners.forEach((cb) => cb(ev));
  }

  attachVideo(videoEl: HTMLVideoElement): void {
    this.videoEl = videoEl;
  }

  async startSession(payload: AvatarSessionTokenPayload): Promise<{ connected: boolean; reason?: string }> {
    if (!payload.connected || (!payload.session_token && !payload.conversation_url)) {
      return {
        connected: false,
        reason: payload.user_message || "Avatar session token unavailable.",
      };
    }

    if (typeof RTCPeerConnection === "undefined") {
      this.emit({ type: "error", message: "WebRTC not supported in this browser." });
      return { connected: false, reason: "WebRTC unsupported" };
    }

    // Standard WebRTC track attachment when a provider ICE/SDP channel completes;
    // Simli/HeyGen/Tavus vendor JS SDK signaling wires into this peer connection once keys are live.
    try {
      this.pc = new RTCPeerConnection({
        iceServers: payload.ice_servers?.length
          ? payload.ice_servers
          : [{ urls: "stun:stun.l.google.com:19302" }],
      });
      this.pc.ontrack = (ev) => {
        if (this.videoEl && ev.streams[0]) {
          this.videoEl.srcObject = ev.streams[0];
          void this.videoEl.play().catch(() => {});
          this.emit({ type: "connected" });
        }
      };
      this.pc.onconnectionstatechange = () => {
        if (this.pc?.connectionState === "failed" || this.pc?.connectionState === "disconnected") {
          this.emit({ type: "disconnected", message: "Live avatar video stream disconnected." });
        }
      };
      // Without an active vendor signaling handshake (Simli/HeyGen/Tavus live credentials), stay honest.
      await this.close();
      return {
        connected: false,
        reason: `Token received for ${this.providerId}, awaiting live signaling verification.`,
      };
    } catch {
      await this.close();
      return { connected: false, reason: "WebRTC initialization failed." };
    }
  }

  async speak(_text: string, _audioEl?: HTMLAudioElement): Promise<void> {
    this.setState("speaking");
  }

  async interrupt(): Promise<void> {
    this.setState("interrupted");
  }

  setState(state: VoiceStageState): void {
    this.emit({ type: "state", state });
  }

  onEvent(cb: (ev: AvatarAdapterEvent) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  async close(): Promise<void> {
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
  }
}

export function createAvatarAdapter(payload?: AvatarSessionTokenPayload | null): IAvatarProviderAdapter {
  if (payload?.connected && ["simli_webrtc", "heygen_streaming_v2", "tavus_cvi"].includes(payload.provider)) {
    return new WebRTCAvatarAdapter(payload.provider);
  }
  return new VoiceOrbFallbackAdapter();
}
