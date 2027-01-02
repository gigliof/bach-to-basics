// Hands what is heard over to the app (src/engine/hearSound.ts): mono, at the
// rate and in blocks of the size it asks for. A file of its own: audio worklets can't be bundled with
// the rest.
class VideoSound extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    this.block = new Float32Array(processorOptions.size);
    this.filled = 0;
    // Each sample handed over is the mean of this many heard
    this.step = sampleRate / processorOptions.rate;
    this.sum = 0;
    this.left = this.step;
  }

  process([channels]) {
    const length = channels[0]?.length ?? 0;
    for (let i = 0; i < length; i++) {
      let x = 0;
      for (const channel of channels) x += channel[i] / channels.length;
      // It may count in part for this mean and in part for the next
      for (let part = 1; part > 1e-9;) {
        const now = Math.min(part, this.left);
        this.sum += x * now;
        part -= now;
        this.left -= now;
        if (this.left > 1e-9) continue;
        this.add(this.sum / this.step);
        this.sum = 0;
        this.left = this.step;
      }
    }
    return true;
  }

  add(x) {
    this.block[this.filled++] = x;
    if (this.filled < this.block.length) return;
    this.port.postMessage(this.block);
    this.filled = 0;
  }
}

registerProcessor("video-sound", VideoSound);
