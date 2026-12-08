import { COMBO_MILESTONE_STEP, COMBO_TIER_GOOD, COMBO_TIER_PERFECT } from '../contracts';

type ContextHost = Window & { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
type SoundContext = AudioContext | OfflineAudioContext;

function contextConstructor() {
  if (typeof window === 'undefined') return undefined;
  const host: ContextHost = window;
  return host.AudioContext ?? host.webkitAudioContext;
}

export interface SoundEngineOptions {
  contextFactory?: () => SoundContext;
  noiseSample?: (index: number) => number;
}

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5] as const;
const FLASH_PITCHES = [783.99, 880, 1046.5, 1174.66, 1318.51] as const;
const MASTER_GAIN = 0.85;
const PEAK_BUDGET = 0.95 / MASTER_GAIN;
const MAX_ACTIVE_VOICES = 16;
const ENVELOPE_FLOOR = 0.0001;

// AudioParam accepts float32. Choose the nearest representable peak at or
// below the reservation, and charge exactly the value sent to the node.
function boundedAudioPeak(peak: number) {
  const rounded = Math.fround(peak);
  if (rounded <= peak) return rounded;
  return Math.fround(rounded * (1 - 2 ** -24));
}

interface VoiceSpec {
  frequency: number;
  duration: number;
  peak: number;
  offset: number;
  endHz?: number;
  bandpassQ?: number;
}
interface ActiveVoice {
  endTime: number;
  peakGain: number;
  stop(now: number): void;
}
function tone(frequency: number, duration: number, peak: number, offset = 0, endHz = frequency): VoiceSpec {
  return { frequency, duration, peak, offset, endHz };
}
function pulse(frequency: number, bandpassQ: number, duration: number, peak: number, offset = 0): VoiceSpec {
  return { frequency, bandpassQ, duration, peak, offset };
}
function chord(frequencies: readonly number[], spacing: number, duration: number, peak: number) {
  return frequencies.map((frequency, i) => tone(frequency, duration, peak, i * spacing));
}

export class SoundEngine {
  private context?: SoundContext;
  private master?: GainNode;
  private budgeted = false;
  private failed = false;
  private muted = false;
  private resuming?: Promise<void>;
  private noise?: AudioBuffer;
  private readonly voices = new Set<ActiveVoice>();

  constructor(private readonly options: SoundEngineOptions = {}) {}

