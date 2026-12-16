export type AvatarState =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "success"
  | "interrupted"
  | "error";

export type AvatarExpression = "attentive" | "happy" | "serious" | "explanatory";

export interface VisemeFrame {
  aperture: number; // 0..1 jaw open
  spread: number; // -0.5..0.8 horizontal lip shape (- rounded, + wide/smile)
  round: number; // 0..1 O/U lip rounding
  energy: number; // 0..1 vocal energy for head cadence
  smile: number; // 0..1 natural expression smile
  browBias: number; // -1..+1 emotional brow tone (serious vs happy/explanatory)
}

const ZERO_VISEME: VisemeFrame = {
  aperture: 0,
  spread: 0.08,
  round: 0,
  energy: 0,
  smile: 0.18,
  browBias: 0.1,
};

/**
 * High-responsiveness Web Audio API lip-sync driver.
 * Combines real-time Time-Domain RMS envelope with Baritone (85–950Hz) / Sibilant (1–3.8kHz) bands
 * so speech articulation matches every syllable cleanly and closes immediately on silence.
 */
export class LipSyncDriver {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private timeBins: Uint8Array<ArrayBuffer> | null = null;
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
        this.analyser.smoothingTimeConstant = 0.42;
        this.freqBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
        this.timeBins = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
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

  sample(state: AvatarState, expression: AvatarExpression = "attentive"): VisemeFrame {
    let targetA = 0;
    let targetS = 0.08;
    let targetR = 0;
    let targetE = 0;

    let targetSmile =
      state === "success"
        ? 0.46
        : state === "idle"
          ? 0.24
          : state === "listening"
            ? 0.18
            : state === "thinking"
              ? 0.04
              : 0.16;
    let targetBrowBias = state === "listening" ? 0.35 : state === "thinking" ? -0.18 : 0.1;

    if (state === "speaking" || state === "idle") {
      if (expression === "happy") {
        targetSmile = state === "speaking" ? 0.38 : 0.32;
        targetBrowBias = 0.42;
      } else if (expression === "serious") {
        targetSmile = 0.02;
        targetBrowBias = -0.45;
      } else if (expression === "explanatory") {
        targetSmile = 0.14;
        targetBrowBias = 0.32;
      }
    }

    if (
      state === "speaking" &&
      this.active &&
      this.analyser &&
      this.freqBins &&
      this.timeBins &&
      this.audioCtx
    ) {
      this.analyser.getByteTimeDomainData(this.timeBins);
      let sumSq = 0;
      for (let i = 0; i < this.timeBins.length; i++) {
        const n = (this.timeBins[i] - 128) / 128;
        sumSq += n * n;
      }
      const rms = Math.sqrt(sumSq / this.timeBins.length);

      this.analyser.getByteFrequencyData(this.freqBins);
      const nyquist = this.audioCtx.sampleRate / 2;
      const binHz = nyquist / this.freqBins.length;
      let f1Sum = 0;
      let f1Count = 0;
      let f2Sum = 0;
      let f2Count = 0;
      for (let i = 0; i < this.freqBins.length; i++) {
        const hz = i * binHz;
        if (hz >= 85 && hz <= 950) {
          f1Sum += this.freqBins[i];
          f1Count++;
        } else if (hz > 950 && hz <= 3800) {
          f2Sum += this.freqBins[i];
          f2Count++;
        }
      }
      const f1 = f1Count ? f1Sum / f1Count / 255 : 0;
      const f2 = f2Count ? f2Sum / f2Count / 255 : 0;

      // Dynamic envelope combining crisp time-domain syllable peaks with vowel F1 resonance
      const syllableDrive = Math.min(1, rms * 5.8);
      const vowelDrive = Math.min(1, f1 * 2.8);
      const combined = syllableDrive * 0.65 + vowelDrive * 0.35;

      if (rms < 0.012 && f1 < 0.03) {
        targetA = 0;
        targetE = 0;
      } else {
        targetA = Math.min(1, Math.pow(combined, 0.78));
        targetS = Math.max(-0.4, Math.min(0.68, (f2 - f1 * 0.48) * 1.9 + 0.1));
        targetR = targetS < -0.08 ? Math.min(0.88, -targetS * 2.2) : 0;
        targetE = Math.min(1, combined * 1.15);
      }
    }

    const atk = targetA > this.current.aperture ? 0.58 : 0.42;
    this.current.aperture += (targetA - this.current.aperture) * atk;
    this.current.spread += (targetS - this.current.spread) * 0.38;
    this.current.round += (targetR - this.current.round) * 0.38;
    this.current.energy += (targetE - this.current.energy) * 0.28;
    this.current.smile += (targetSmile - this.current.smile) * 0.1;
    this.current.browBias += (targetBrowBias - this.current.browBias) * 0.08;

    return this.current;
  }
}

