import { expect, it } from 'vitest';
import {
  getRowDropDistanceU, getRowTopYU, PLAYABLE_KEY_MAP, SPEED_CORE_CODES,
  STAGE_KEY_POOLS, SPEED_LEVEL_PARAMS, STAGE_SPEED_PARAMS,
  type RoundConfig, type SpeedLevel, type StageId,
} from '../../contracts';
import { generateChart, scheduleChart } from '../chartGenerator';

const stage: RoundConfig = {
  mode: 'stages', stage: 1, stageSpeed: 'medium', speedLevel: 1,
  speedIncludePunctuation: false, speedIncludeSpace: false,
};

it('replays a seed and audits all pairs on 1,160 charts', () => {
  expect(generateChart(stage, 132)).toEqual(generateChart(stage, 132));
  const configs: RoundConfig[] = [];
  for (let id = 1; id <= 6; id++) {
    for (const stageSpeed of ['slow', 'medium', 'fast'] as const) {
      configs.push({ ...stage, stage: id as StageId, stageSpeed });
    }
  }
  for (let lv = 1; lv <= 10; lv++) {
    for (const punctuation of [false, true]) {
      for (const space of [false, true]) {
        configs.push({ ...stage, mode: 'speed', speedLevel: lv as SpeedLevel,
          speedIncludePunctuation: punctuation, speedIncludeSpace: space });
      }
    }
  }
  let checked = 0;
  for (const config of configs) {
    const speedMode = config.mode === 'speed';
    const params = speedMode ? SPEED_LEVEL_PARAMS[config.speedLevel]
      : config.stage === 6 && config.stageSpeed === 'fast'
        ? { beatMs: 950, fallSpeedU: 3.2 } : STAGE_SPEED_PARAMS[config.stageSpeed];
    const pool = speedMode ? [...SPEED_CORE_CODES, ...(config.speedIncludePunctuation ? ['Comma', 'Period', 'Semicolon', 'Slash'] : []),
      ...(config.speedIncludeSpace ? ['Space'] : [])] : STAGE_KEY_POOLS[config.stage].codes;
    const seen = new Set<string>();
    for (let seed = 0; seed < 20; seed++) {
      const { notes, roundEndMs, leadInMs } = generateChart(config, seed);
      expect(generateChart(config, seed)).toEqual({ notes, roundEndMs, leadInMs });
      expect(roundEndMs).toBe(speedMode ? leadInMs + 60_000 : null);
      expect(notes[0]!.hitTimeMs).toBe(leadInMs);
      if (speedMode) expect(notes.length).toBeLessThanOrEqual(143);
      else expect(notes).toHaveLength(60);
      for (const [i, b] of notes.entries()) {
        const key = PLAYABLE_KEY_MAP.get(b.code)!;
        seen.add(b.code);
        const kpool = !speedMode && config.stage === 1 && i < 15 ? STAGE_KEY_POOLS[1].anchorCodes : pool;
        if (!kpool.includes(b.code) || !key || key.isDecor || b.row !== key.row || b.fingerId !== key.fingerId ||
            b.isBlind !== (speedMode ? config.speedLevel === 10 : i >= 45) || b.spawnTimeMs < 300 ||
            (speedMode && b.hitTimeMs > leadInMs + 60_000) ||
            Math.abs(b.travelDurationMs - getRowDropDistanceU(b.row) * 1000 / params.fallSpeedU) > 1e-8 ||
            Math.abs(b.hitTimeMs - b.spawnTimeMs - b.travelDurationMs) > 1e-8 ||
            (i && (notes[i-1]!.code === b.code || b.hitTimeMs - notes[i-1]!.hitTimeMs < params.beatMs - 1e-8))) {
          throw Error('Invalid note ' + JSON.stringify({ config, seed, i, b }));
        }
        for (let j = 0; j < i; j++) {
          const a = notes[j]!;
          const prev = PLAYABLE_KEY_MAP.get(a.code)!;
          const dt = b.hitTimeMs - a.hitTimeMs;
          const overlaps = prev.xU < key.xU + key.wU - 0.05 && key.xU < prev.xU + prev.wU - 0.05;
          const gap = getRowTopYU(a.row) - getRowTopYU(b.row) + dt / 1000 * params.fallSpeedU;
          if ((overlaps && a.hitTimeMs > b.spawnTimeMs && gap < 1.6) ||
              (a.fingerId === b.fingerId && dt < (a.row === b.row ? 450 : 550))) {
            throw Error('Pair conflict ' + JSON.stringify({ config, seed, a, b }));
          }
        }
      }
      if (!speedMode && config.stage === 1) {
        for (const code of ['KeyG', 'KeyH']) expect(notes.slice(15, 45).filter(n => n.code === code).length).toBeGreaterThanOrEqual(3);
      }
      checked++;
    }
    expect([...seen].sort()).toEqual([...pool].sort());
  }
  expect(checked).toBe(1160);
});

