export type AvatarState =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "success"
  | "interrupted"
  | "error";

export interface VisemeFrame {
  aperture: number; // 0..1 jaw open
  spread: number; // -0.5..0.8 horizontal lip shape (- rounded, + wide/smile)
  round: number; // 0..1 O/U lip rounding
  energy: number; // 0..1 vocal energy for head cadence
  smile: number; // 0..1 natural expression smile
}

const ZERO_VISEME: VisemeFrame = {
  aperture: 0,
  spread: 0.08,
  round: 0,
  energy: 0,
  smile: 0.14,
};

/**
 * Web Audio API AnalyserNode spectral lip-sync driver for neural MP3 playback.
 * Synchronizes avatar jaw/lip movement frame-by-frame to real vocal energy & F1/F2 formants.
 */
export class LipSyncDriver {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private connectedElements = new WeakSet<HTMLMediaElement>();

  private active = false;
  private current: VisemeFrame = { ...ZERO_VISEME };

  attachAudioElement(el: HTMLAudioElement) {
    if (typeof window === "undefined") return;
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!this.audioCtx) {
        this.audioCtx = new Ctx();
      }
      if (this.audioCtx.state === "suspended") {
        void this.audioCtx.resume();
      }
      if (!this.analyser) {
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 512;
        this.analyser.smoothingTimeConstant = 0.52;
        this.freqBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      }
      if (!this.connectedElements.has(el)) {
        const src = this.audioCtx.createMediaElementSource(el);
        src.connect(this.analyser);
        this.analyser.connect(this.audioCtx.destination);
        this.connectedElements.add(el);
      }
      this.active = true;
    } catch {
      this.active = false;
    }
  }

  stop() {
    this.active = false;
  }

  sample(state: AvatarState): VisemeFrame {
    let targetA = 0;
    let targetS = 0.08;
    let targetR = 0;
    let targetE = 0;
    const targetSmile =
      state === "success"
        ? 0.42
        : state === "idle"
          ? 0.22
          : state === "listening"
            ? 0.14
            : state === "thinking"
              ? 0.03
              : 0.1;

    if (state === "speaking" && this.active && this.analyser && this.freqBins && this.audioCtx) {
      this.analyser.getByteFrequencyData(this.freqBins);
      const nyquist = this.audioCtx.sampleRate / 2;
      const binHz = nyquist / this.freqBins.length;
      let f1Sum = 0;
      let f1Count = 0;
      let f2Sum = 0;
      let f2Count = 0;
      for (let i = 0; i < this.freqBins.length; i++) {
        const hz = i * binHz;
        if (hz >= 210 && hz <= 980) {
          f1Sum += this.freqBins[i];
          f1Count++;
        } else if (hz > 980 && hz <= 3400) {
          f2Sum += this.freqBins[i];
          f2Count++;
        }
      }
      const f1 = f1Count ? f1Sum / f1Count / 255 : 0;
      const f2 = f2Count ? f2Sum / f2Count / 255 : 0;
      const rawEnergy = Math.min(1, f1 * 1.95 + f2 * 0.85);
      targetA = rawEnergy < 0.045 ? 0 : Math.min(1, Math.pow(f1 * 2.2, 0.86));
      targetS = rawEnergy < 0.045 ? 0.06 : Math.max(-0.35, Math.min(0.65, (f2 - f1 * 0.42) * 1.45));
      targetR = targetS < -0.1 ? Math.min(0.85, -targetS * 2.1) : 0;
      targetE = rawEnergy;
    }

    const atk = targetA > this.current.aperture ? 0.52 : 0.34;
    this.current.aperture += (targetA - this.current.aperture) * atk;
    this.current.spread += (targetS - this.current.spread) * 0.36;
    this.current.round += (targetR - this.current.round) * 0.36;
    this.current.energy += (targetE - this.current.energy) * 0.25;
    this.current.smile += (targetSmile - this.current.smile) * 0.09;

    return this.current;
  }
}

export interface MicSessionCallbacks {
  onVolume: (level: number) => void;
  onComplete: (audioBlob: Blob) => void;
  onError: (friendlyMessage: string) => void;
}

/**
 * Browser-independent microphone capture via MediaRecorder + Web Audio VAD.
 * Eliminates Chrome's brittle cloud webkitSpeechRecognition network errors.
 */
export class MicRecorderSession {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private rafId = 0;
  private stopped = false;
  private speechDetectedAt = 0;
  private lastLoudAt = 0;
  private startedAt = 0;

  async start(autoStopOnSilence: boolean, cb: MicSessionCallbacks): Promise<boolean> {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      cb.onError("Audio capture isn't supported in this browser. Type your message below instead.");
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err: any) {
      const name = err?.name || "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        cb.onError(
          "I need microphone permission to hear you. You can enable it in your browser settings or type your message instead."
        );
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        cb.onError("No microphone was detected on your device. You can type your message below anytime.");
      } else {
        cb.onError("I couldn't open your microphone right now. Feel free to type your message below.");
      }
      return false;
    }

    const mimeCandidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus",
      "audio/mp4",
    ];
    const mimeType = mimeCandidates.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) || "";

    try {
      this.recorder = mimeType
        ? new MediaRecorder(this.stream, { mimeType })
        : new MediaRecorder(this.stream);
    } catch {
      this.cleanupTracks();
      cb.onError("Voice recording isn't supported on this browser configuration. Type your question below.");
      return false;
    }

    this.chunks = [];
    this.stopped = false;
    this.startedAt = performance.now();
    this.speechDetectedAt = 0;
    this.lastLoudAt = this.startedAt;

    this.recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
    };

    this.recorder.onstop = () => {
      const blob = new Blob(this.chunks, { type: mimeType || "audio/webm" });
      this.cleanupTracks();
      if (!this.stopped) return;
      cb.onComplete(blob);
    };

    // Real-time Web Audio volume meter + end-of-speech silence VAD
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
      const source = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      source.connect(this.analyser);
      const timeData = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));

      const pollMeter = () => {
        if (!this.analyser || this.stopped) return;
        this.analyser.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const norm = (timeData[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        const level = Math.min(1, rms * 4.5);
        cb.onVolume(level);

        const now = performance.now();
        if (rms > 0.025) {
          if (!this.speechDetectedAt) this.speechDetectedAt = now;
          this.lastLoudAt = now;
        }

        // In Hands-Free Continuous mode, wait for speech + clean 1.3s pause before finishing turn
        if (autoStopOnSilence && this.speechDetectedAt > 0 && now - this.lastLoudAt > 1300 && now - this.startedAt > 900) {
          this.stopAndEmit();
          return;
        }

        this.rafId = requestAnimationFrame(pollMeter);
      };
      this.rafId = requestAnimationFrame(pollMeter);
    } catch {
      // Meter is optional; recording still runs cleanly
    }

    this.recorder.start(180);
    return true;
  }

  stopAndEmit() {
    if (this.stopped) return;
    this.stopped = true;
    cancelAnimationFrame(this.rafId);
    if (this.recorder && this.recorder.state !== "inactive") {
      try {
        this.recorder.stop();
      } catch {
        this.cleanupTracks();
      }
    } else {
      this.cleanupTracks();
    }
  }

  cancel() {
    this.stopped = false;
    cancelAnimationFrame(this.rafId);
    if (this.recorder && this.recorder.state !== "inactive") {
      try {
        this.recorder.onstop = null;
        this.recorder.stop();
      } catch {
        // ignore
      }
    }
    this.cleanupTracks();
  }

  private cleanupTracks() {
    cancelAnimationFrame(this.rafId);
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.analyser = null;
    this.recorder = null;
  }
}