export interface MicSessionCallbacks {
  onVolume: (level: number) => void;
  onComplete: (audioBlob: Blob) => void;
  onError: (friendlyMessage: string) => void;
}

/**
 * Browser-independent microphone recorder with Web Audio VAD.
 * Can seamlessly inherit an already-open AEC stream during voice barge-in so no opening words are lost.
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

  async start(
    autoStopOnSilence: boolean,
    cb: MicSessionCallbacks,
    existingStream?: MediaStream | null
  ): Promise<boolean> {
    if (existingStream) {
      this.stream = existingStream;
    } else {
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
    }

    const mimeCandidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus",
      "audio/mp4",
    ];
    const mimeType =
      mimeCandidates.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) || "";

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
    this.speechDetectedAt = existingStream ? this.startedAt : 0;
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
        if (rms > 0.024) {
          if (!this.speechDetectedAt) this.speechDetectedAt = now;
          this.lastLoudAt = now;
        }

        // Fast 380ms end-of-speech turnaround once real voice utterance has lasted >= 350ms
        if (
          autoStopOnSilence &&
          this.speechDetectedAt > 0 &&
          now - this.speechDetectedAt > 350 &&
          now - this.lastLoudAt > 380 &&
          now - this.startedAt > 520
        ) {
          this.stopAndEmit();
          return;
        }

        this.rafId = requestAnimationFrame(pollMeter);
      };
      this.rafId = requestAnimationFrame(pollMeter);
    } catch {
      // Meter optional
    }

    this.recorder.start(160);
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

/**
 * Monitors an AEC-filtered mic stream while MUSAFIR is speaking so users can naturally barge in by speaking.
 * Passes the live stream straight to MicRecorderSession without cutting off opening words.
 */
export class BargeInMonitor {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private rafId = 0;
  private active = false;

  async start(onSpeechInterrupt: (handedStream: MediaStream) => void) {
    this.stop();
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      return;
    }

    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
      const src = this.ctx.createMediaStreamSource(this.stream);
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const buf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      this.active = true;
      let consecutiveLoud = 0;
      const startedAt = performance.now();

      const tick = () => {
        if (!this.active || !this.stream) return;
        analyser.getByteTimeDomainData(buf);
        let sumSq = 0;
        for (let i = 0; i < buf.length; i++) {
          const n = (buf[i] - 128) / 128;
          sumSq += n * n;
        }
        const rms = Math.sqrt(sumSq / buf.length);
        // Require sustained speech > 180ms after brief 350ms playback warmup to ignore initial click
        if (performance.now() - startedAt > 350 && rms > 0.048) {
          consecutiveLoud++;
          if (consecutiveLoud >= 10) {
            const handoff = this.stream;
            this.stream = null; // keep tracks alive for MicRecorderSession
            this.stop();
            onSpeechInterrupt(handoff);
            return;
          }
        } else {
          consecutiveLoud = 0;
        }
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    } catch {
      this.stop();
    }
  }

  stop() {
    this.active = false;
    cancelAnimationFrame(this.rafId);
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
  }
}
