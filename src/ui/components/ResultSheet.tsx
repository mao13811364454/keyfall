import { useEffect, useRef, useState } from 'react';
import type { LedgerHealth, ResolvedTheme, RoundResult } from '../../contracts';
import { buildResultCardData, exportResultCardPng, readResultCardPalette } from '../../share';
import { formatLocalDate } from '../../storage/checkIn';
import { copy, percent, roundTitle } from '../copy';
import { Icon } from '../icons';
import { KfButton } from './Controls';
import { overlayClass } from './HomingPrompt';
import { CheckInStrip, HeatmapBoard, type BoardsProps } from './ProgressBoards';

const SAVE_FEEDBACK_MS = 3000;

export interface ResultSheetProps extends BoardsProps {
  roundResult: RoundResult;
  health: LedgerHealth;
  resolvedTheme?: ResolvedTheme;
  onRestart(): void;
  onNext(): void;
  onOpenLedger(): void;
}
export function ResultSheet({
  roundResult: r,
  health,
  heatmap,
  checkIns,
  resolvedTheme,
  onRestart,
  onNext,
  onOpenLedger,
}: ResultSheetProps) {
  const stages = r.mode === 'stages';
  const difference = r.firstRound ? r.kpm - r.firstRound.kpm : 0;
  const stats = [
    [copy.hit, r.hits],
    [copy.miss, r.misses],
    [copy.wrong, r.wrongKeyPresses],
    [copy.maxCombo, r.maxCombo],
    [copy.averageReaction, r.avgReactionMs === null ? '—' : `${r.avgReactionMs}ms`],
    [copy.score, r.score],
  ] as const;

  const sheetRef = useRef<HTMLElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  const timerRef = useRef<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [shareStatus, setShareStatus] = useState('');

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  // Bring a message that sits below the scrolled card body into view, without moving the page.
  useEffect(() => {
    const status = statusRef.current;
    const sheet = sheetRef.current;
    if (!shareStatus || !status || !sheet) return;
    const inner = status.getBoundingClientRect();
    const outer = sheet.getBoundingClientRect();
    if (inner.top < outer.top || inner.bottom > outer.bottom) status.scrollIntoView?.({ block: 'nearest' });
  }, [shareStatus]);

  async function saveCard() {
    if (savingRef.current) return;
    savingRef.current = true;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setSaving(true);
    setShareStatus('');
    let ok = false;
    try {
      const checkInDays = checkIns.filter(({ done }) => done).length;
      const achievements = [
        ...(r.badge ? [copy.badges[r.badge]] : []),
        ...(r.isFirstRound ? [copy.cardFirstRound] : []),
        ...(checkInDays > 0 ? [copy.cardCheckIn(checkInDays)] : []),
      ];
      const data = buildResultCardData({
        roundResult: r,
        checkIns,
        dateStr: formatLocalDate(new Date()),
        modeLabel: stages ? copy.stages : copy.speed,
        roundTitle: roundTitle(r.mode, r.stageOrLevel),
        achievements,
      });
      const theme: ResolvedTheme =
        resolvedTheme ?? (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
      ok = (await exportResultCardPng(data, readResultCardPalette(theme))).ok;
    } catch {
      ok = false;
    }
    savingRef.current = false;
    if (!mountedRef.current) return;
    setSaving(false);
    if (ok) {
      setShareStatus(copy.savedCard);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setShareStatus('');
      }, SAVE_FEEDBACK_MS);
    } else {
      setShareStatus(copy.saveCardFailed);
    }
  }

  return (
    <section className={overlayClass()} aria-label={copy.finished}>
      <article ref={sheetRef} className="kf-sheet">
        {(!r.saveOk || health.storage === 'unavailable') && <p className="kf-notice">{copy.storage}</p>}
        <div className="kf-heading">
          <h2>{copy.finished}</h2>
          {r.badge && (
            <span className="kf-badge" data-kind={r.badge}>
              {copy.badges[r.badge]}
            </span>
          )}
        </div>
        <p>{roundTitle(r.mode, r.stageOrLevel)}</p>
        <div className="kf-metrics">
          <div>
            {copy.kpm}
            <strong>{r.kpm}</strong>
          </div>
          <div>
            {copy.accuracy}
            <strong>{percent(r.accuracy)}</strong>
          </div>
        </div>
        {r.isFirstRound ? (
          <p>{copy.firstNote}</p>
        ) : (
          r.firstRound && (
            <p>
              {copy.first}（{roundTitle(r.firstRound.mode, r.firstRound.stageOrLevel)}）{r.firstRound.kpm}
              <b className={difference > 0 ? 'kf-gain' : 'kf-neutral'}>
                {' '}
                {difference > 0 ? '↑' : difference < 0 ? '↓' : '＝'}
                {Math.abs(difference)}
              </b>
            </p>
          )
        )}
        <div className="kf-stats">
          {stats.map(([name, n]) => (
            <span key={name}>
              {name} <b>{n}</b>
            </span>
          ))}
        </div>
        <div className="kf-result-boards">
          <HeatmapBoard heatmap={heatmap} />
          <CheckInStrip checkIns={checkIns} />
        </div>
        <div className="kf-actions">
          <KfButton className="kf-primary" onClick={onRestart}>
            {copy.restart}
          </KfButton>
          {r.stageOrLevel < (stages ? 6 : 10) && (
            <KfButton onClick={onNext}>{stages ? copy.nextStage : copy.nextLevel}</KfButton>
          )}
          <KfButton
            className="kf-share"
            disabled={saving}
            aria-busy={saving || undefined}
            onClick={() => void saveCard()}
          >
            <Icon name="download" />
            {saving ? copy.savingCard : copy.saveCard}
          </KfButton>
          <KfButton onClick={onOpenLedger}>{copy.allRecords}</KfButton>
        </div>
        <div className="kf-sheet-foot">
          <p>{copy.restartHint}</p>
          <p ref={statusRef} className="kf-share-status" role="status" aria-live="polite">
            {shareStatus}
          </p>
        </div>
      </article>
    </section>
  );
}