  isAvailable() { return !this.failed && !!(this.options.contextFactory || contextConstructor()); }
  isMuted() { return this.muted; }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.stopVoices();
  }

  private stopVoices() {
    const now = this.context?.currentTime;
    if (now === undefined) {
      this.voices.clear();
      return;
    }
    for (const voice of this.voices) voice.stop(now);
  }

  async unlock(): Promise<void> {
    if (!this.isAvailable()) return;
    try {
      if (!this.context) {
        const Context = contextConstructor();
        if (this.options.contextFactory) this.context = this.options.contextFactory();
        else if (Context) this.context = new Context();
        else return;
      }
      if (!this.muted) this.master ??= this.createBus(this.context);
      // Offline contexts are driven by startRendering(), not user-gesture resume().
      if (!('startRendering' in this.context) && this.context.state === 'suspended' && !this.resuming) {
        this.resuming = this.context.resume().finally(() => { this.resuming = undefined; });
      }
      await this.resuming;
    } catch {
      this.failed = true;
      this.stopVoices();
    }
  }

  private createBus(ctx: SoundContext) {
    const master = ctx.createGain();
    this.budgeted = typeof ctx.createWaveShaper !== 'function';
    master.gain.value = MASTER_GAIN;
    if (this.budgeted) {
      master.connect(ctx.destination);
      return master;
    }
    const shaper = ctx.createWaveShaper();
    shaper.oversample = 'none';
    shaper.curve = Float32Array.from({ length: 4096 }, (_, i) => Math.tanh(2 * (2 * i / 4095 - 1)));
    if (typeof ctx.createDynamicsCompressor === 'function') {
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 12;
      compressor.ratio.value = 8;
      compressor.attack.value = .003;
      compressor.release.value = .12;
      master.connect(compressor);
      compressor.connect(shaper);
    } else {
      master.gain.value = .75;
      master.connect(shaper);
    }
    shaper.connect(ctx.destination);
    return master;
  }

  private reserve(specs: readonly VoiceSpec[], now: number) {
    for (const voice of this.voices) if (voice.endTime <= now) voice.stop(now);
    // Set iteration is FIFO and sort is stable for equal end times.
    const oldest = [...this.voices].sort((a, b) => a.endTime - b.endTime);
    let activePeak = oldest.reduce((sum, voice) => sum + voice.peakGain, 0);
    for (const voice of oldest) {
      if (this.voices.size + specs.length <= MAX_ACTIVE_VOICES && PEAK_BUDGET - activePeak > 1e-6) break;
      voice.stop(now);
      activePeak -= voice.peakGain;
    }
    const eventPeak = specs.reduce((sum, spec) => sum + spec.peak, 0);
    return Math.max(0, Math.min(1, (PEAK_BUDGET - activePeak) / eventPeak));
  }

  private play(specs: readonly VoiceSpec[]) {
    const ctx = this.context;
    if (!ctx || this.muted || this.failed) return;
    try {
      const master = this.master ??= this.createBus(ctx);
      const now = ctx.currentTime;
      const scale = this.budgeted ? this.reserve(specs, now) : 1;
      for (const spec of specs) {
        const peak = this.budgeted ? boundedAudioPeak(spec.peak * scale) : spec.peak;
        if (peak > ENVELOPE_FLOOR) this.schedule(ctx, master, spec, now + spec.offset, peak);
      }
    } catch {
      this.failed = true;
      this.stopVoices();
    }
  }

  private noiseBuffer(ctx: SoundContext) {
    if (!this.noise) {
      const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .12), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      const sample = this.options.noiseSample ?? (() => Math.random() * 2 - 1);
      for (let i = 0; i < data.length; i++) data[i] = Math.max(-1, Math.min(1, sample(i)));
      this.noise = buffer;
    }
    return this.noise;
  }

  private schedule(ctx: SoundContext, master: GainNode, spec: VoiceSpec, at: number, peakGain: number) {
    const endTime = at + spec.duration;
    const gain = ctx.createGain();
    let source: AudioScheduledSourceNode;
    let band: BiquadFilterNode | undefined;
    if (spec.bandpassQ !== undefined) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer(ctx);
      band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = spec.frequency;
      band.Q.value = spec.bandpassQ;
      noise.connect(band);
      band.connect(gain);
      gain.gain.setValueAtTime(peakGain, at);
      source = noise;
    } else {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(spec.frequency, at);
      if (spec.endHz !== spec.frequency) osc.frequency.exponentialRampToValueAtTime(spec.endHz!, endTime);
      osc.connect(gain);
      gain.gain.setValueAtTime(ENVELOPE_FLOOR, at);
      gain.gain.exponentialRampToValueAtTime(peakGain, at + .002);
      source = osc;
    }
    gain.gain.exponentialRampToValueAtTime(ENVELOPE_FLOOR, endTime);
    gain.connect(master);
    const disconnect = () => {
      this.voices.delete(voice);
      source.onended = null;
      for (const node of [source, band, gain]) {
        try {
          node?.disconnect();
        } catch {
          // Keep disconnecting the remaining nodes to silence the voice.
        }
      }
    };
    const voice: ActiveVoice = { endTime, peakGain, stop(now) {
      disconnect();
      // An ended source is already stopped; future sources may be cancelled at their start.
      if (now < endTime) {
        try {
          source.stop(Math.max(at, now));
        } catch {
          // Older sources can reject a second stop; the voice is already disconnected.
        }
      }
    } };
    source.onended = disconnect;
    source.start(at);
    this.voices.add(voice);
    source.stop(endTime);
  }

  playHit(combo: number) {
    combo = Math.max(1, combo);
    const specs = [pulse(2600, 1.2, .030, .26), tone(920, .018, .10, 0, 240),
      pulse(3800, 2, .014, .12, .018), pulse(4600, 2, .012, .09, .038)];
    if (combo >= 5) specs.push(pulse(5400, 2, .010, .06, .056));
    if (combo >= COMBO_TIER_PERFECT) {
      const f = PENTATONIC[Math.min(5, Math.floor((combo - COMBO_TIER_PERFECT) / 5))]!;
      specs.push(tone(f, .110, .08), tone(Math.min(2093, 2 * f), .110, .035));
    } else if (combo >= COMBO_TIER_GOOD) {
      specs.push(tone(1046.5, .085, .065), tone(1567.98, .085, .03));
    }
    if (combo === COMBO_TIER_GOOD) specs.push(...chord([523.25, 783.99], .045, .180, .10));
    else if (combo === COMBO_TIER_PERFECT) specs.push(...chord([523.25, 659.25, 783.99, 1046.5], .038, .200, .10));
    else if (combo >= 30 && combo % COMBO_MILESTONE_STEP === 0) {
      const f = FLASH_PITCHES[Math.min(4, combo / COMBO_MILESTONE_STEP - 3)]!;
      specs.push(...chord([f, Math.min(1975.53, f * 1.5)], .032, .160, .09));
    }
    this.play(specs);
  }

  playSoftMiss() { this.play([tone(140, .065, .08, 0, 95)]); }
  playStart() { this.play(chord([392, 523.25], .035, .15, .06)); }
  playBlindCue() { this.play(chord([659.25, 523.25], .035, .15, .06)); }
  playFinish() { this.play(chord([523.25, 659.25, 783.99], .035, .15, .06)); }
}

export const soundEngine = new SoundEngine();
