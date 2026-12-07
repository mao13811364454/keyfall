import { afterEach, expect, it, vi } from 'vitest';
import { SoundEngine } from '../soundEngine';

class Param {
  values: number[] = [];
  value = 0;
  setValueAtTime(v: number) { this.values.push(v); }
  exponentialRampToValueAtTime(v: number) { this.values.push(v); }
}
class Node {
  connected?: Node;
  connect(target: Node) { this.connected = target; return target; }
  disconnect() { this.connected = undefined; }
}
class Source extends Node {
  frequency = new Param();
  type = '';
  buffer?: unknown;
  startAt = -1;
  stopAt = -1;
  onended?: () => void;
  start(at: number) { this.startAt = at; }
  stop(at: number) { this.stopAt = at; }
}
class Context {
  static instances: Context[] = [];
  constructor() { Context.instances.push(this); }
  state = 'suspended';
  currentTime = 3;
  sampleRate = 48000;
  destination = new Node();
  sources: Source[] = [];
  async resume() { this.state = 'running'; }
  createOscillator() { const s = new Source(); this.sources.push(s); return s; }
  createBufferSource() { return this.createOscillator(); }
  createBuffer(_: number, length: number) { return { getChannelData: () => new Float32Array(length) }; }
  createBiquadFilter() { return Object.assign(new Node(), { frequency: new Param(), Q: new Param(), type: '' }); }
  createGain() { return Object.assign(new Node(), { gain: new Param() }); }
}

function playAll(s: SoundEngine) {
  s.playPerfect(43);
  s.playGood();
  s.playSoftMiss();
  s.playStart();
  s.playBlindCue();
  s.playFinish();
}
afterEach(() => { vi.unstubAllGlobals(); Context.instances = []; });

it('creates one context on unlock; every cue reaches output and every source stops and disconnects', async () => {
  vi.stubGlobal('AudioContext', Context);
  const s = new SoundEngine();
  expect(s.isAvailable()).toBe(true);
  playAll(s);
  expect(Context.instances).toHaveLength(0);
  await s.unlock();
  await s.unlock();
  expect(Context.instances).toHaveLength(1);
  const ctx = Context.instances[0]!;
  expect(ctx.state).toBe('running');
  for (const play of [() => s.playPerfect(0), () => s.playPerfect(100), () => s.playGood(),
    () => s.playSoftMiss(), () => s.playStart(), () => s.playBlindCue(), () => s.playFinish()]) {
    const before = ctx.sources.length;
    play();
    const voices = ctx.sources.slice(before);
    expect(voices.length).toBeGreaterThan(0);
    for (const voice of voices) {
      let output: Node | undefined = voice;
      while (output && output !== ctx.destination) output = output.connected;
      expect(output).toBe(ctx.destination);
      expect(voice.startAt).toBeGreaterThanOrEqual(3);
      expect(voice.stopAt).toBeGreaterThan(voice.startAt);
      expect(voice.stopAt - voice.startAt).toBeLessThan(1);
      voice.onended!();
      expect(voice.connected).toBeUndefined();
    }
  }
  const before = ctx.sources.length;
  s.setMuted(true);
  expect(s.isMuted()).toBe(true);
  playAll(s);
  expect(ctx.sources).toHaveLength(before);
  s.setMuted(false);
  s.playGood();
  expect(ctx.sources.length).toBeGreaterThan(before);
});

it.each([undefined, class { constructor() { throw Error('denied'); } }])('degrades silently when the context is inaccessible', async ctor => {
  vi.stubGlobal('AudioContext', ctor);
  vi.stubGlobal('webkitAudioContext', undefined);
  const s = new SoundEngine();
  await s.unlock();
  expect(s.isAvailable()).toBe(false);
  expect(() => playAll(s)).not.toThrow();
});

it('renders the capped pentatonic rise, 3ms mechanical click, and downward soft miss', async () => {
  vi.stubGlobal('AudioContext', undefined);
  vi.stubGlobal('webkitAudioContext', Context);
  const s = new SoundEngine();
  expect(s.isAvailable()).toBe(true);
  await s.unlock();
  const ctx = Context.instances[0]!;
  const pitches: number[] = [];
  for (const combo of [0, 8, 16, 24, 32, 40, 200]) {
    s.playPerfect(combo);
    const [tone, click] = ctx.sources.slice(-2);
    pitches.push(tone!.frequency.values[0]!);
    expect(tone!.stopAt - tone!.startAt).toBeCloseTo(.09);
    expect(click!.buffer).toBeDefined();
    expect(click!.connected).toMatchObject({ type: 'bandpass' });
    expect(click!.stopAt - click!.startAt).toBeCloseTo(.003);
  }
  expect(pitches).toEqual([523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1046.5]);
  s.playSoftMiss();
  const miss = ctx.sources.at(-1)!;
  expect(miss.frequency.values).toEqual([140, 95]);
  expect(miss.stopAt - miss.startAt).toBeCloseTo(.065);
  s.setMuted(true);
  expect(ctx.sources.every(v => v.connected === undefined)).toBe(true);
});
