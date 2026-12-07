// A mono floating-point graph. Render each interval before changing the graph at the next event.
class Param {
  value = 0;
  points: { time: number; value: number; ramp: boolean }[] = [];
  setValueAtTime(value: number, time: number) { this.points.push({ time, value, ramp: false }); }
  exponentialRampToValueAtTime(value: number, time: number) {
    if (!(value > 0)) throw new RangeError('invalid exponential ramp target');
    this.points.push({ time, value, ramp: true });
  }
  at(time: number) {
    let prev = { time: 0, value: this.value };
    for (const next of this.points) {
      if (next.time > time) {
        if (!next.ramp) break;
        return prev.value * (next.value / prev.value) ** ((time - prev.time) / (next.time - prev.time));
      }
      prev = next;
    }
    return prev.value;
  }
  get peak() { return Math.max(...this.points.map(p => p.value)); }
}

class Node {
  output?: Node;
  connect(output: Node) { this.output = output; return output; }
  disconnect() { this.output = undefined; }
}
class Gain extends Node { gain = new Param(); }
class Filter extends Node {
  frequency = new Param();
  Q = new Param();
  type = '';
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  sample(x: number, rate: number) {
    if (this.type !== 'bandpass') throw Error('unsupported filter');
    const w = 2 * Math.PI * this.frequency.value / rate;
    const alpha = Math.sin(w) / (2 * this.Q.value);
    const y = (alpha * (x - this.x2) + 2 * Math.cos(w) * this.y1 - (1 - alpha) * this.y2) / (1 + alpha);
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}
class Shaper extends Node {
  oversample = '4x'; // Require the engine to configure the tail explicitly.
  curve?: Float32Array;
  sample(x: number) {
    const curve = this.curve!;
    const at = (Math.max(-1, Math.min(1, x)) + 1) * .5 * (curve.length - 1);
    const i = Math.floor(at);
    return curve[i]! + (curve[Math.ceil(at)]! - curve[i]!) * (at - i);
  }
}
class Compressor extends Node {
  threshold = new Param();
  knee = new Param();
  ratio = new Param();
  attack = new Param();
  release = new Param();
}
class Buffer {
  private readonly samples: Float32Array;
  constructor(length: number) { this.samples = new Float32Array(length); }
  getChannelData() { return this.samples; }
}
class Source extends Node {
  buffer?: Buffer;
  frequency = new Param();
  type = '';
  startAt = Infinity;
  stopAt = Infinity;
  onended: (() => void) | null = null;
  phase = 0;
  start(at: number) { this.startAt = at; }
  stop(at: number) { this.stopAt = at; }
  sample(time: number, rate: number) {
    if (this.buffer) return this.buffer.getChannelData()[Math.round((time - this.startAt) * rate)] ?? 0;
    const sample = Math.sin(this.phase);
    this.phase += 2 * Math.PI * this.frequency.at(time) / rate;
    return sample;
  }
  get envelope() {
    const gain = this.output instanceof Filter ? this.output.output : this.output;
    if (!(gain instanceof Gain)) throw Error('missing voice gain');
    return gain;
  }
}

export class OfflineContext {
  static instances: OfflineContext[] = [];
  state = 'suspended';
  sampleRate = 48000;
  currentTime = 0;
  destination = new Node();
  sources: Source[] = [];
  gains: Gain[] = [];
  shapers: Shaper[] = [];
  compressors: Compressor[] = [];
  buffers: Buffer[] = [];
  createWaveShaper?: () => Shaper;
  createDynamicsCompressor?: () => Compressor;

  constructor(compressor = false, shaper = false) {
    OfflineContext.instances.push(this);
    if (shaper) this.createWaveShaper = () => {
      const node = new Shaper();
      this.shapers.push(node);
      return node;
    };
    if (compressor) this.createDynamicsCompressor = () => {
      const node = new Compressor();
      this.compressors.push(node);
      return node;
    };
  }
  async resume() { this.state = 'running'; }
  createOscillator() { const s = new Source(); this.sources.push(s); return s; }
  createBufferSource() { return this.createOscillator(); }
  createBuffer(_: number, length: number) {
    const buffer = new Buffer(length);
    this.buffers.push(buffer);
    return buffer;
  }
  createBiquadFilter() { return new Filter(); }
  createGain() { const node = new Gain(); this.gains.push(node); return node; }

  renderUntil(end: number) {
    const rate = this.sampleRate;
    const first = Math.round(this.currentTime * rate);
    const pcm = new Float32Array(Math.round(end * rate) - first);
    for (let i = 0; i < pcm.length; i++) {
      const time = (first + i) / rate;
      let sum = 0;
      for (const source of this.sources) {
        if (!source.output || time < source.startAt || time >= source.stopAt) continue;
        let x = source.sample(time, rate);
        if (source.output instanceof Filter) x = source.output.sample(x, rate);
        if (source.envelope.output !== this.gains[0]) throw Error('voice bypassed master');
        sum += x * source.envelope.gain.at(time);
      }
      const master = this.gains[0]!;
      sum *= master.gain.at(time);
      let tail = master.output;
      // Stress the shaper with makeup gain, including an unattenuated attack transient.
      if (tail instanceof Compressor) { sum *= 3; tail = tail.output; }
      if (tail instanceof Shaper) { sum = tail.sample(sum); tail = tail.output; }
      if (tail !== this.destination) throw Error('disconnected master');
      pcm[i] = sum;
    }
    this.currentTime = end;
    for (const s of this.sources) if (s.stopAt <= end) s.onended?.();
    return pcm;
  }
}
