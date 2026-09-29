/**
 * Playback engine for the model's 24 kHz PCM16 stream.
 * Gapless scheduling with a small jitter buffer; flush() on barge-in.
 * Emits playing-state changes (debounced) so the app can gate the mic uplink
 * while Ava speaks — the half-duplex echo gate (see ARCHITECTURE_OPTION_C.md §4.3).
 */
import { OUTPUT_SAMPLE_RATE, PLAYBACK_LEAD_S } from "@/lib/shared/config";

export interface AudioPlayer {
  /** base64 PCM16 @24 kHz chunk from serverContent.modelTurn.parts[].inlineData */
  enqueue(base64Pcm: string): void;
  /** Stop all scheduled audio immediately (user barged in / pressed interrupt). */
  flush(): void;
  close(): void;
}

/** Grace period between chunks/queue-drain before declaring playback over (speaker decay + chunk gaps). */
const END_DEBOUNCE_MS = 350;

export function createPlayer(
  onFirstAudio?: () => void,
  onStateChange?: (playing: boolean) => void,
): AudioPlayer {
  const ctx = new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });
  let nextStartTime = 0;
  let sawFirstAudio = false;
  let playing = false;
  let endTimer: ReturnType<typeof setTimeout> | null = null;
  const active = new Set<AudioBufferSourceNode>();

  function setPlaying(next: boolean) {
    if (playing === next) return;
    playing = next;
    onStateChange?.(next);
  }

  function armEndDetection() {
    if (endTimer) clearTimeout(endTimer);
    endTimer = setTimeout(() => {
      if (active.size === 0) setPlaying(false);
    }, END_DEBOUNCE_MS);
  }

  function base64ToInt16(b64: string): Int16Array {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Int16Array(bytes.buffer);
  }

  return {
    enqueue(base64Pcm) {
      try {
        // Autoplay policy: the context may still be suspended if created
        // outside (or at the edge of) the user-gesture window.
        if (ctx.state === "suspended") void ctx.resume();
        const pcm = base64ToInt16(base64Pcm);
        if (pcm.length === 0) return;

        if (!sawFirstAudio) {
          sawFirstAudio = true;
          onFirstAudio?.();
        }

        const f32 = new Float32Array(pcm.length);
        for (let i = 0; i < pcm.length; i++) f32[i] = pcm[i] / 0x8000;

        const buffer = ctx.createBuffer(1, f32.length, OUTPUT_SAMPLE_RATE);
        buffer.copyToChannel(f32, 0);

        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);

        const now = ctx.currentTime;
        const startAt = Math.max(now + PLAYBACK_LEAD_S, nextStartTime);
        src.start(startAt);
        nextStartTime = startAt + buffer.duration;

        active.add(src);
        src.onended = () => {
          active.delete(src);
          armEndDetection();
        };

        setPlaying(true);
        if (endTimer) clearTimeout(endTimer);
      } catch (err) {
        console.error("[player] chunk failed:", err);
      }
    },

    flush() {
      for (const src of active) {
        try {
          src.onended = null;
          src.stop();
        } catch {
          /* already stopped */
        }
      }
      active.clear();
      nextStartTime = 0;
      if (endTimer) clearTimeout(endTimer);
      setPlaying(false);
    },

    close() {
      this.flush();
      ctx.close().catch(() => {});
    },
  };
}
