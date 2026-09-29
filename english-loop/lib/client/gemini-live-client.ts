/**
 * GeminiLiveClient — raw WebSocket client for the Gemini Live API
 * (BidiGenerateContentConstrained + ephemeral token, client-to-server).
 *
 * Protocol verified against:
 *  - https://ai.google.dev/gemini-api/docs/live-api/get-started-websocket (2026-09-15)
 *  - https://github.com/google-gemini/gemini-live-api-examples (ephemeral tokens example)
 *
 * Implements the RealtimeVoiceProvider seam from ARCHITECTURE_OPTION_C.md §8 —
 * swap in OpenAIRealtimeAdapter / QwenAudioAdapter later without touching UI.
 */
import {
  INPUT_MIME,
  PREFIX_PADDING_MS,
  SILENCE_DURATION_MS,
  WS_PATH_CONSTRAINED,
} from "@/lib/shared/config";
import type {
  CefrLevel,
  FunctionCall,
  LiveCallbacks,
  LiveServerMessage,
} from "@/lib/shared/types";
import { SHOW_SUGGESTIONS_DECLARATION, buildSystemInstruction } from "@/lib/shared/prompts";

/** Set NEXT_PUBLIC_LIVE_DEBUG=1 to log every WS message (setup, server events, closes). */
const DEBUG = process.env.NEXT_PUBLIC_LIVE_DEBUG === "1";
function debugLog(...args: unknown[]): void {
  if (DEBUG) console.debug("[live]", ...args);
}

interface GeminiLiveOptions {
  model: string;
  voiceName: string;
  level: CefrLevel;
  topic?: string;
  callbacks: LiveCallbacks;
}

export class GeminiLiveClient {
  private ws: WebSocket | null = null;
  private ready = false;
  private pendingAudio: string[] = []; // buffered until setupComplete
  private opts: GeminiLiveOptions;
  private silenceMs: number;

  constructor(opts: GeminiLiveOptions) {
    this.opts = opts;
    this.silenceMs = SILENCE_DURATION_MS[opts.level];
  }

