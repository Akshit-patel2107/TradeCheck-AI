"use client";

import type { StorkLive } from "stork-live";
import { apiFetch } from "@/lib/api";
import type { DiagnosticEntry } from "@/lib/musafirDiagnostics";

export type LiveSessionState = "idle" | "connecting" | "connected" | "reconnecting" | "error";

export interface GeminiLiveCallbacks {
  onStateChange: (state: LiveSessionState, detail?: string | null) => void;
  onSpeakingChange: (speaking: boolean) => void;
  onUserSpeakingChange: (listeningAudio: boolean) => void;
  onTranscript: (role: "user" | "assistant", text: string) => void;
  onDiagnostic: (entry: DiagnosticEntry) => void;
}

function floatTo16kPcmBase64(input: Float32Array, inputSampleRate: number): { b64: string; rms: number } {
  let sumSq = 0;
  for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
  const rms = Math.sqrt(sumSq / Math.max(1, input.length));

  const targetRate = 16000;
  let samples: Float32Array;
  if (inputSampleRate === targetRate) {
    samples = input;
  } else {
    const ratio = inputSampleRate / targetRate;
    const outLen = Math.max(1, Math.floor(input.length / ratio));
    samples = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      samples[i] = input[Math.min(input.length - 1, Math.floor(i * ratio))];
    }
  }
  const pcm16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    pcm16[i] = s < 0 ? s * 32768 : s * 32767;
  }
  const bytes = new Uint8Array(pcm16.buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return { b64: btoa(bin), rms };
}

function base64Pcm24kToFloat32(b64: string): Float32Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const pcm16 = new Int16Array(bytes.buffer);
  const out = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i++) out[i] = pcm16[i] / 32768;
  return out;
}

export class GeminiLiveAudioBridge {
  private ws: WebSocket | null = null;
  private audioCtx: AudioContext | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micProc: ScriptProcessorNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextPlayTime = 0;
  private micMuted = false;
  private storkLive: StorkLive | null = null;
  private storkStreamBound = false;
  private callbacks: GeminiLiveCallbacks;
  private transactionId: string | null = null;
  private preferredLanguage = "auto";
  private speakingTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionEpoch = 0;
  private intentionalClose = false;
  private reconnectAttempts = 0;
  private outChunks = 0;
  private outBytes = 0;
  private lastRmsReport = 0;

  constructor(callbacks: GeminiLiveCallbacks) {
    this.callbacks = callbacks;
  }

  setMicMuted(muted: boolean) {
    this.micMuted = muted;
    if (this.micStream) {
      this.micStream.getAudioTracks().forEach((t) => {
        t.enabled = !muted;
      });
    }
    this.callbacks.onDiagnostic({
      key: "audioInput",
      label: "Microphone Audio Input",
      state: muted ? "warning" : "ok",
      detail: muted ? "Microphone muted by user" : "Streaming 16kHz PCM audio",
    });
  }

  isMicMuted(): boolean {
    return this.micMuted;
  }

  attachStork(live: StorkLive | null) {
    this.storkLive = live;
    if (live && this.audioCtx && this.streamDest && !this.storkStreamBound) {
      live.ctx = this.audioCtx;
      void live.speak(this.streamDest.stream);
      this.storkStreamBound = true;
      this.callbacks.onDiagnostic({
        key: "audioToAvatar",
        label: "Audio-to-Avatar Sync",
        state: "ok",
        detail: "Live PCM stream attached to Stork lip renderer",
      });
    }
  }

  /** Ensure audio outputs through Stork once (after any barge-in stop()). */
  private ensureStorkListeningToStream() {
    if (!this.storkLive || !this.audioCtx || !this.streamDest) return;
    if (!this.storkStreamBound) {
      this.storkLive.ctx = this.audioCtx;
      void this.storkLive.speak(this.streamDest.stream);
      this.storkStreamBound = true;
      this.callbacks.onDiagnostic({
        key: "audioToAvatar",
        label: "Audio-to-Avatar Sync",
        state: "ok",
        detail: "Audio stream bound exclusively to Stork Live (single playback)",
      });
    }
  }

