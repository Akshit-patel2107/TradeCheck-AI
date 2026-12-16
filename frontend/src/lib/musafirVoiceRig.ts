export type AvatarState =
  | "idle"
  | "listening"
  | "processing"
  | "speaking"
  | "interrupted"
  | "error";

export interface VisemeFrame {
  aperture: number; // 0..1 jaw open
  spread: number; // -0.5..0.8 horizontal lip shape (- rounded, + wide/smile)
  round: number; // 0..1 O/U lip rounding
  energy: number; // 0..1 vocal energy for head cadence
  smile: number; // 0..1 gentle greeting smile
}

interface VisemeHint {
  aperture: number;
  spread: number;
  round: number;
}

const ZERO_VISEME: VisemeFrame = {
  aperture: 0,
  spread: 0.08,
  round: 0,
  energy: 0,
  smile: 0.12,
};

function charToViseme(ch: string): VisemeHint {
  const c = ch.toLowerCase();
  if (" \t\n.,;!?।".includes(c)) {
    return { aperture: 0.02, spread: 0.05, round: 0 };
  }
  if ("mbpमबपभમબપભ".includes(c)) {
    return { aperture: 0.04, spread: -0.1, round: 0.05 };
  }
  if ("fvवफવફ".includes(c)) {
    return { aperture: 0.22, spread: 0.15, round: 0 };
  }
  if ("ouoōūओऔउऊઓઔઉઊ".includes(c)) {
    return { aperture: 0.58, spread: -0.35, round: 0.82 };
  }
  if ("aaāअआાઆ".includes(c)) {
    return { aperture: 0.88, spread: 0.22, round: 0.05 };
  }
  if ("eiइईएऐઇઈએઐિીેૈ".includes(c)) {
    return { aperture: 0.46, spread: 0.62, round: 0 };
  }
  // Consonants/syllables average clear articulation
  return { aperture: 0.42, spread: 0.18, round: 0.12 };
}

/**
 * Dual-mode real-time lip-sync driver:
 * 1) Real WebAudio AnalyserNode FFT extraction for streamed MP3/WAV neural TTS.
 * 2) SpeechSynthesis onboundary phoneme-cursor synchronizer for fallback speech.
 */
export class LipSyncDriver {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private connectedElements = new WeakSet<HTMLMediaElement>();

  private activeMode: "none" | "webaudio" | "boundary" = "none";
  private boundaryText = "";
  private charCursor = 0;
  private lastBoundaryAt = 0;
  private wordProgressUntil = 0;

  private current: VisemeFrame = { ...ZERO_VISEME };

  attachAudioElement(el: HTMLAudioElement) {
    if (typeof window === "undefined") return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
        this.analyser.smoothingTimeConstant = 0.55;
        this.freqBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      }
      if (!this.connectedElements.has(el)) {
        const src = this.audioCtx.createMediaElementSource(el);
        src.connect(this.analyser);
        this.analyser.connect(this.audioCtx.destination);
        this.connectedElements.add(el);
      }
      this.activeMode = "webaudio";
    } catch {
      // Fallback to cadence envelope if cross-origin/AudioContext fails
      this.activeMode = "none";
    }
  }

  startBoundarySync(text: string) {
    this.boundaryText = text || "";
    this.charCursor = 0;
    this.lastBoundaryAt = performance.now();
    this.wordProgressUntil = performance.now() + 380;
    this.activeMode = "boundary";
  }

  onSpeechBoundary(charIndex: number, wordLen = 5) {
    this.charCursor = Math.max(0, Math.min(charIndex, Math.max(0, this.boundaryText.length - 1)));
    this.lastBoundaryAt = performance.now();
    // Typical spoken word cadence lasts 220-460ms depending on length
    this.wordProgressUntil = this.lastBoundaryAt + Math.min(540, Math.max(200, wordLen * 62));
  }

  stop() {
    this.activeMode = "none";
    this.boundaryText = "";
    this.charCursor = 0;
  }

  sample(state: AvatarState): VisemeFrame {
    let targetA = 0;
    let targetS = 0.08;
    let targetR = 0;
    let targetE = 0;
    const targetSmile = state === "idle" ? 0.22 : state === "listening" ? 0.14 : state === "processing" ? 0.04 : 0.08;

    if (state === "speaking") {
      if (this.activeMode === "webaudio" && this.analyser && this.freqBins && this.audioCtx) {
        this.analyser.getByteFrequencyData(this.freqBins);
        const nyquist = this.audioCtx.sampleRate / 2;
        const binHz = nyquist / this.freqBins.length;
        let f1Sum = 0;
        let f1Count = 0;
        let f2Sum = 0;
        let f2Count = 0;
        for (let i = 0; i < this.freqBins.length; i++) {
          const hz = i * binHz;
          if (hz >= 220 && hz <= 950) {
            f1Sum += this.freqBins[i];
            f1Count++;
          } else if (hz > 950 && hz <= 3400) {
            f2Sum += this.freqBins[i];
            f2Count++;
          }
        }
        const f1 = f1Count ? f1Sum / f1Count / 255 : 0;
        const f2 = f2Count ? f2Sum / f2Count / 255 : 0;
        const rawEnergy = Math.min(1, f1 * 1.9 + f2 * 0.8);
        targetA = rawEnergy < 0.05 ? 0 : Math.min(1, Math.pow(f1 * 2.15, 0.88));
        targetS = rawEnergy < 0.05 ? 0.05 : Math.max(-0.35, Math.min(0.65, (f2 - f1 * 0.45) * 1.4));
        targetR = targetS < -0.1 ? Math.min(0.85, -targetS * 2.1) : 0;
        targetE = rawEnergy;
      } else if (this.activeMode === "boundary" && this.boundaryText.length > 0) {
        const now = performance.now();
        const elapsedWord = now - this.lastBoundaryAt;
        // Advance phoneme index across the active word syllable duration (~85ms/char)
        const offset = Math.floor(elapsedWord / 85);
        const idx = Math.min(this.boundaryText.length - 1, this.charCursor + offset);
        const ch = this.boundaryText[idx] || " ";
        const hint = charToViseme(ch);
        const withinSpeechWindow = now <= this.wordProgressUntil + 220;
        // Subtle syllable pulse modulation synchronized to real onboundary timeline
        const syllablePulse = withinSpeechWindow ? 0.72 + 0.28 * Math.sin(elapsedWord * 0.032) : 0;
        targetA = withinSpeechWindow ? Math.min(1, hint.aperture * syllablePulse) : 0.02;
        targetS = withinSpeechWindow ? hint.spread : 0.06;
        targetR = withinSpeechWindow ? hint.round : 0;
        targetE = withinSpeechWindow ? Math.min(1, targetA * 0.9) : 0;
      }
    }

    // Crisp attack, smooth release so silence closes mouth fast without flicker
    const atk = targetA > this.current.aperture ? 0.48 : 0.28;
    this.current.aperture += (targetA - this.current.aperture) * atk;
    this.current.spread += (targetS - this.current.spread) * 0.34;
    this.current.round += (targetR - this.current.round) * 0.34;
    this.current.energy += (targetE - this.current.energy) * 0.22;
    this.current.smile += (targetSmile - this.current.smile) * 0.08;

    return this.current;
  }
}
