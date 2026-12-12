export class MuseumAmbience {
  private output?: GainNode;
  private context?: AudioContext;
  private generation = 0;
  async start() {
    if (this.context) return this.context.state === "running";
    const request = ++this.generation;
    try {
      const context = (this.context = new AudioContext()),
        output = (this.output = context.createGain());
      output.gain.value = 0;
      output.connect(context.destination);
      const buffer = context.createBuffer(1, context.sampleRate * 8, context.sampleRate),
        data = buffer.getChannelData(0);
      let bass = 0,
        middle = 0,
        treble = 0;
      for (let index = 0; index < data.length; index++) {
        const white = Math.random() * 2 - 1;
        bass = 0.997 * bass + 0.027 * white;
        middle = 0.963 * middle + 0.092 * white;
        treble = 0.57 * treble + 0.28 * white;
        data[index] = (bass + middle + treble + white * 0.12) * 0.48;
      }
      const sea = context.createBufferSource();
      sea.buffer = buffer;
      sea.loop = true;
      const swell = context.createOscillator(),
        depth = context.createGain();
      swell.frequency.value = 0.104;
      depth.gain.value = 310;
      swell.connect(depth);
      for (const [frequency, volume] of [
        [780, 0.14],
        [94, 0.032],
        [143, 0.016],
      ]) {
        const filter = context.createBiquadFilter(),
          gain = context.createGain();
        gain.gain.value = volume;
        filter.type = frequency > 200 ? "lowpass" : "bandpass";
        filter.frequency.value = frequency;
        filter.Q.value = frequency > 200 ? 0.4 : 12;
        if (frequency > 200) depth.connect(filter.frequency);
        sea.connect(filter).connect(gain).connect(output);
      }
      sea.start();
      swell.start();
      await context.resume();
      if (request !== this.generation) return false;
      output.gain.linearRampToValueAtTime(1, context.currentTime + 0.6);
      return true;
    } catch {
      if (request === this.generation) this.stop();
      return false;
    }
  }
  stop() {
    this.generation++;
    const context = this.context,
      output = this.output;
    this.context = undefined;
    this.output = undefined;
    if (!context || !output) return;
    output.gain.cancelScheduledValues(context.currentTime);
    output.gain.setTargetAtTime(0, context.currentTime, 0.045);
    window.setTimeout(() => {
      output.disconnect();
      void context.close();
    }, 270);
  }
}