  /** Manual or automatic barge-in: immediately halts avatar speech and clears queued PCM. */
  interruptOutputSpeech() {
    this.flushOutputPlayback();
    this.callbacks.onSpeakingChange(false);
    if (this.storkLive) {
      try {
        this.storkLive.stop();
        this.storkStreamBound = false;
      } catch {
        // ignore
      }
    }
  }

  async connect(opts: {
    transactionId?: string | null;
    preferredLanguage?: string;
    storkLive?: StorkLive | null;
  }): Promise<boolean> {
    this.disconnect();
    const myEpoch = ++this.sessionEpoch;
    this.intentionalClose = false;
    this.reconnectAttempts = 0;
    this.transactionId = opts.transactionId || null;
    this.preferredLanguage = opts.preferredLanguage || "auto";
    if (opts.storkLive !== undefined) this.storkLive = opts.storkLive;

    this.callbacks.onStateChange("connecting", "Initializing microphone & Gemini Live session...");
    this.callbacks.onDiagnostic({
      key: "geminiConnection",
      label: "Gemini Live Session",
      state: "checking",
      detail: "Requesting server-minted ephemeral session token...",
    });

    // 1. Unlock AudioContext immediately inside user click gesture
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      if (ctx.state !== "running") await ctx.resume();
      this.audioCtx = ctx;
      this.streamDest = ctx.createMediaStreamDestination();
      this.nextPlayTime = ctx.currentTime;
    } catch (err) {
      this.callbacks.onDiagnostic({
        key: "audioToAvatar",
        label: "Audio-to-Avatar Sync",
        state: "error",
        detail: err instanceof Error ? err.message : "Could not initialize Web AudioContext",
      });
      this.callbacks.onStateChange("error", "Browser audio output could not be initialized.");
      return false;
    }

