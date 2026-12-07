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
  tap(engine, 'KeyA', 5040);
  const input = engine.recordInput!;
  expect(input.keyDeltas).toEqual({ KeyA: { attempts: 2, hits: 1, perfects: 1, absErrorsMs: [40] } });
  const { ledger, isFirstRound } = recordRound(createDefaultLedger(), input, '2028-03-01');
  expect(isFirstRound).toBe(true);
  expect(saveLedger(ledger)).toEqual({ ok: true });
  const loaded = loadLedger();
  expect(loaded.health).toEqual({ storage: 'ok', loadedFrom: 'stored', lastSaveOk: true });
  expect(loaded.ledger).toEqual(ledger);
  expect(loaded.ledger.keyStats).toEqual({ KeyA: { attempts: 2, hits: 1, perfects: 1, ewmaAbsErrorMs: 40 } });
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
  expect(loadLedger().ledger.keyStats).toEqual({ KeyK: { attempts: 2, hits: 0, perfects: 0, ewmaAbsErrorMs: 0 } });
});

it('preserves first round and preferences, folds hit errors in order, and retains sixty calendar days', () => {
  const engine = running(fixture(['KeyA']));
  tap(engine, 'KeyA', 5040);
  const input = engine.recordInput!;
  const empty = createDefaultLedger();
  empty.preferences = { ...empty.preferences, theme: 'dark', osMode: 'mac', muted: true,
    speedIncludeSpace: true, lastStage: 4 };
  const first = recordRound(empty, input, '2028-01-01');
  expect(first.ledger.firstRound).toEqual({ recordedAt: input.recordedAt, mode: 'stages', stageOrLevel: 1, kpm: 60, accuracy: 1 });
  const second = recordRound(first.ledger, { ...input, mode: 'speed', stageOrLevel: 8, stageSpeed: null, recordedAt: '2028-03-01',
    badge: 'mastered', keyDeltas: { KeyA: { attempts: 2, hits: 2, perfects: 1, absErrorsMs: [80, 110] } } }, '2028-03-01');
  expect(second.isFirstRound).toBe(false);
  expect(second.ledger.firstRound).toEqual(first.ledger.firstRound);
  expect(second.ledger.keyStats.KeyA).toEqual({ attempts: 3, hits: 3, perfects: 2, ewmaAbsErrorMs: 65 });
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
  const stat = (hits: number, attempts: number, ewmaAbsErrorMs: number) => ({ hits, attempts, perfects: 0, ewmaAbsErrorMs });
  expect(computeKeyHeatmapLevel(stat(2, 2, 0))).toBe('unseen');
  expect(computeKeyHeatmapLevel(stat(3, 5, 0))).toBe('learning');
  expect(computeKeyHeatmapLevel(stat(4, 5, 190))).toBe('weak');
  expect(computeKeyHeatmapLevel(stat(84, 100, 40))).toBe('mastered');
  expect(computeKeyHeatmapLevel(stat(84, 100, 41))).toBe('learning');
  expect(computeKeyHeatmapLevel(stat(100, 100, 1000))).toBe('learning');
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