const anchors = [...'ASASASASASASASA'];
it.each([
  ['double debt', 'AD'.repeat(12), ''],
  ['missing G', 'HD'.repeat(3) + 'AD'.repeat(9) + 'A', 'G'],
  ['missing H', 'GD'.repeat(3) + 'AD'.repeat(9) + 'A', 'H'],
  ['R3 A', 'HA'.repeat(3) + 'FA'.repeat(9) + 'F', 'G'],
  ['R3 B', 'GL'.repeat(3) + 'JL'.repeat(9) + 'J', 'H'],
])('%s retains a feasible quota, including same-finger fallback', (_, middle, missing) => {
  const prefix = [...anchors.slice(0, 14), 'D', ...middle].map(c => 'Key' + c);
  const notes = generateChart(stage, 0, prefix).notes;
  const codes = notes.map(n => n.code);
  expect(codes.slice(0, prefix.length)).toEqual(prefix);
  expect(codes).toHaveLength(60);
  expect(codes.every((code, i) => code !== codes[i - 1])).toBe(true);
  for (const letter of 'GH') expect(codes.slice(15, 45).filter(c => c === 'Key' + letter).length).toBeGreaterThanOrEqual(3);
  if (missing) {
    for (const i of [40, 42, 44]) expect(codes[i]).toBe('Key' + missing);
    expect(notes[40]!.hitTimeMs - notes[39]!.hitTimeMs).toBe(1100);
  }
});

it('rejects T to F at Lv8 even when the column gap is sufficient', () => {
  const config: RoundConfig = { ...stage, mode: 'speed', speedLevel: 8 };
  expect(6.92 - 8.04 + 0.490 * 5.8).toBeGreaterThan(1.6);
  expect(() => generateChart(config, 1, ['KeyT', 'KeyF'])).toThrow();
  expect(generateChart(config, 1, ['KeyT', 'KeyJ']).notes[1]!.hitTimeMs -
    generateChart(config, 1).leadInMs).toBe(490);
});

it('delays a blocked column analytically and shifts subsequent beats', () => {
  const pool = ['Digit7', 'KeyN'];
  const notes = scheduleChart({ ...stage, stage: 4, stageSpeed: 'fast' }, pool, () => 0).notes;
  expect(notes).toHaveLength(60);
  const delayed = (1.6 + 9.16 - 5.80) / 4 * 1000;
  expect(notes[1]!.hitTimeMs - notes[0]!.hitTimeMs).toBeCloseTo(delayed, 8);
  expect(notes[2]!.hitTimeMs - notes[1]!.hitTimeMs).toBeCloseTo(880, 8);
});

it('allocates the 70/30 split only to eligible groups', () => {
  const pool = ['KeyF', 'KeyS', 'KeyJ', 'KeyK'];
  const cfg = { ...stage, stage: 4 as const };
  for (const [roll, expected] of [[.69999, 'KeyJ'], [.7, 'KeyS']] as const) {
    const draws = [roll, 0];
    const chart = scheduleChart(cfg, pool, () => draws.shift() ?? 0, ['KeyF']);
    expect(chart.notes[1]!.code).toBe(expected);
  }
});

it('preserves the literal column gap on delayed beats even after accumulated fractional timestamps', () => {
  const chart = scheduleChart({ ...stage, mode: 'speed', speedLevel: 4 }, ['Digit7', 'KeyN'], () => 0);
  for (let i = 1; i < chart.notes.length; i++) {
    const a = chart.notes[i - 1]!;
    const b = chart.notes[i]!;
    expect(getRowTopYU(a.row) - getRowTopYU(b.row) + (b.hitTimeMs - a.hitTimeMs) / 1000 * 3.6).toBeGreaterThanOrEqual(1.6);
  }
});

it('includes the Lv2 beat exactly on the deadline', () => {
  const chart = scheduleChart({ ...stage, mode: 'speed', speedLevel: 2 }, ['KeyA', 'KeyL'], () => 0);
  expect(chart.notes).toHaveLength(51);
  expect(chart.notes.at(-1)!.hitTimeMs).toBe(chart.leadInMs + 60_000);
});

it('stops when delaying a Space beyond the Lv9 deadline', () => {
  const chart = scheduleChart({ ...stage, mode: 'speed', speedLevel: 9 }, ['KeyT', 'Space'], () => 0, ['Space']);
  expect(chart.notes).toHaveLength(102);
  const end = chart.leadInMs + 60_000;
  const last = chart.notes.at(-1)!;
  expect(last.code).toBe('KeyT');
  expect(last.hitTimeMs + 420).toBeLessThanOrEqual(end);
  expect(last.hitTimeMs + (1.6 + 10.28 - 6.92) / 6.5 * 1000).toBeGreaterThan(end);
  for (const [i, b] of chart.notes.entries()) {
    expect(b.hitTimeMs).toBeLessThanOrEqual(end);
    for (const a of chart.notes.slice(0, i)) {
      if (a.hitTimeMs > b.spawnTimeMs) {
        expect(getRowTopYU(a.row) - getRowTopYU(b.row) + (b.hitTimeMs - a.hitTimeMs) / 1000 * 6.5)
          .toBeGreaterThanOrEqual(1.6);
      }
    }
  }
});
