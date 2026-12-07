import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LEDGER_STORAGE_KEY, type FeedbackEvent } from '../../contracts';
import { fixture, running, tap } from '../../engine/__tests__/fixtures';
import { compute26KeyHeatmap, computeKeyHeatmapLevel, createDefaultLedger, detectOs, formatLocalDate,
  getRecentCheckIns, loadLedger, recordRound, resetProgress, saveLedger } from '../index';

beforeEach(() => {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const storage = frame.contentWindow!.localStorage;
  storage.clear();
  vi.stubGlobal('localStorage', storage);
  frame.remove();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it.each([false, true])('records wrong then corrected A and round-trips the ledger (blind %s)', blind => {
  const events: FeedbackEvent[] = [];
  const engine = running(fixture(['KeyA'], blind), { onFeedback: e => events.push(e) });
  tap(engine, 'KeyS', 4800);
  expect(engine.frame(4800).notes.map(n => n.id)).toEqual(['0']);
  expect(events[0]).toEqual({ type: 'wrongKey', atMs: 4800, code: 'KeyS', attributedTargetCode: 'KeyA' });
  tap(engine, 'KeyA', 4900);
  const input = engine.recordInput!;
  expect(input.keyDeltas).toEqual({ KeyA: { attempts: 2, hits: 1, reactionTimesMs: [4900 - fixture(['KeyA']).notes[0]!.spawnTimeMs] } });
  const { ledger, isFirstRound } = recordRound(createDefaultLedger(), input, '2028-03-01');
  expect(isFirstRound).toBe(true);
  expect(saveLedger(ledger)).toEqual({ ok: true });
  const loaded = loadLedger();
  expect(loaded.health).toEqual({ storage: 'ok', loadedFrom: 'stored', lastSaveOk: true });
  expect(loaded.ledger).toEqual(ledger);
  expect(loaded.ledger.keyStats).toEqual({ KeyA: { attempts: 2, hits: 1, ewmaReactionMs: 4900 - fixture(['KeyA']).notes[0]!.spawnTimeMs } });
  expect(loaded.ledger.keyStats.KeyS).toBeUndefined();
});

it('attributes five blind wrong presses once, then records the missed target', () => {
  const events: FeedbackEvent[] = [];
  const engine = running(fixture(['KeyK'], true), { onFeedback: e => events.push(e) });
  expect(engine.frame(4700).primaryTargetNoteId).toBeNull();
  for (let i = 0; i < 5; i++) tap(engine, 'KeyL', 4700 + i);
  engine.frame(5191);
  expect(events.filter(e => e.type === 'wrongKey' && e.attributedTargetCode === 'KeyK')).toHaveLength(1);
  expect(engine.recordInput!.wrongKeyPresses).toBe(5);
  saveLedger(recordRound(createDefaultLedger(), engine.recordInput!, '2028-03-01').ledger);
  expect(loadLedger().ledger.keyStats).toEqual({ KeyK: { attempts: 2, hits: 0, ewmaReactionMs: 0 } });
});

it('preserves first round and preferences, folds reaction samples in order, and retains sixty calendar days', () => {
  const engine = running(fixture(['KeyA']));
  tap(engine, 'KeyA', 4900);
  const input = engine.recordInput!;
  const empty = createDefaultLedger();
  empty.preferences = { ...empty.preferences, theme: 'dark', osMode: 'mac', muted: true,
    speedIncludeSpace: true, lastStage: 4 };
  const first = recordRound(empty, input, '2028-01-01');
  expect(first.ledger.firstRound).toEqual({ recordedAt: input.recordedAt, mode: 'stages', stageOrLevel: 1, kpm: 60, accuracy: 1 });
  const second = recordRound(first.ledger, { ...input, mode: 'speed', stageOrLevel: 8, stageSpeed: null, recordedAt: '2028-03-01',
    badge: 'mastered', keyDeltas: { KeyA: { attempts: 2, hits: 2, reactionTimesMs: [80, 110] } } }, '2028-03-01');
  expect(second.isFirstRound).toBe(false);
  expect(second.ledger.firstRound).toEqual(first.ledger.firstRound);
  expect(second.ledger.keyStats.KeyA).toEqual({ attempts: 3, hits: 3, ewmaReactionMs: ((4900 - fixture(['KeyA']).notes[0]!.spawnTimeMs) * .75 + 80 * .25) * .75 + 110 * .25 });
  expect(second.ledger.checkInDates).toEqual(['2028-03-01']);
  const third = recordRound(second.ledger, { ...input, mode: 'speed', stageSpeed: null, stageOrLevel: 10 }, '2028-03-01');
  expect(third.ledger).toMatchObject({ totalRounds: 3, masteredStages: [1], perfectStages: [1], masteredSpeedLevels: [8, 10],
    perfectSpeedLevels: [10], checkInDates: ['2028-03-01'] });
  expect(empty.totalRounds).toBe(0);
  expect(first.ledger.keyStats.KeyA!.hits).toBe(1);
  expect(resetProgress(third.ledger)).toEqual(empty);
});

it.each([
  ['2028-03-01', ['2028-02-28', '2028-02-29', '2028-03-01']],
  ['2027-03-01', ['2027-02-27', '2027-02-28', '2027-03-01']],
  ['2028-01-01', ['2027-12-30', '2027-12-31', '2028-01-01']],
  ['2026-03-09', ['2026-03-07', '2026-03-08', '2026-03-09']],
  ['2026-11-02', ['2026-10-31', '2026-11-01', '2026-11-02']],
] as const)('uses local calendar days ending %s', (today, expected) => {
  const cells = getRecentCheckIns([expected[1]], today);
  expect(cells).toHaveLength(14);
  expect(cells.slice(-3).map(c => c.date)).toEqual(expected);
  expect(cells.filter(c => c.done).map(c => c.date)).toEqual([expected[1]]);
  expect(cells.filter(c => c.isToday)).toEqual([cells.at(-1)]);
  expect(formatLocalDate(new Date(2028, 2, 1, 23, 59))).toBe('2028-03-01');
});

it('uses exact sample and score thresholds with bounded timing scores', () => {
  const stat = (hits: number, attempts: number, ewmaReactionMs: number) => ({ hits, attempts, ewmaReactionMs });
  expect(computeKeyHeatmapLevel(stat(2, 2, 0))).toBe('unseen');
  expect(computeKeyHeatmapLevel(stat(3, 5, 0))).toBe('learning');
  expect(computeKeyHeatmapLevel(stat(4, 5, 1400))).toBe('weak');
  expect(computeKeyHeatmapLevel(stat(84, 100, 350))).toBe('mastered');
  expect(computeKeyHeatmapLevel(stat(84, 100, 351))).toBe('learning');
  expect(computeKeyHeatmapLevel(stat(10, 10, 1500))).toBe('learning');
  expect(computeKeyHeatmapLevel(stat(10, 10, 450))).toBe('mastered');
  expect(computeKeyHeatmapLevel(stat(6, 10, 600))).toBe('weak');
  expect(computeKeyHeatmapLevel(stat(0, 3, 0))).toBe('weak');
  expect(computeKeyHeatmapLevel({ attempts: 10, hits: 9, ewmaReactionMs: null, legacyPerfects: 8, legacyEwmaAbsErrorMs: 42 })).toBe('learning');
  const map = compute26KeyHeatmap({ KeyA: stat(0, 8, 0), Space: stat(8, 8, 0) });
  expect(Object.keys(map)).toHaveLength(26);
  expect(map).toMatchObject({ KeyA: 'weak', KeyZ: 'unseen' });
  expect(map.Space).toBeUndefined();
});

it('reports empty, damaged, wrong-version and malformed records without writing', () => {
  expect(loadLedger().health).toEqual({ storage: 'ok', loadedFrom: 'empty', lastSaveOk: true });
  for (const raw of ['{', 'null', '{"schemaVersion":99}', '{"schemaVersion":1}', JSON.stringify({ ...createDefaultLedger(), keyStats: { KeyA: {} } })]) {
    localStorage.setItem(LEDGER_STORAGE_KEY, raw);
    expect(loadLedger()).toEqual({ ledger: createDefaultLedger(), health: { storage: 'ok', loadedFrom: 'recovered', lastSaveOk: true } });
    expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBe(raw);
  }
});

it('survives quota exhaustion and denied reads/writes', () => {
  for (const name of ['QuotaExceededError', 'SecurityError']) {
    vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem').mockImplementation(() => { throw new DOMException('', name); });
    expect(saveLedger(createDefaultLedger())).toEqual({ ok: false });
  }
  vi.spyOn(Object.getPrototypeOf(localStorage), 'getItem').mockImplementation(() => { throw new DOMException('', 'SecurityError'); });
  expect(loadLedger().health).toEqual({ storage: 'unavailable', loadedFrom: 'empty', lastSaveOk: false });
});

it('resolves the platform in signal priority order with a Windows default', () => {
  for (const [data, platform, userAgent, expected] of [
    ['macOS', 'Win32', '', 'mac'], ['Windows', 'MacIntel', '', 'win'],
    ['', 'MacIntel', '', 'mac'], ['', 'Linux', 'Mac', 'win'],
    ['', 'iPhone', '', 'mac'], ['', 'iPod', '', 'mac'], ['', '', 'iPad', 'mac'], ['', '', 'Mozilla Macintosh', 'mac'], ['', '', 'unknown', 'win'],
  ]) {
    vi.stubGlobal('navigator', { userAgentData: { platform: data }, platform, userAgent });
    expect(detectOs()).toBe(expected);
  }
});

it('preserves distinct V1.0 timing histories across read, preference save, miss and first real hit', () => {
  const defaults = createDefaultLedger();
  const { speedIncludePunctuation: _punctuation, ...preferences } = defaults.preferences;
  const history = {
    totalRounds: 8, checkInDates: ['2027-12-01', '2028-02-20', '2028-03-01'],
    firstRound: { recordedAt: '2027-12-01', mode: 'stages', stageOrLevel: 1, accuracy: .9, kpm: 45 },
    masteredStages: [1, 3], perfectStages: [3], masteredSpeedLevels: [2, 5], perfectSpeedLevels: [2],
  };
  const old = { ...defaults, ...history, preferences: { ...preferences, speedIncludeCommaPeriod: true },
    keyStats: {
      KeyF: { attempts: 10, hits: 9, perfects: 8, ewmaAbsErrorMs: 42 },
      KeyD: { attempts: 10, hits: 9, perfects: 2, ewmaAbsErrorMs: 145 },
      KeyJ: { attempts: 3, hits: 0, perfects: 0, ewmaAbsErrorMs: 0 },
    } };
  const raw = JSON.stringify(old);
  localStorage.setItem(LEDGER_STORAGE_KEY, raw);
  const expectedStats = {
    KeyF: { attempts: 10, hits: 9, ewmaReactionMs: null, legacyPerfects: 8, legacyEwmaAbsErrorMs: 42 },
    KeyD: { attempts: 10, hits: 9, ewmaReactionMs: null, legacyPerfects: 2, legacyEwmaAbsErrorMs: 145 },
    KeyJ: { attempts: 3, hits: 0, ewmaReactionMs: null, legacyPerfects: 0, legacyEwmaAbsErrorMs: 0 },
  };
  const expected = { ...defaults, ...history, preferences: { ...preferences, speedIncludePunctuation: true }, keyStats: expectedStats };
  const stored = { storage: 'ok', loadedFrom: 'stored', lastSaveOk: true };
  const read = loadLedger();
  expect(read).toEqual({ ledger: expected, health: stored });
  expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBe(raw);
  read.ledger.preferences.theme = 'dark';
  expect(saveLedger(read.ledger).ok).toBe(true);
  const reread = loadLedger();
  expect(reread).toEqual({ ledger: { ...expected, preferences: { ...expected.preferences, theme: 'dark' } }, health: stored });

  const chart = fixture(['KeyF', 'KeyJ']);
  const engine = running(chart);
  tap(engine, 'KeyF', chart.notes[0]!.spawnTimeMs + 400);
  engine.frame(chart.notes[1]!.hitTimeMs);
  const { ledger } = recordRound(reread.ledger, engine.recordInput!, '2028-03-01');
  expect(ledger.keyStats).toEqual({ ...expectedStats,
    KeyF: { ...expectedStats.KeyF, attempts: 11, hits: 10, ewmaReactionMs: 400 },
    KeyJ: { ...expectedStats.KeyJ, attempts: 4 } });
  expect(saveLedger(ledger).ok).toBe(true);
  expect(loadLedger()).toEqual({ ledger, health: stored });
});

it.each([
  { ewmaReactionMs: null }, { ewmaReactionMs: -5 }, { ewmaReactionMs: NaN },
  { ewmaReactionMs: null, legacyPerfects: 0 }, { ewmaReactionMs: 0, legacyEwmaAbsErrorMs: 42 },
  { ewmaReactionMs: null, legacyPerfects: 2, legacyEwmaAbsErrorMs: 42 },
  { ewmaReactionMs: null, legacyPerfects: 0, legacyEwmaAbsErrorMs: -1 },
  { ewmaReactionMs: 400, hits: 3 }, { perfects: 2, ewmaAbsErrorMs: 42 },
])('recovers an invalid key statistic without overwriting the stored payload %j', invalid => {
  const ledger = { ...createDefaultLedger(), keyStats: { KeyA: { attempts: 2, hits: 1, ...invalid } } };
  const raw = JSON.stringify(ledger);
  localStorage.setItem(LEDGER_STORAGE_KEY, raw);
  expect(loadLedger().health.loadedFrom).toBe('recovered');
  expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBe(raw);
});

it('requires a boolean punctuation preference and a known playable code', () => {
  const ledger = createDefaultLedger();
  for (const invalid of [
    { ...ledger, preferences: { ...ledger.preferences, speedIncludePunctuation: undefined } },
    { ...ledger, keyStats: { ShiftLeft: { attempts: 2, hits: 1, ewmaReactionMs: 100 } } },
  ]) {
    const raw = JSON.stringify(invalid);
    localStorage.setItem(LEDGER_STORAGE_KEY, raw);
    expect(loadLedger().health.loadedFrom).toBe('recovered');
    expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBe(raw);
  }
});