  /** Mint token server-side, then connect. Resolves on setupComplete. */
  async connect(): Promise<void> {
    const tokenRes = await fetch("/api/session-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uses: 1 }),
    });
    if (!tokenRes.ok) {
      const detail = await tokenRes.text().catch(() => "");
      throw new Error(`token mint failed: ${tokenRes.status} ${detail.slice(0, 200)}`);
    }
    const { token } = (await tokenRes.json()) as { token?: string };
    if (!token) throw new Error("token mint returned no token (check server logs / API key)");
    await this.connectWithToken(token);
  }

  connectWithToken(token: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = `${WS_PATH_CONSTRAINED}?access_token=${encodeURIComponent(token)}`;
      const ws = new WebSocket(url);
      this.ws = ws;
      let settled = false;
      const fail = (err: Error) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(err);
        }
      };

      const timeout = setTimeout(() => {
        if (!this.ready) {
          debugLog("setup timeout — closing");
          ws.close();
          fail(
            new Error(
              "setup timeout (10s): server accepted the socket but never confirmed the session. " +
                "Common causes: model not accessible with this API key, or a rejected setup field " +
                "(enable NEXT_PUBLIC_LIVE_DEBUG=1 to see raw messages).",
            ),
          );
        }
      }, 10_000);

      ws.onopen = () => {
        debugLog("ws open — sending setup");
        const setup = this.buildSetup();
        debugLog("setup →", setup);
        ws.send(JSON.stringify(setup));
      };

      ws.onmessage = async (ev) => {
        let msg: LiveServerMessage;
        try {
          const raw =
            ev.data instanceof Blob
              ? await ev.data.text()
              : ev.data instanceof ArrayBuffer
                ? new TextDecoder().decode(ev.data)
                : (ev.data as string);
          debugLog("← server", raw);
          msg = JSON.parse(raw) as LiveServerMessage;
        } catch {
          return;
        }
        this.dispatch(msg);
        if (msg.setupComplete && !this.ready) {
          this.ready = true;
          settled = true;
          clearTimeout(timeout);
          this.flushPendingAudio();
          this.opts.callbacks.onReady?.();
          resolve();
        }
        if (msg.error && !this.ready) {
          fail(
            new Error(
              `live api setup error${msg.error.code ? ` [${msg.error.code}${msg.error.status ? ` ${msg.error.status}` : ""}]` : ""}: ${msg.error.message ?? "unknown"}`,
            ),
          );
        }
      };

      ws.onerror = () => {
        debugLog("ws error");
        this.opts.callbacks.onError?.({ message: "websocket error (network/CORS/token)" });
        if (!this.ready) fail(new Error("websocket error before setup completed"));
      };

      ws.onclose = (ev) => {
        debugLog(`ws closed code=${ev.code} reason="${ev.reason}" wasClean=${ev.wasClean}`);
        this.ready = false;
        this.opts.callbacks.onClose?.({ code: ev.code, reason: ev.reason });
        // Surface the real close reason instead of waiting for the timeout.
        if (!settled) {
          fail(
            new Error(
              `live session closed before ready (code ${ev.code}${ev.reason ? `: ${ev.reason}` : ""})` +
                (ev.code === 1008 ? " — usually an auth/token or policy rejection" : ""),
            ),
          );
        }
      };
    });
  }

  private buildSetup() {
    const { model, voiceName, level, topic } = this.opts;
    // Shape matches the official ephemeral-tokens example for gemini-3.8-live
    // (gemini-live-api-examples/frontend/geminilive.js, Sep 2026):
    // generation-config fields are NESTED under `generationConfig`;
    // transcription flags sit top-level under `setup`.
    return {
      setup: {
        model: `models/${model}`,
        generationConfig: {
          responseModalities: ["AUDIO"],
          temperature: 1.0,
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
          // thinkingConfig intentionally omitted for lowest latency on 3.8 Live
          // (interleaved reasoning is built in; do NOT send thinkingLevel).
        },
        systemInstruction: {
          parts: [{ text: buildSystemInstruction(level, topic) }],
        },
        tools: [{ functionDeclarations: [SHOW_SUGGESTIONS_DECLARATION] }],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        realtimeInputConfig: {
          automaticActivityDetection: {
            disabled: false,
            silenceDurationMs: this.silenceMs,
            prefixPaddingMs: PREFIX_PADDING_MS,
            endOfSpeechSensitivity: "END_SENSITIVITY_UNSPECIFIED",
            startOfSpeechSensitivity: "START_SENSITIVITY_UNSPECIFIED",
          },
          activityHandling: "ACTIVITY_HANDLING_UNSPECIFIED",
          // Audio-only app: don't let turns wait for video coverage (3.8 Live
          // defaults to TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO).
          turnCoverage: "TURN_INCLUDES_ONLY_ACTIVITY",
        },
      },
    };
  }

  private dispatch(msg: LiveServerMessage) {
    const cb = this.opts.callbacks;
    const sc = msg.serverContent;

    if (sc?.modelTurn?.parts) {
      for (const part of sc.modelTurn.parts) {
        if (part.inlineData?.data) cb.onAudio?.(part.inlineData.data);
        else if (part.text) cb.onTranscript?.("out", part.text, false);
      }
    }
    // A single server message can bundle multiple fields — parse ALL of them.
    if (sc?.inputTranscription?.text) {
      cb.onTranscript?.("in", sc.inputTranscription.text, sc.inputTranscription.finished ?? false);
    }
    if (sc?.outputTranscription?.text) {
      cb.onTranscript?.("out", sc.outputTranscription.text, sc.outputTranscription.finished ?? false);
    }
    if (sc?.interrupted) cb.onInterrupted?.();
    if (sc?.turnComplete) cb.onTurnComplete?.();
    if (msg.toolCall?.functionCalls?.length) cb.onToolCall?.(msg.toolCall.functionCalls);
    if (msg.goAway) cb.onGoAway?.();
    if (msg.error) cb.onError?.({ message: msg.error.message ?? "unknown", code: msg.error.code });
  }

  private send(obj: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  private flushPendingAudio() {
    for (const b64 of this.pendingAudio) this.sendAudio(b64);
    this.pendingAudio = [];
  }

  /** base64 PCM16 @16 kHz chunk from the capture worklet. */
  sendAudio(base64Pcm16k: string) {
    const ok = this.send({
      realtimeInput: { audio: { data: base64Pcm16k, mimeType: INPUT_MIME } },
    });
    if (!ok && this.pendingAudio.length < 50) this.pendingAudio.push(base64Pcm16k); // ~2s buffer
  }

  /** Inject a text turn (chip tap) or context (renewal). */
  sendTextTurn(text: string, turnComplete = true) {
    return this.send({
      clientContent: {
        turns: [{ role: "user", parts: [{ text }] }],
        turnComplete,
      },
    });
  }

  /** Ack a function call so session state stays clean (client-rendered tool). */
  sendToolResponse(call: FunctionCall, response: Record<string, unknown>) {
    return this.send({
      toolResponse: {
        functionResponses: [{ id: call.id, name: call.name, response }],
      },
    });
  }


  close() {
    this.ready = false;
    this.ws?.close();
    this.ws = null;
  }
}
