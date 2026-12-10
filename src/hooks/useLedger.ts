import { useCallback, useRef, useState } from 'react';
import { CHECKIN_RETENTION_DAYS, LEDGER_STORAGE_KEY, type LedgerV1, type RoundRecordInput, type UserPreferences } from '../contracts';
import { formatLocalDate, loadLedger, recordRound, resetProgress, saveLedger } from '../storage';
import { localDayOffset } from '../storage/checkIn';

type RawLedger = string | null | undefined;

type PendingOp =
  | { type: 'clear'; snapshot: RawLedger }
  | { type: 'round'; input: RoundRecordInput; date: string }
  | { type: 'prefs'; change: Partial<UserPreferences> };

function readRawLedger(): RawLedger {
  try { return globalThis.localStorage.getItem(LEDGER_STORAGE_KEY); }
  catch { return undefined; }
}

function mergeCheckInDates(existing: string[], recorded: string[], roundDate: string): string[] {
  const latest = existing.reduce((max, date) => date > max ? date : max, roundDate);
  if (latest <= roundDate) return recorded;
  const oldest = localDayOffset(latest, 1 - CHECKIN_RETENTION_DAYS);
  return [...new Set([...existing, ...recorded, roundDate])].filter(date => date >= oldest && date <= latest).sort();
}

function replayPending(base: LedgerV1, ops: readonly PendingOp[], currentRaw: RawLedger): LedgerV1 {
  let ledger = base;
  for (const op of ops) {
    if (op.type === 'clear') {
      if (currentRaw === op.snapshot) ledger = resetProgress(ledger);
    } else if (op.type === 'round') {
      const { ledger: recorded } = recordRound(ledger, op.input, op.date);
      ledger = { ...recorded, checkInDates: mergeCheckInDates(ledger.checkInDates, recorded.checkInDates, op.date) };
    } else {
      ledger = { ...ledger, preferences: { ...ledger.preferences, ...op.change } };
    }
  }
  return ledger;
}

export function useLedger() {
  const [state, setState] = useState(() => {
    const initial = loadLedger();
    return { ...initial, initialRecovered: initial.health.loadedFrom === 'recovered' };
  });
  const current = useRef(state);
  const lastSyncedLedger = useRef<LedgerV1>(state.ledger);
  const pendingOps = useRef<PendingOp[]>([]);
  const persist = useCallback((
    storageLedger: LedgerV1, memoryPrefs: UserPreferences, ops: PendingOp[], replaceRecovered: boolean,
  ) => {
    const { ok } = saveLedger(storageLedger);
    if (ok) lastSyncedLedger.current = storageLedger;
    pendingOps.current = ok ? [] : ops;
    const { health, initialRecovered } = current.current;
    const loadedFrom = ok ? (storageLedger.totalRounds ? 'stored' : 'empty') : health.loadedFrom;
    current.current = {
      ledger: { ...storageLedger, preferences: memoryPrefs },
      health: { ...health, loadedFrom, lastSaveOk: ok },
      initialRecovered: initialRecovered && !(ok && replaceRecovered),
    };
    setState(current.current);
    return ok;
  }, []);
  const record = useCallback(
    (input: RoundRecordInput) => {
      const date = formatLocalDate(new Date(input.recordedAt));
      const { ledger: memory, initialRecovered } = current.current;
      const stored = loadLedger();
      const diskBase = stored.health.loadedFrom === 'stored' ? stored.ledger : lastSyncedLedger.current;
      const useMemoryPrefs = stored.health.loadedFrom === 'recovered' || (initialRecovered && stored.health.loadedFrom !== 'stored');
      const before = replayPending(diskBase, pendingOps.current, readRawLedger());
      const { ledger: recorded, isFirstRound } = recordRound(before, input, date);
      const next = { ...recorded, checkInDates: mergeCheckInDates(before.checkInDates, recorded.checkInDates, date),
        preferences: useMemoryPrefs ? memory.preferences : recorded.preferences };
      const saveOk = persist(next, memory.preferences, [...pendingOps.current, { type: 'round', input, date }], true);
      return { isFirstRound, firstRound: recorded.firstRound, saveOk };
    },
    [persist],
  );
  function dismissRecovered() {
    if (current.current.health.loadedFrom !== 'recovered') return;
    const { health, ledger } = current.current;
    current.current = { ...current.current, health: { ...health, loadedFrom: ledger.totalRounds ? 'stored' : 'empty' } };
    setState(current.current);
  }
  function updatePreferences(change: Partial<UserPreferences>) {
    const { ledger: memory, initialRecovered } = current.current;
    const stored = loadLedger();
    const loadedFrom = stored.health.loadedFrom;
    const nextMemoryPrefs = { ...memory.preferences, ...change };
    if (loadedFrom === 'recovered' || (initialRecovered && loadedFrom !== 'stored')) {
      current.current = { ...current.current, ledger: { ...memory, preferences: nextMemoryPrefs } };
      setState(current.current);
    } else {
      const diskBase = loadedFrom === 'stored' ? stored.ledger : lastSyncedLedger.current;
      const nextOps: PendingOp[] = [...pendingOps.current, { type: 'prefs', change }];
      persist(replayPending(diskBase, nextOps, readRawLedger()), nextMemoryPrefs, nextOps, initialRecovered);
    }
    return nextMemoryPrefs;
  }
  function clearProgress() {
    const { ledger: memory, initialRecovered } = current.current;
    const currentRaw = readRawLedger();
    const stored = loadLedger();
    const diskBase = stored.health.loadedFrom === 'stored' ? stored.ledger : lastSyncedLedger.current;
    const useMemoryPrefs = stored.health.loadedFrom === 'recovered' || (initialRecovered && stored.health.loadedFrom !== 'stored');
    const nextOps: PendingOp[] = [...pendingOps.current, { type: 'clear', snapshot: currentRaw }];
    const cleared = replayPending(diskBase, nextOps, currentRaw);
    persist(useMemoryPrefs ? { ...cleared, preferences: memory.preferences } : cleared, memory.preferences, nextOps, true);
  }
  return { ...state, record, updatePreferences, clearProgress, dismissRecovered };
}
