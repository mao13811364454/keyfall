type ContextHost = Window & { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };

function contextConstructor() {
  if (typeof window === 'undefined') return undefined;
  const host: ContextHost = window;
  return host.AudioContext ?? host.webkitAudioContext;
}

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5] as const;

export class SoundEngine {
  private context?: AudioContext;
  private failed = false;
  private muted = false;
  private resuming?: Promise<void>;
  private noise?: AudioBuffer;
  private readonly voices = new Set<() => void>();

  isAvailable() { return !this.failed && typeof contextConstructor() === 'function'; }
  isMuted() { return this.muted; }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) for (const disconnect of this.voices) disconnect();
  }

  /* Call synchronously from the host's first keydown or pointerdown handler. */
  async unlock(): Promise<void> {
    const Context = contextConstructor();
    if (!Context || this.failed) return;
    try {
      this.context ??= new Context();
      if (this.context.state === 'suspended' && !this.resuming) {
        this.resuming = this.context.resume().finally(() => { this.resuming = undefined; });
      }
      await this.resuming;
    } catch {
      this.failed = true;
    }
  }

  private play(synthesize: (ctx: AudioContext) => void) {
    if (!this.context || this.muted || this.failed) return;
    try {
      synthesize(this.context);
    } catch {
      this.failed = true;
      for (const disconnect of this.voices) disconnect();
    }
  }

  private schedule(source: AudioScheduledSourceNode, chain: AudioNode[], ctx: AudioContext, at: number, duration: number) {
    const nodes = [source, ...chain];
    for (const [i, node] of nodes.entries()) node.connect(nodes[i + 1] ?? ctx.destination);
    const disconnect = () => {
      for (const node of nodes) node.disconnect();
      this.voices.delete(disconnect);
      source.onended = null;
    };
    this.voices.add(disconnect);
    source.onended = disconnect;
    source.start(at);
    source.stop(at + duration);
  }

  private tone(ctx: AudioContext, frequency: number, duration: number, volume: number, offset = 0, endHz = frequency) {
    const at = ctx.currentTime + offset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, at);
    if (endHz !== frequency) osc.frequency.exponentialRampToValueAtTime(endHz, at + duration);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    this.schedule(osc, [gain], ctx, at, duration);
  }

  private click(ctx: AudioContext, volume: number) {
    const duration = 0.003;
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 2400;
    band.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    this.schedule(source, [band, gain], ctx, ctx.currentTime, duration);
  }

  playPerfect(combo: number) {
    this.play(ctx => {
      const step = Math.min(PENTATONIC.length - 1, Math.max(0, Math.floor(combo / 8)));
      this.tone(ctx, PENTATONIC[step]!, 0.09, 0.15);
      this.click(ctx, 0.13);
    });
  }

  playGood() {
    this.play(ctx => {
      this.tone(ctx, 440, 0.075, 0.1);
      this.click(ctx, 0.07);
    });
  }

  playSoftMiss() { this.play(ctx => this.tone(ctx, 140, 0.065, 0.08, 0, 95)); }

  private chord(frequencies: readonly number[]) {
    this.play(ctx => frequencies.forEach((f, i) => this.tone(ctx, f, 0.15, 0.06, i * 0.035)));
  }

  playStart() { this.chord([392, 523.25]); }
  playBlindCue() { this.chord([659.25, 523.25]); }
  playFinish() { this.chord([523.25, 659.25, 783.99]); }
}

export const soundEngine = new SoundEngine();
