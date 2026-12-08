import { afterEach, expect, it, vi } from 'vitest';
import { SoundEngine } from '../soundEngine';
import { OfflineContext } from './offlineContext';

function playAll(s: SoundEngine) {
  s.playHit(0);
  s.playSoftMiss();
  s.playStart();
  s.playBlindCue();
  s.playFinish();
}

function withContext(ctx: OfflineContext) {
  let state = 1234;
  return new SoundEngine({
    contextFactory: () => ctx as unknown as AudioContext,
    noiseSample: () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 2147483648 - 1;
    },
  });
}
afterEach(() => { vi.unstubAllGlobals(); OfflineContext.instances = []; });

it('unlocks once, schedules every cue on the master, and releases active and future voices on mute', async () => {
  vi.stubGlobal('AudioContext', undefined);
  vi.stubGlobal('webkitAudioContext', OfflineContext);
  const s = new SoundEngine();
  expect(s.isAvailable()).toBe(true);
  playAll(s);
  expect(OfflineContext.instances).toHaveLength(0);
  await Promise.all([s.unlock(), s.unlock()]);
  expect(OfflineContext.instances).toHaveLength(1);
  const ctx = OfflineContext.instances[0]!;
  expect(ctx.state).toBe('running');
  for (const play of [() => s.playHit(0), () => s.playSoftMiss(), () => s.playStart(),
    () => s.playBlindCue(), () => s.playFinish()]) {
    const before = ctx.sources.length;
    play();
    const voices = ctx.sources.slice(before);
    expect(voices.length).toBeGreaterThan(0);
    for (const voice of voices) {
      expect(voice.envelope.output).toBe(ctx.gains[0]);
      expect(voice.startAt).toBeGreaterThanOrEqual(ctx.currentTime);
      expect(voice.stopAt).toBeGreaterThan(voice.startAt);
      expect(voice.stopAt - voice.startAt).toBeLessThan(1);
    }
    expect(ctx.renderUntil(ctx.currentTime + .5).some(x => x !== 0)).toBe(true);
    expect(voices.every(v => !v.output)).toBe(true);
  }
  s.playHit(20);
  s.setMuted(true);
  expect(s.isMuted()).toBe(true);
  expect(ctx.sources.every(v => !v.output)).toBe(true);
  const before = [ctx.sources.length, ctx.gains.length, ctx.buffers.length];
  playAll(s);
  expect([ctx.sources.length, ctx.gains.length, ctx.buffers.length]).toEqual(before);
  expect(ctx.renderUntil(ctx.currentTime + .4).every(x => x === 0)).toBe(true);
  s.setMuted(false);
  s.playHit(1);
  expect(ctx.sources.length).toBeGreaterThan(before[0]!);
});

it('silences and releases every hit voice when a second stop throws', async () => {
  const ctx = new OfflineContext();
  const createSource = ctx.createOscillator.bind(ctx);
  vi.spyOn(ctx, 'createOscillator').mockImplementation(() => {
    const source = createSource();
    const stop = source.stop.bind(source);
    source.stop = (at) => {
      if (source.stopAt !== Infinity) throw new DOMException('Already scheduled to stop', 'InvalidStateError');
      stop(at);
    };
    return source;
  });
  const s = withContext(ctx);
  await s.unlock();
  s.playHit(1);
  expect(ctx.sources.filter(voice => voice.output)).toHaveLength(4);

  expect(() => s.setMuted(true)).not.toThrow();
  expect(ctx.sources.every(voice => !voice.output && voice.onended === null)).toBe(true);
  expect(ctx.gains.slice(1).every(gain => !gain.output)).toBe(true);
  expect(ctx.renderUntil(.1).every(sample => sample === 0)).toBe(true);
});

it.each([undefined, class { constructor() { throw Error('denied'); } }])('degrades silently when the context is inaccessible', async ctor => {
  vi.stubGlobal('AudioContext', ctor);
  vi.stubGlobal('webkitAudioContext', undefined);
  const s = new SoundEngine();
  await s.unlock();
  expect(s.isAvailable()).toBe(false);
  expect(() => playAll(s)).not.toThrow();
});

it.each([
  [1, []], [10, [1046.5, 1567.98, 523.25, 783.99]], [15, [1046.5, 1567.98]],
  [20, [523.25, 1046.5, 523.25, 659.25, 783.99, 1046.5]],
  [30, [659.25, 1318.5, 783.99, 783.99 * 1.5]], [40, [880, 1760, 880, 1320]],
  [100, [1046.5, 2093, 1318.51, 1975.53]],
] as const)('plays the crackle, interval harmony and milestone pitches at combo %i', async (combo, harmony) => {
  const ctx = new OfflineContext(false, true);
  const s = withContext(ctx);
  await s.unlock();
  s.playHit(combo);
  const noise = ctx.sources.filter(v => v.buffer);
  expect(noise.map(v => v.startAt)).toEqual(combo < 5 ? [0, .018, .038] : [0, .018, .038, .056]);
  const filters = [2600, 3800, 4600, 5400];
  const durations = [.03, .014, .012, .01];
  noise.forEach((v, i) => {
    expect(v.output).toMatchObject({ type: 'bandpass', frequency: { value: filters[i] }, Q: { value: i ? 2 : 1.2 } });
    expect(v.stopAt - v.startAt).toBeCloseTo(durations[i]!);
  });
  expect(ctx.buffers).toHaveLength(1);
  expect(ctx.buffers[0]!.getChannelData()).toHaveLength(.12 * ctx.sampleRate);
  const tones = ctx.sources.filter(v => !v.buffer);
  expect(tones.map(v => v.frequency.at(v.startAt))).toEqual([920, ...harmony]);
  expect(tones[0]!.frequency.at(.018)).toBe(240);
  s.playSoftMiss();
  const miss = ctx.sources.at(-1)!;
  expect(miss.frequency.at(0)).toBe(140);
  expect(miss.frequency.at(.065)).toBe(95);
});

