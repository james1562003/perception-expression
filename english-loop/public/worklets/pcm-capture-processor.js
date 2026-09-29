/**
 * AudioWorklet processor — Float32 mic frames → Int16 PCM, batched to
 * CAPTURE_CHUNK_SAMPLES (640 samples ≈ 40 ms @16 kHz) before posting.
 * Loaded from /worklets/pcm-capture-processor.js (public/, no bundler needed).
 */
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    // sampleRate is global inside the worklet (context runs at 16 kHz).
    const chunk = options?.processorOptions?.chunkSamples || 640;
    this._buffer = new Int16Array(chunk);
    this._offset = 0;
    this._stopped = false;
    this.port.onmessage = (e) => {
      if (e.data === "stop") this._stopped = true;
    };
  }

  process(inputs) {
    if (this._stopped) return false;
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const ch = input[0]; // Float32Array, context runs at 16 kHz (set on AudioContext)

    for (let i = 0; i < ch.length; i++) {
      const s = Math.max(-1, Math.min(1, ch[i]));
      this._buffer[this._offset++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this._offset === this._buffer.length) {
        // Transfer a copy to the main thread.
        const out = this._buffer.slice(0);
        this.port.postMessage(out.buffer, [out.buffer]);
        this._offset = 0;
      }
    }
    return true;
  }
}

registerProcessor("pcm-capture-processor", PcmCaptureProcessor);
