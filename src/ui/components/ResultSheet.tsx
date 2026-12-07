import type { LedgerHealth, RoundResult } from '../../contracts';
import { copy, percent, roundTitle } from '../copy';
import { KfButton } from './Controls';
import { overlayClass } from './HomingPrompt';
import { CheckInStrip, HeatmapBoard, type BoardsProps } from './ProgressBoards';

export interface ResultSheetProps extends BoardsProps {
  roundResult: RoundResult;
  health: LedgerHealth;
  onRestart(): void;
  onNext(): void;
  onOpenLedger(): void;
}
export function ResultSheet({
  roundResult: r,
  health,
  heatmap,
  checkIns,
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
  return (
    <section className={overlayClass()} aria-label={copy.finished}>
      <article className="kf-sheet">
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
          <KfButton onClick={onOpenLedger}>{copy.allRecords}</KfButton>
        </div>
        <p>{copy.restartHint}</p>
      </article>
    </section>
  );
}