for (const compressor of [false, true]) {
  for (const shaper of [false, true]) {
    it.each(['hits', 'misses'])('renders 500ms of bounded audible PCM (%s) with compressor=' + compressor + ', shaper=' + shaper, async scenario => {
      const ctx = new OfflineContext(compressor, shaper);
      const s = withContext(ctx);
      await s.unlock();
      const pcm = new Float32Array(ctx.sampleRate / 2);
      function renderUntil(end: number) {
        const start = Math.round(ctx.currentTime * ctx.sampleRate);
        pcm.set(ctx.renderUntil(end), start);
      }
      for (let i = 0; i < (scenario === 'hits' ? 5 : 16); i++) {
        if (scenario === 'hits') {
          if (i) renderUntil(i * .06);
          s.playHit(18 + i);
        } else s.playSoftMiss();
        expect(s.isAvailable()).toBe(true);
        if (!shaper) {
          const active = ctx.sources.filter(v => v.output);
          expect(active.length).toBeLessThanOrEqual(16);
          const total = active.reduce((sum, v) => sum + v.envelope.gain.peak, 0);
          expect(.85 * total).toBeLessThanOrEqual(.95);
          const nativePeaks = active.reduce((sum, v) => sum + Math.fround(v.envelope.gain.peak), 0);
          expect(.85 * nativePeaks).toBeLessThanOrEqual(.95);
          if (scenario === 'misses' && i === 15) {
            expect(active).toHaveLength(14);
            expect(active[0]).toBe(ctx.sources[2]);
            // 13 float32 misses and the 14th rounded inward to the remaining budget.
            expect(.85 * total).toBe(.85 * (13 * Math.fround(.08) + 0.07764707505702972));
          }
        }
      }
      renderUntil(.5);
      const peak = pcm.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
      expect(peak).toBeGreaterThan(.05);
      expect(peak).toBeLessThanOrEqual(1);
      expect(ctx.sources.every(v => !v.output)).toBe(true);
      expect(ctx.gains[0]!.gain.value).toBe(shaper && !compressor ? .75 : .85);
      expect(ctx.compressors).toHaveLength(compressor && shaper ? 1 : 0);
      expect(ctx.shapers).toHaveLength(shaper ? 1 : 0);
      if (compressor && shaper) {
        expect(ctx.compressors[0]).toMatchObject({ threshold: { value: -12 }, knee: { value: 12 },
          ratio: { value: 8 }, attack: { value: .003 }, release: { value: .12 } });
      }
      if (shaper) {
        const tail = ctx.shapers[0]!;
        expect(tail.output).toBe(ctx.destination);
        expect(tail.oversample).toBe('none');
        expect(tail.curve).toHaveLength(4096);
        expect(tail.curve!.every((v, i) => v === Math.fround(Math.tanh(2 * (2 * i / 4095 - 1))))).toBe(true);
      }
    });
  }
}

it('reclaims voices across cue types, including delayed tones, before admitting the next hit', async () => {
  const ctx = new OfflineContext(true, false);
  const s = withContext(ctx);
  await s.unlock();
  // At 16 voices the cap binds before the peak budget for these 0.06 cues.
  for (let i = 0; i < 8; i++) s.playStart();
  const active = () => ctx.sources.filter(v => v.output);
  expect(active()).toHaveLength(16);
  const delayed = active().filter(v => v.startAt > 0);
  s.playBlindCue();
  expect(ctx.sources[0]!.output).toBeUndefined();
  expect(ctx.sources[2]!.output).toBeUndefined();
  expect(delayed.every(v => v.output)).toBe(true);
  for (const play of [() => s.playFinish(), () => s.playHit(20), () => s.playSoftMiss()]) {
    const before = ctx.sources.length;
    play();
    expect(ctx.sources.length).toBeGreaterThan(before);
    const peaks = active().map(v => v.envelope.gain.peak);
    expect(peaks.length).toBeLessThanOrEqual(16);
    expect(peaks.every(peak => peak > .0001)).toBe(true);
    expect(.85 * peaks.reduce((sum, peak) => sum + peak, 0)).toBeLessThanOrEqual(.95);
  }
  expect(ctx.compressors).toHaveLength(0);
});

it('keeps the fallback budget across overlaps after AudioParam float32 conversion', async () => {
  const ctx = new OfflineContext(false, false);
  const s = withContext(ctx);
  await s.unlock();
  const cues = [() => s.playHit(1), () => s.playHit(10), () => s.playHit(20), () => s.playHit(30),
    () => s.playSoftMiss(), () => s.playStart(), () => s.playBlindCue(), () => s.playFinish()];
  for (let i = 0; i < 80; i++) {
    cues[i % cues.length]!();
    const peak = ctx.sources.filter(v => v.output).reduce((sum, v) => sum + Math.fround(v.envelope.gain.peak), 0);
    expect(.85 * peak).toBeLessThanOrEqual(.95);
    ctx.renderUntil(ctx.currentTime + .003);
  }
});
