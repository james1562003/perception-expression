/**
 * Mic capture pipeline: getUserMedia (AEC/NS/AGC) → AudioContext @16 kHz →
 * AudioWorklet → Int16 PCM chunks → base64 callback (~40 ms frames).
 */
import { CAPTURE_CHUNK_SAMPLES, INPUT_SAMPLE_RATE } from "@/lib/shared/config";

export interface AudioCapture {
  stop(): void;
}

export async function startCapture(
  onPcmChunk: (base64: string) => void,
): Promise<AudioCapture> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true, // critical: AI voice must not re-trigger VAD
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });

  // Explicit 16 kHz context — browser resamples the mic for us.
  // (Chrome/Firefox resample internally; Safari 15+ supports this too.)
  const ctx = new AudioContext({ sampleRate: INPUT_SAMPLE_RATE });
  if (ctx.state === "suspended") await ctx.resume();
  await ctx.audioWorklet.addModule("/worklets/pcm-capture-processor.js");

  const source = ctx.createMediaStreamSource(stream);
  // The node needs ≥1 output connected (via a muted gain) toward the
  // destination so every browser keeps pulling process() quanta.
  const worklet = new AudioWorkletNode(ctx, "pcm-capture-processor", {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    channelCount: 1,
    channelCountMode: "explicit",
    processorOptions: { chunkSamples: CAPTURE_CHUNK_SAMPLES },
  });

  worklet.port.onmessage = (ev: MessageEvent<ArrayBuffer>) => {
    onPcmChunk(int16ToBase64(ev.data));
  };

  source.connect(worklet);
  const sink = ctx.createGain();
  sink.gain.value = 0; // muted: keeps the render graph alive, inaudible
  worklet.connect(sink);
  sink.connect(ctx.destination);

  return {
    stop() {
      try {
        worklet.port.postMessage("stop");
        source.disconnect();
        worklet.disconnect();
        sink.disconnect();
      } catch {
        /* noop */
      }
      stream.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => {});
    },
  };
}

function int16ToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CH));
  }
  return btoa(binary);
}