    // 2. Request microphone permission
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      this.callbacks.onDiagnostic({
        key: "micPermission",
        label: "Microphone Permission",
        state: "error",
        detail: "navigator.mediaDevices.getUserMedia is not supported in this browser/context.",
      });
      this.callbacks.onStateChange("error", "Microphone access unavailable in this browser context.");
      return false;
    }

    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.callbacks.onDiagnostic({
        key: "micPermission",
        label: "Microphone Permission",
        state: "ok",
        detail: "Microphone access granted",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Microphone permission denied";
      this.callbacks.onDiagnostic({
        key: "micPermission",
        label: "Microphone Permission",
        state: "error",
        detail: msg,
      });
      this.callbacks.onStateChange("error", `Microphone permission needed: ${msg}. You can still type below.`);
      this.disconnect();
      return false;
    }

    return await this.openWebSocketSession(myEpoch);
  }

  private async openWebSocketSession(myEpoch: number): Promise<boolean> {
    if (myEpoch !== this.sessionEpoch) return false;
    try {
      const tokenRes = await apiFetch<any>("/musafir/gemini-live/token", {
        method: "POST",
        body: JSON.stringify({
          transaction_id: this.transactionId,
          preferred_language: this.preferredLanguage,
        }),
      });

      if (myEpoch !== this.sessionEpoch) return false;

      if (!tokenRes?.live_available || !tokenRes?.ephemeral_token) {
        const reason = tokenRes?.reason || "Gemini Live credentials unavailable on server.";
        this.callbacks.onDiagnostic({
          key: "geminiConnection",
          label: "Gemini Live Session",
          state: "error",
          detail: reason,
        });
        this.callbacks.onStateChange("error", `${reason} Voice text-chat fallback remains active.`);
        this.disconnect();
        return false;
      }

      const wsEndpoint = `${tokenRes.ws_url}?access_token=${encodeURIComponent(tokenRes.ephemeral_token)}`;
      const ws = new WebSocket(wsEndpoint);
      this.ws = ws;

      const pulseSummary = JSON.stringify(tokenRes.workspace_pulse || {}).slice(0, 5000);
      const voiceName = tokenRes.voice_name || "Orus";

      ws.onopen = () => {
        if (myEpoch !== this.sessionEpoch) {
          ws.close();
          return;
        }
        const setupFrame = {
          setup: {
            model: tokenRes.model || "models/gemini-2.5-flash-native-audio-latest",
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: {
              parts: [
                {
                  text:
                    "You are MUSAFIR, an articulate, composed, confident personal trade & executive AI assistant for TradeCheck AI.\n" +
                    "PERSONALITY & VOICE STYLE:\n" +
                    "- Sound like a trusted senior advisor having a natural, focused face-to-face conversation.\n" +
                    "- Speak concisely in crisp, direct sentences with natural conversational pacing (avoid robotic lists, customer-support clichés, or repetitive openings).\n" +
                    "- Be transparent about gaps: never invent facts, document numbers, or ICC/customs certifications.\n" +
                    "MULTILINGUAL CONVERSATION:\n" +
                    "- Seamlessly understand and reply in English, Hindi, Gujarati, Hinglish, or Gujarati-English mixed speech according to whatever language or code-switching the user uses (without forcing manual language selection).\n" +
                    "- Keep technical EXIM terms (LC, B/L, FOB, CIF, HS Code, DGFT, ICEGATE, IEC) clear and accurately pronounced.\n" +
                    "AUTHORIZED WORKSPACE CONTEXT & TOOLS:\n" +
                    "- Use the ask_trade_documents tool whenever the user asks about uploaded invoices, packing lists, Bills of Lading, Letters of Credit, discrepancies, feasibility, or deadlines.\n" +
                    "- Use resolve_hs_code, get_applied_tariff, get_rules_of_origin, get_non_tariff_measures, calculate_landed_cost, compare_export_markets, and get_market_opportunity whenever asked about global products, HS codes, customs duties, FTAs, regulations (FDA/CBAM/SABER/BIS), landed costs, or market comparisons.\n" +
                    "- Never assume an FTA automatically gives 0% duty without checking Rules of Origin & Certificate of Origin, and state clearly if coverage is partial or unavailable.\n" +
                    "- Explain complex compliance risks simply and suggest practical next steps.\n\n" +
                    "AUTHORIZED_WORKSPACE_SNAPSHOT:\n" +
                    pulseSummary,
                },
              ],
            },
            tools: [
              {
                functionDeclarations: [
                  {
                    name: "ask_trade_documents",
                    description:
                      "Search uploaded TradeCheck AI trade documents, extracted fields with page numbers, discrepancies, LC terms, and deadlines.",
                    parameters: {
                      type: "OBJECT",
                      properties: {
                        question: { type: "STRING", description: "Specific question about documents, LC terms, or discrepancies." },
                      },
                      required: ["question"],
                    },
                  },
                  {
                    name: "resolve_hs_code",
                    description:
                      "Resolve product description or keyword to candidate HS2022/HS2017 codes, ITC-HS 8-digit code, or return clarification questions when ambiguous.",
                    parameters: {
                      type: "OBJECT",
                      properties: {
                        product_description: { type: "STRING", description: "Product name, material, or HS code" },
                        hs_version: { type: "STRING", description: "HS2022 or HS2017" },
                      },
                      required: ["product_description"],
                    },
                  },
                  {
                    name: "get_applied_tariff",
                    description:
                      "Fetch MFN duty, preferential FTA/CEPA/DCTS rate, VAT/IGST/SWS/MPF taxes, and trade remedies for a destination country, origin, and HS code.",
                    parameters: {
                      type: "OBJECT",
                      properties: {
                        destination: { type: "STRING", description: "Destination country name or ISO3 (e.g. DEU, ARE, USA, GBR, IND, SAU)" },
                        origin: { type: "STRING", description: "Origin country name or ISO3 (default IND)" },
                        hs_code: { type: "STRING", description: "6 or 8 digit HS code (e.g. 730721, 100630, 300490, 520812, 854239, 848180)" },
                      },
                      required: ["destination", "hs_code"],
                    },
                  },
                  {
                    name: "get_rules_of_origin",
                    description:
                      "Retrieve applicable bilateral Trade Agreement (CEPA/ECTA/DCTS/AIFTA) and Rules of Origin (RVC%, CTC, Certificate of Origin form).",
                    parameters: {
                      type: "OBJECT",
                      properties: {
                        origin: { type: "STRING", description: "Origin country (default IND)" },
                        destination: { type: "STRING", description: "Destination country" },
                        hs_code: { type: "STRING", description: "HS code" },
                      },
                      required: ["origin", "destination", "hs_code"],
                    },
                  },
                  {
                    name: "get_non_tariff_measures",
                    description:
                      "Fetch mandatory destination regulations, FDA/CBAM/SABER/BIS CRS certifications, labelling rules, and import licenses.",
                    parameters: {
                      type: "OBJECT",
                      properties: {
                        destination: { type: "STRING", description: "Destination country" },
                        product_or_hs: { type: "STRING", description: "Product name or HS code" },
                        origin: { type: "STRING", description: "Origin country (default IND)" },
                      },
                      required: ["destination", "product_or_hs"],
                    },
                  },
                  {
                    name: "calculate_landed_cost",
                    description:
                      "Compute destination-aware cascading landed cost (CIF, Customs Duty, SWS/MPF/HMF, statutory VAT/IGST, and margin).",
                    parameters: {
                      type: "OBJECT",
                      properties: {
                        destination: { type: "STRING", description: "Destination country" },
                        origin: { type: "STRING", description: "Origin country" },
                        product_or_hs: { type: "STRING", description: "Product name or HS code" },
                        fob_value_usd: { type: "NUMBER", description: "FOB merchandise value in USD" },
                        use_preferential: { type: "BOOLEAN", description: "Whether valid CoO qualifies for preferential FTA duty" },
                      },
                      required: ["destination", "product_or_hs", "fob_value_usd"],
                    },
                  },
                  {
                    name: "compare_export_markets",
                    description:
                      "Compare top international export markets by demand, duty rate, VAT, and opportunity score for a product.",
                    parameters: {
                      type: "OBJECT",
                      properties: {
                        product_or_hs: { type: "STRING", description: "Product name or HS code" },
                        origin: { type: "STRING", description: "Origin country (default IND)" },
                      },
                      required: ["product_or_hs"],
                    },
                  },
                  {
                    name: "get_market_opportunity",
                    description:
                      "Full market intelligence summary (demand, live UN Comtrade/UK tariff where available, FTA, NTM, coverage status) for a product corridor.",
                    parameters: {
                      type: "OBJECT",
                      properties: {
                        product_or_hs: { type: "STRING", description: "Product name or HS code" },
                        origin: { type: "STRING", description: "Origin country (default IND)" },
                        destination: { type: "STRING", description: "Destination country" },
                      },
                      required: ["product_or_hs", "destination"],
                    },
                  },
                ],
              },
            ],
          },
        };
        ws.send(JSON.stringify(setupFrame));
      };

      ws.onmessage = async (event) => {
        if (myEpoch !== this.sessionEpoch) return;
        try {
          const textData = typeof event.data === "string" ? event.data : await (event.data as Blob).text();
          const msg = JSON.parse(textData);

          if (msg.setupComplete !== undefined) {
            this.reconnectAttempts = 0;
            this.ensureStorkListeningToStream();
            this.startMicPipeline();
            this.callbacks.onDiagnostic({
              key: "geminiConnection",
              label: "Gemini Live Session",
              state: "ok",
              detail: `Connected (${voiceName} voice · WebSocket active)`,
            });
            this.callbacks.onDiagnostic({
              key: "network",
              label: "Network Connectivity",
              state: "ok",
              detail: "Live bidirectional stream healthy",
            });
            this.callbacks.onStateChange("connected", null);
            return;
          }

          if (msg.toolCall?.functionCalls) {
            for (const fc of msg.toolCall.functionCalls) {
              let resultPayload: any = { answer: "Tool execution completed." };
              if (fc.name === "ask_trade_documents") {
                const q = String(fc.args?.question || "Summarize active trade documents and findings.");
                try {
                  resultPayload = await apiFetch("/musafir/ask-documents", {
                    method: "POST",
                    body: JSON.stringify({
                      question: q,
                      transaction_id: this.transactionId,
                      preferred_language: this.preferredLanguage,
                    }),
                  });
                } catch {
                  resultPayload = { answer: "Document index temporarily unreachable." };
                }
              } else {
                try {
                  resultPayload = await apiFetch("/musafir/trade-tool", {
                    method: "POST",
                    body: JSON.stringify({
                      tool_name: fc.name,
                      args: fc.args || {},
                    }),
                  });
                } catch {
                  resultPayload = { error: "Global trade intelligence tool temporarily unreachable." };
                }
              }
              if (this.ws?.readyState === WebSocket.OPEN && myEpoch === this.sessionEpoch) {
                this.ws.send(
                  JSON.stringify({
                    toolResponse: {
                      functionResponses: [
                        {
                          id: fc.id,
                          name: fc.name,
                          response: { result: resultPayload },
                        },
                      ],
                    },
                  })
                );
              }
            }
          }

          const sc = msg.serverContent;
          if (!sc) return;

          if (sc.interrupted) {
            this.interruptOutputSpeech();
            return;
          }

          if (sc.inputTranscription?.text) {
            this.callbacks.onTranscript("user", sc.inputTranscription.text);
          }

          if (sc.outputTranscription?.text) {
            this.callbacks.onTranscript("assistant", sc.outputTranscription.text);
          }

          if (sc.modelTurn?.parts) {
            for (const part of sc.modelTurn.parts) {
              if (part.text) {
                this.callbacks.onTranscript("assistant", part.text);
              }
              const inline = part.inlineData;
              if (inline?.data && String(inline.mimeType || "").includes("audio/pcm")) {
                this.enqueuePcm24k(inline.data);
              }
            }
          }
        } catch {
          // ignore unparseable frame
        }
      };

      ws.onerror = () => {
        if (myEpoch !== this.sessionEpoch) return;
        this.callbacks.onDiagnostic({
          key: "network",
          label: "Network Connectivity",
          state: "error",
          detail: "Gemini Live WebSocket error",
        });
      };

      ws.onclose = (ev) => {
        if (myEpoch !== this.sessionEpoch) return;
        this.stopMicPipeline();
        this.callbacks.onSpeakingChange(false);

        if (!this.intentionalClose && this.reconnectAttempts < 2 && ev.code !== 1000) {
          this.reconnectAttempts += 1;
          this.callbacks.onStateChange("reconnecting", `Reconnecting voice session (attempt ${this.reconnectAttempts})...`);
          this.callbacks.onDiagnostic({
            key: "geminiConnection",
            label: "Gemini Live Session",
            state: "warning",
            detail: `Reconnecting after WebSocket close (${ev.code})`,
          });
          setTimeout(() => {
            if (myEpoch === this.sessionEpoch && !this.intentionalClose) {
              void this.openWebSocketSession(myEpoch);
            }
          }, 1200 * this.reconnectAttempts);
          return;
        }

        if (!this.intentionalClose && ev.code !== 1000) {
          this.callbacks.onDiagnostic({
            key: "geminiConnection",
            label: "Gemini Live Session",
            state: "error",
            detail: `Session closed unexpectedly (code ${ev.code}${ev.reason ? `: ${ev.reason}` : ""})`,
          });
          this.callbacks.onStateChange("error", "Live voice session disconnected. Text mode remains active.");
        } else {
          this.callbacks.onDiagnostic({
            key: "geminiConnection",
            label: "Gemini Live Session",
            state: "idle",
            detail: "Session ended cleanly",
          });
          this.callbacks.onStateChange("idle", null);
        }
      };

      return true;
    } catch (err) {
      this.callbacks.onDiagnostic({
        key: "geminiConnection",
        label: "Gemini Live Session",
        state: "error",
        detail: err instanceof Error ? err.message : "Failed to initialize live session",
      });
      this.callbacks.onStateChange("error", err instanceof Error ? err.message : "Gemini Live connection error.");
      this.disconnect();
      return false;
    }
  }

  private startMicPipeline() {
    this.stopMicPipeline();
    if (!this.audioCtx || !this.micStream) return;
    this.micSource = this.audioCtx.createMediaStreamSource(this.micStream);
    this.micProc = this.audioCtx.createScriptProcessor(4096, 1, 1);
    const rate = this.audioCtx.sampleRate;

    this.callbacks.onDiagnostic({
      key: "audioInput",
      label: "Microphone Audio Input",
      state: this.micMuted ? "warning" : "ok",
      detail: this.micMuted ? "Muted by user" : `Streaming 16kHz PCM (from ${rate}Hz device)`,
    });

    this.micProc.onaudioprocess = (e) => {
      if (this.micMuted || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const input = e.inputBuffer.getChannelData(0);
      const { b64, rms } = floatTo16kPcmBase64(input, rate);
      const now = performance.now();
      if (now - this.lastRmsReport > 350) {
        this.lastRmsReport = now;
        this.callbacks.onUserSpeakingChange(rms > 0.015);
      }
      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            mediaChunks: [{ mimeType: "audio/pcm;rate=16000", data: b64 }],
          },
        })
      );
    };
    this.micSource.connect(this.micProc);
    this.micProc.connect(this.audioCtx.destination);
  }

  private stopMicPipeline() {
    try {
      if (this.micProc) {
        this.micProc.onaudioprocess = null;
        this.micProc.disconnect();
      }
      this.micSource?.disconnect();
    } catch {
      // ignore
    }
    this.micProc = null;
    this.micSource = null;
    this.callbacks.onUserSpeakingChange(false);
  }

  private releaseAllMedia() {
    this.stopMicPipeline();
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      this.micStream = null;
    }
  }

  private enqueuePcm24k(b64: string) {
    if (!this.audioCtx || !this.streamDest) return;
    this.ensureStorkListeningToStream();

    const f32 = base64Pcm24kToFloat32(b64);
    const buffer = this.audioCtx.createBuffer(1, f32.length, 24000);
    buffer.getChannelData(0).set(f32);

    this.outChunks += 1;
    this.outBytes += f32.length * 2;
    this.callbacks.onDiagnostic({
      key: "geminiAudioOutput",
      label: "Gemini Audio Output",
      state: "ok",
      detail: `Received ${this.outChunks} PCM chunks (${Math.round(this.outBytes / 1024)} KB at 24kHz)`,
    });

    const src = this.audioCtx.createBufferSource();
    src.buffer = buffer;
    if (this.storkLive && this.storkStreamBound) {
      // Route strictly into Stork's MediaStreamDestination -> Stork plays sound once lip-synced
      src.connect(this.streamDest);
    } else {
      // Fallback if WebGL avatar is unavailable: still speak once through Web Audio
      src.connect(this.audioCtx.destination);
    }

    const startAt = Math.max(this.audioCtx.currentTime, this.nextPlayTime);
    this.nextPlayTime = startAt + buffer.duration;
    this.activeSources.add(src);
    this.callbacks.onSpeakingChange(true);

    if (this.speakingTimer) clearTimeout(this.speakingTimer);
    const msLeft = Math.max(150, Math.ceil((this.nextPlayTime - this.audioCtx.currentTime) * 1000) + 150);
    this.speakingTimer = setTimeout(() => {
      if (this.activeSources.size === 0) this.callbacks.onSpeakingChange(false);
    }, msLeft);

    src.onended = () => {
      this.activeSources.delete(src);
      if (this.activeSources.size === 0) {
        this.callbacks.onSpeakingChange(false);
      }
    };
    src.start(startAt);
  }

  private flushOutputPlayback() {
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.audioCtx) {
      this.nextPlayTime = this.audioCtx.currentTime;
    }
  }

  disconnect() {
    this.intentionalClose = true;
    this.sessionEpoch += 1;
    if (this.speakingTimer) {
      clearTimeout(this.speakingTimer);
      this.speakingTimer = null;
    }
    this.flushOutputPlayback();
    this.releaseAllMedia();
    if (this.ws) {
      try {
        this.ws.close(1000, "User ended session");
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (this.storkLive) {
      try {
        this.storkLive.stop();
      } catch {
        // ignore
      }
    }
    this.storkStreamBound = false;
    if (this.audioCtx) {
      try {
        void this.audioCtx.close();
      } catch {
        // ignore
      }
      this.audioCtx = null;
    }
    this.streamDest = null;
    this.outChunks = 0;
    this.outBytes = 0;
    this.callbacks.onSpeakingChange(false);
    this.callbacks.onDiagnostic({
      key: "audioInput",
      label: "Microphone Audio Input",
      state: "idle",
      detail: "Session closed",
    });
    this.callbacks.onDiagnostic({
      key: "audioToAvatar",
      label: "Audio-to-Avatar Sync",
      state: "idle",
      detail: "Idle",
    });
  }
}
