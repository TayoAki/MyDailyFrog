/* global AudioWorkletProcessor, registerProcessor */
/** Passes on what the microphone hears, in batches of 2048 samples. Used by src/voice/microphone.web.ts. */
class Microphone extends AudioWorkletProcessor {
  batch = new Float32Array(2048);
  filled = 0;
  process([[samples]]) {
    if (!samples) return true;
    this.batch.set(samples, this.filled);
    this.filled += samples.length;
    if (this.filled === this.batch.length) {
      this.port.postMessage(this.batch, [this.batch.buffer]);
      this.batch = new Float32Array(2048);
      this.filled = 0;
    }
    return true;
  }
}
registerProcessor('microphone', Microphone);
