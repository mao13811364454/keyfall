import { vi } from 'vitest';
import type {
  LedgerV1,
  RoundResult,
  HudSnapshot,
  RenderNote,
  RunwayFrame,
  LedgerHealth,
} from '../../contracts';
import type { TopBarProps } from '../components/TopBar';
import { getRecentCheckIns } from '../../storage/checkIn';

export const hud: HudSnapshot = {
  score: 0,
  combo: 0,
  multiplier: 1,
  progress: 0,
  notesJudged: 0,
  notesTotal: 60,
  remainingMs: null,
  blindPhase: 'none',
};
export function note(id = 'n', code = 'KeyF', extra: Partial<RenderNote> = {}): RenderNote {
  return { id, code, isBlind: false, yU: 1, opacity: 1, status: 'pending', ...extra };
}
export function frame(
  notes: RenderNote[],
  primary: string | null = notes[0]?.id ?? null,
  nowMs = 0,
): RunwayFrame {
  return { notes, primaryTargetNoteId: primary, hud, nowMs };
}
export const ledger: LedgerV1 = {
  schemaVersion: 1,
  preferences: {
    theme: 'system',
    osMode: 'auto',
    muted: false,
    lastMode: 'stages',
    lastStage: 1,
    lastStageSpeed: 'medium',
    lastSpeedLevel: 1,
    speedIncludeCommaPeriod: false,
    speedIncludeSpace: false,
  },
  firstRound: null,
  totalRounds: 0,
  masteredStages: [],
  perfectStages: [],
  masteredSpeedLevels: [],
  perfectSpeedLevels: [],
  keyStats: {},
  checkInDates: [],
};
export const health: LedgerHealth = { storage: 'ok', loadedFrom: 'empty', lastSaveOk: true };
export const result: RoundResult = {
  mode: 'stages',
  stageOrLevel: 1,
  stageSpeed: 'medium',
  kpm: 42,
  accuracy: 0.95,
  badge: null,
  isFirstRound: true,
  firstRound: null,
  saveOk: true,
  notesTotal: 60,
  score: 600,
  maxCombo: 8,
  perfects: 47,
  goods: 10,
  misses: 3,
  wrongKeyPresses: 0,
};
export const boards = { heatmap: {}, checkIns: getRecentCheckIns([], '2026-12-07') };
export function topProps(): TopBarProps {
  return {
    ledger,
    health,
    phase: 'ready',
    resolvedOs: 'win',
    audioAvailable: true,
    onOpenLedger: vi.fn(),
    onSelectMode: vi.fn(),
    onSelectStage: vi.fn(),
    onSelectStageSpeed: vi.fn(),
    onSelectSpeedLevel: vi.fn(),
    onToggleCommaPeriod: vi.fn(),
    onToggleSpace: vi.fn(),
    onSetTheme: vi.fn(),
    onToggleMute: vi.fn(),
    onSetOsMode: vi.fn(),
  };
}
export function mediaStub(initial: Record<string, boolean> = {}) {
  const entries = new Map<string, MediaQueryList>();
  const media = (q: string) => {
    if (!entries.has(q))
      entries.set(q, Object.assign(new EventTarget(), { media: q, matches: !!initial[q] }) as MediaQueryList);
    return entries.get(q)!;
  };
  vi.stubGlobal('matchMedia', media);
  return (q: string, on: boolean) => {
    const entry = media(q);
    Object.defineProperty(entry, 'matches', { value: on, configurable: true });
    entry.dispatchEvent(new Event('change'));
  };
}
export function waapiStub() {
  const animate = vi.fn(() => ({ cancel: vi.fn() }));
  Object.defineProperty(HTMLElement.prototype, 'animate', { value: animate, configurable: true });
  return animate;
}
