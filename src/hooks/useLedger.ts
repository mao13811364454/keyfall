import { useCallback, useRef, useState } from 'react';
import type { LedgerV1, RoundRecordInput, UserPreferences } from '../contracts';
import { formatLocalDate, loadLedger, recordRound, resetProgress, saveLedger } from '../storage';

export function useLedger() {
  const [state, setState] = useState(loadLedger);
  const current = useRef(state);
  const persist = useCallback((ledger: LedgerV1) => {
    const { ok } = saveLedger(ledger);
    current.current = { ledger, health: { ...current.current.health, lastSaveOk: ok } };
    setState(current.current);
    return ok;
  }, []);
  const record = useCallback(
    (input: RoundRecordInput) => {
      const date = formatLocalDate(new Date(input.recordedAt));
      const { ledger, isFirstRound } = recordRound(current.current.ledger, input, date);
      return { isFirstRound, firstRound: ledger.firstRound, saveOk: persist(ledger) };
    },
    [persist],
  );
  function dismissRecovered() {
    if (current.current.health.loadedFrom !== 'recovered') return;
    const { health, ledger } = current.current;
    current.current = { ledger, health: { ...health, loadedFrom: ledger.totalRounds ? 'stored' : 'empty' } };
    setState(current.current);
  }
  function updatePreferences(change: Partial<UserPreferences>) {
    const { ledger } = current.current;
    const preferences = { ...ledger.preferences, ...change };
    persist({ ...ledger, preferences });
    return preferences;
  }
  function clearProgress() {
    persist(resetProgress(current.current.ledger));
  }
  return { ...state, record, updatePreferences, clearProgress, dismissRecovered };
}
