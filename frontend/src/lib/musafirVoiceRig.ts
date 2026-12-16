export interface AudioWaveformSample {
  bars: number[]; // 24 normalized real audio bands in 0..1
  energy: number; // 0..1 aggregate RMS
}

const ZERO_BANDS = new Array<number>(24).fill(0);

/**
 * Real-time Web Audio AnalyserNode sampler for Audio Playback & Waveform display.
 * Drives live spectrum bars strictly from real decoded audio energy (never fake timers),
 * and resets to zero immediately on stop() / interrupt().
 */
export class AudioWaveformSampler {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private connectedElements = new WeakSet<HTMLMediaElement>();
  private active = false;

  attachAudioElement(el: HTMLAudioElement) {
    if (typeof window === "undefined") return;
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) {
        this.active = true;
        return;
      }
      if (!this.audioCtx) {
        this.audioCtx = new Ctx();
      }
      if (this.audioCtx.state === "suspended") {
        void this.audioCtx.resume();
      }
      if (!this.analyser) {
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 128;
        this.analyser.smoothingTimeConstant = 0.45;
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
      this.active = true;
    }
  }

  stop() {
    this.active = false;
  }

  sample(): AudioWaveformSample {
    if (!this.active || !this.analyser || !this.freqBins) {
      return { bars: ZERO_BANDS, energy: 0 };
    }
    this.analyser.getByteFrequencyData(this.freqBins);
    const bars: number[] = [];
    let sum = 0;
    const binStep = Math.max(1, Math.floor(this.freqBins.length / 24));
    for (let i = 0; i < 24; i++) {
      const idx = Math.min(this.freqBins.length - 1, i * binStep);
      const val = this.freqBins[idx] / 255;
      bars.push(val);
      sum += val;
    }
    return { bars, energy: Math.min(1, (sum / 24) * 1.45) };
  }
}

export interface MicSessionCallbacks {
  onVolume: (level: number, bands?: number[]) => void;
  onComplete: (audioBlob: Blob) => void;
  onError: (friendlyMessage: string) => void;
}

/**
 * Browser microphone recorder with real Web Audio AnalyserNode VAD & 24-band levels.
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
        cb.onError("Microphone capture isn't supported in this browser. Type your question below instead.");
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
            "Microphone access was declined. Enable permission in your browser settings or type below."
          );
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          cb.onError("No microphone detected on this device. You can type your question below.");
        } else {
          cb.onError("Could not access the microphone right now. Please type your message below.");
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
      cb.onError("Voice recording isn't supported in this browser. Type your question below.");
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
      const freqData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      const pollMeter = () => {
        if (!this.analyser || this.stopped) return;
        this.analyser.getByteTimeDomainData(timeData);
        this.analyser.getByteFrequencyData(freqData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const norm = (timeData[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        const level = Math.min(1, rms * 4.5);
        const bands: number[] = [];
        const step = Math.max(1, Math.floor(freqData.length / 24));
        for (let i = 0; i < 24; i++) {
          bands.push(freqData[Math.min(freqData.length - 1, i * step)] / 255);
        }
        cb.onVolume(level, bands);

        const now = performance.now();
        if (rms > 0.024) {
          if (!this.speechDetectedAt) this.speechDetectedAt = now;
          this.lastLoudAt = now;
        }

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
 * Monitors AEC-filtered microphone stream during playback so users can interrupt naturally.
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
        if (performance.now() - startedAt > 350 && rms > 0.048) {
          consecutiveLoud++;
          if (consecutiveLoud >= 10) {
            const handoff = this.stream;
            this.stream = null;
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
