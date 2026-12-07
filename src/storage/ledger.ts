import {
  CHECKIN_RETENTION_DAYS, EWMA_ALPHA, LEDGER_SCHEMA_VERSION, LEDGER_STORAGE_KEY, PLAYABLE_KEY_MAP,
  type FirstRoundRecord, type KeyStatRecord, type LedgerV1, type LoadLedgerResult,
  type RoundRecordInput, type SaveLedgerResult, type SpeedLevel, type StageId, type UserPreferences,
} from '../contracts';
import { localDayOffset } from './checkIn';

export { detectOs } from '../engine/osDetect';

export function createDefaultLedger(): LedgerV1 {
  return {
    schemaVersion: LEDGER_SCHEMA_VERSION,
    preferences: {
      osMode: 'auto', theme: 'system', muted: false, lastMode: 'stages', lastStage: 1,
      lastStageSpeed: 'medium', lastSpeedLevel: 1, speedIncludePunctuation: false, speedIncludeSpace: false,
    },
    firstRound: null, totalRounds: 0, keyStats: {}, checkInDates: [],
    masteredStages: [], perfectStages: [], masteredSpeedLevels: [], perfectSpeedLevels: [],
  };
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function level(value: unknown, max: number): boolean {
  return count(value) && value >= 1 && value <= max;
}

function validPreferences(v: unknown): v is UserPreferences {
  return object(v) && (v.osMode === 'auto' || v.osMode === 'mac' || v.osMode === 'win') &&
    (v.theme === 'system' || v.theme === 'light' || v.theme === 'dark') && typeof v.muted === 'boolean' &&
    (v.lastMode === 'stages' || v.lastMode === 'speed') && level(v.lastStage, 6) && level(v.lastSpeedLevel, 10) &&
    (v.lastStageSpeed === 'slow' || v.lastStageSpeed === 'medium' || v.lastStageSpeed === 'fast') &&
    typeof v.speedIncludeSpace === 'boolean' && typeof v.speedIncludePunctuation === 'boolean';
}

function validFirst(v: unknown): v is FirstRoundRecord | null {
  return v === null || (object(v) && typeof v.recordedAt === 'string' && Number.isFinite(Date.parse(v.recordedAt)) &&
    (v.mode === 'stages' || v.mode === 'speed') && level(v.stageOrLevel, v.mode === 'stages' ? 6 : 10) &&
    count(v.kpm) && typeof v.accuracy === 'number' && v.accuracy >= 0 && v.accuracy <= 1);
}

function finiteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function parseStat(value: unknown): KeyStatRecord | null {
  if (!object(value)) return null;
  const { attempts, hits, ewmaReactionMs } = value;
  if (!count(attempts) || !count(hits) || hits > attempts) return null;

  const legacy = !Object.hasOwn(value, 'ewmaReactionMs');
  const reaction = legacy ? null : ewmaReactionMs;
  if (reaction !== null && !finiteNonNegative(reaction)) return null;
  if (!legacy && !Object.hasOwn(value, 'legacyPerfects') && !Object.hasOwn(value, 'legacyEwmaAbsErrorMs')) {
    return reaction === null ? null : { attempts, hits, ewmaReactionMs: reaction };
  }
  const legacyPerfects = legacy ? value.perfects : value.legacyPerfects;
  const legacyEwmaAbsErrorMs = legacy ? value.ewmaAbsErrorMs : value.legacyEwmaAbsErrorMs;
  if (!count(legacyPerfects) || legacyPerfects > hits || !finiteNonNegative(legacyEwmaAbsErrorMs)) return null;
  return { attempts, hits, ewmaReactionMs: reaction, legacyPerfects, legacyEwmaAbsErrorMs };
}

function validLevels(value: unknown, max: 6): value is StageId[];
function validLevels(value: unknown, max: 10): value is SpeedLevel[];
function validLevels(value: unknown, max: number) {
  return Array.isArray(value) && value.every(v => level(v, max));
}

function parseLedger(v: unknown): LedgerV1 | null {
  if (!object(v) || v.schemaVersion !== LEDGER_SCHEMA_VERSION || !object(v.preferences) ||
      !count(v.totalRounds) || !validFirst(v.firstRound) || !object(v.keyStats) ||
      !Array.isArray(v.checkInDates) || !v.checkInDates.every(d => typeof d === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(d) && d === localDayOffset(d, 0)) ||
      !validLevels(v.masteredStages, 6) || !validLevels(v.perfectStages, 6) ||
      !validLevels(v.masteredSpeedLevels, 10) || !validLevels(v.perfectSpeedLevels, 10)) return null;
  const { speedIncludeCommaPeriod, ...prefs } = v.preferences;
  const preferences = { ...prefs, speedIncludePunctuation: typeof prefs.speedIncludePunctuation === 'boolean'
    ? prefs.speedIncludePunctuation : speedIncludeCommaPeriod };
  if (!validPreferences(preferences)) return null;
  const keyStats: LedgerV1['keyStats'] = {};
  for (const [code, raw] of Object.entries(v.keyStats)) {
    const stat = parseStat(raw);
    if (!PLAYABLE_KEY_MAP.has(code) || !stat) return null;
    keyStats[code] = stat;
  }
  return {
    schemaVersion: LEDGER_SCHEMA_VERSION, preferences, keyStats, firstRound: v.firstRound, totalRounds: v.totalRounds,
    // Retention is applied when recording a round. Saving a preference must
    // preserve every date from an imported ledger.
    checkInDates: [...new Set<string>(v.checkInDates)].sort(),
    masteredStages: orderedLevels([...v.masteredStages, ...v.perfectStages]), perfectStages: orderedLevels(v.perfectStages),
    masteredSpeedLevels: orderedLevels([...v.masteredSpeedLevels, ...v.perfectSpeedLevels]),
    perfectSpeedLevels: orderedLevels(v.perfectSpeedLevels),
  };
}

function orderedLevels<T extends number>(values: readonly T[]): T[] {
  return [...new Set(values)].sort((a, b) => a - b);
}

function recentDates(dates: readonly string[], today: string) {
  const oldest = localDayOffset(today, 1 - CHECKIN_RETENTION_DAYS);
  return [...new Set(dates)].filter(d => d >= oldest && d <= today).sort();
}

export function loadLedger(): LoadLedgerResult {
  let raw: string | null;
  try {
    raw = globalThis.localStorage.getItem(LEDGER_STORAGE_KEY);
  } catch {
    return { ledger: createDefaultLedger(), health: { storage: 'unavailable', loadedFrom: 'empty', lastSaveOk: false } };
  }
  if (raw === null) {
    return { ledger: createDefaultLedger(), health: { storage: 'ok', loadedFrom: 'empty', lastSaveOk: true } };
  }
  try {
    const ledger = parseLedger(JSON.parse(raw));
    if (ledger) {
      return { ledger, health: { storage: 'ok', loadedFrom: 'stored', lastSaveOk: true } };
    }
  } catch { /* Recovery deliberately leaves the original storage value intact. */ }
  return { ledger: createDefaultLedger(), health: { storage: 'ok', loadedFrom: 'recovered', lastSaveOk: true } };
}

export function saveLedger(ledger: LedgerV1): SaveLedgerResult {
  try {
    globalThis.localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(ledger));
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export function recordRound(previous: LedgerV1, input: RoundRecordInput, todayDate: string) {
  const { recordedAt, mode, stageOrLevel, kpm, accuracy, badge } = input;
  const isFirstRound = previous.firstRound === null;
  const ledger: LedgerV1 = {
    ...previous, totalRounds: previous.totalRounds + 1,
    firstRound: previous.firstRound ?? { recordedAt, mode, stageOrLevel, kpm, accuracy },
    checkInDates: recentDates([...previous.checkInDates, todayDate], todayDate),
    keyStats: { ...previous.keyStats },
  };
  for (const [code, delta] of Object.entries(input.keyDeltas)) {
    if (!PLAYABLE_KEY_MAP.has(code)) continue;
    const prev = previous.keyStats[code] ?? { attempts: 0, hits: 0, ewmaReactionMs: 0 };
    let ewma = prev.ewmaReactionMs;
    for (const [i, reaction] of delta.reactionTimesMs.entries()) {
      ewma = ewma === null || (prev.hits === 0 && i === 0) ? reaction : EWMA_ALPHA * reaction + (1 - EWMA_ALPHA) * ewma;
    }
    ledger.keyStats[code] = { ...prev, attempts: prev.attempts + delta.attempts, hits: prev.hits + delta.hits,
      ewmaReactionMs: ewma };
  }
  if (badge && mode === 'stages') {
    const stage = stageOrLevel as StageId;
    ledger.masteredStages = orderedLevels([...ledger.masteredStages, stage]);
    if (badge === 'perfect') ledger.perfectStages = orderedLevels([...ledger.perfectStages, stage]);
  }
  if (badge && mode === 'speed') {
    const lv = stageOrLevel as SpeedLevel;
    ledger.masteredSpeedLevels = orderedLevels([...ledger.masteredSpeedLevels, lv]);
    if (badge === 'perfect') ledger.perfectSpeedLevels = orderedLevels([...ledger.perfectSpeedLevels, lv]);
  }
  return { ledger, isFirstRound };
}

export function resetProgress(ledger: LedgerV1): LedgerV1 {
  return { ...createDefaultLedger(), preferences: { ...ledger.preferences } };
}
