import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LedgerV1, LedgerHealth, GamePhase, ThemePreference, OsMode } from '../../contracts';
import { copy, percent, roundTitle } from '../copy';
import { KfButton, IconButton } from './Controls';
import { CheckInStrip, HeatmapBoard, type BoardsProps } from './ProgressBoards';
import { storageNotice } from './TopBar';
export interface LedgerPanelProps extends BoardsProps {
  open: boolean;
  phase: GamePhase;
  ledger: LedgerV1;
  health: LedgerHealth;
  onCloseLedger(): void;
  onDismissRecoveredNotice(): void;
  onResetProgress(): void;
  onSetTheme(theme: ThemePreference): void;
  onSetOsMode(os: OsMode): void;
}
export const RESET_FEEDBACK_MS = 2000;
export function LedgerPanel(p: LedgerPanelProps) {
  const [dismissed, setDismissed] = useState(false);
  const acknowledged = useRef(false);
  const previousRounds = useRef(p.ledger.totalRounds);
  const previousOpen = useRef(p.open);
  const recovered = p.health.loadedFrom === 'recovered' && !dismissed;
  function dismiss() {
    if (!recovered || acknowledged.current) return;
    acknowledged.current = true;
    setDismissed(true);
    p.onDismissRecoveredNotice();
  }
  useLayoutEffect(() => {
    if ((previousOpen.current && !p.open) || p.ledger.totalRounds > previousRounds.current) dismiss();
    previousOpen.current = p.open;
    previousRounds.current = p.ledger.totalRounds;
  }, [p.open, p.ledger.totalRounds]);
  return p.open ? (
    <OpenLedger
      {...p}
      recovered={recovered}
      dismiss={dismiss}
      onCloseLedger={() => {
        dismiss();
        p.onCloseLedger();
      }}
    />
  ) : null;
}
function OpenLedger(p: LedgerPanelProps & { recovered: boolean; dismiss(): void }) {
  const [confirming, setConfirming] = useState(false);
  const [cleared, setCleared] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (p.phase === 'playing') {
      p.onCloseLedger();
      return;
    }
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Escape' && e.key !== 'Escape') return;
      e.stopPropagation();
      if (confirming) setConfirming(false);
      else p.onCloseLedger();
    };
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !panel.current?.contains(e.target)) p.onCloseLedger();
    };
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', outside);
    };
  }, [p.phase, p.onCloseLedger, confirming]);
  const { ledger, health } = p;
  const first = ledger.firstRound;
  return (
    <aside className="kf-panel" ref={panel} aria-label={copy.ledger}>
      <div className="kf-heading">
        <h2>{copy.ledger}</h2>
        <IconButton label={copy.close} icon="close" onClick={p.onCloseLedger} />
      </div>
      <p>{copy.local}</p>
      {storageNotice(health) && <p className="kf-notice">{copy.storage}</p>}
      {p.recovered && (
        <div className="kf-notice">
          {copy.recovered}
          <IconButton label={copy.close} icon="close" onClick={p.dismiss} />
        </div>
      )}
      <h3>{copy.rounds(ledger.totalRounds)}</h3>
      {ledger.totalRounds === 0 && health.loadedFrom === 'empty' && <p>{copy.empty}</p>}
      {first && (
        <p>
          {copy.first} · {roundTitle(first.mode, first.stageOrLevel)} · {first.kpm} {copy.kpm} ·{' '}
          {percent(first.accuracy)}
        </p>
      )}
      <CheckInStrip checkIns={p.checkIns} />
      <HeatmapBoard heatmap={p.heatmap} />
      <div className="kf-badges">
        {(['stages', 'speed'] as const).map((mode) => {
          const mastered: readonly number[] =
            mode === 'stages' ? ledger.masteredStages : ledger.masteredSpeedLevels;
          const perfect: readonly number[] =
            mode === 'stages' ? ledger.perfectStages : ledger.perfectSpeedLevels;
          return Array.from(new Set([...mastered, ...perfect])).map((n) => {
            const kind = perfect.includes(n) ? 'perfect' : 'mastered';
            return (
              <span key={mode + n} className="kf-badge" data-kind={kind}>
                {roundTitle(mode, n)} · {copy.badges[kind]}
              </span>
            );
          });
        })}
      </div>
      {ledger.preferences.theme !== 'system' && (
        <KfButton onClick={() => p.onSetTheme('system')}>{copy.autoTheme}</KfButton>
      )}
      {ledger.preferences.osMode !== 'auto' && (
        <KfButton onClick={() => p.onSetOsMode('auto')}>{copy.autoOs}</KfButton>
      )}
      <div className="kf-danger-zone">
        {confirming ? (
          <>
            <p>{copy.confirmMessage}</p>
            <KfButton onClick={() => setConfirming(false)}>{copy.cancel}</KfButton>
            <KfButton
              className="kf-danger-primary"
              onClick={() => {
                setConfirming(false);
                p.onResetProgress();
                setCleared(true);
                clearTimeout(timer.current);
                timer.current = setTimeout(() => setCleared(false), RESET_FEEDBACK_MS);
              }}
            >
              {copy.confirm}
            </KfButton>
          </>
        ) : (
          <KfButton className="kf-danger" onClick={() => setConfirming(true)}>
            {copy.clear}
          </KfButton>
        )}
        {cleared && <span role="status">{copy.cleared}</span>}
      </div>
    </aside>
  );
}
