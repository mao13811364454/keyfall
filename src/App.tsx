import { useMemo } from 'react';
import {
  SPEED_CORE_CODES,
  SPEED_PUNCTUATION_CODES,
  STAGE_KEY_POOLS,
  STAGE_SPEED_PARAMS,
  STAGE_6_FAST_BEAT_MS,
  STAGE_NOTE_COUNT,
  type StageId,
  type SpeedLevel,
  type UserPreferences,
} from './contracts';
import { CREATOR_CONFIG } from './config/creator';
import { detectOs } from './engine';
import { compute26KeyHeatmap, formatLocalDate, getRecentCheckIns } from './storage';
import {
  copy,
  roundTitle,
  DeviceGate,
  StageLayout,
  TopBar,
  KeyboardView,
  HandGuideOverlay,
  PostureGuideModal,
  AboutModal,
  KfButton,
  useTheme,
  Runway,
  ReadyPrompt,
  Hud,
  PauseOverlay,
  ResultSheet,
  LedgerPanel,
  LiveStatus,
} from './ui';
import { useGame } from './hooks/useGame';
import { useLedger } from './hooks/useLedger';

export default function App() {
  const { ledger, health, initialRecovered, record, updatePreferences, clearProgress, dismissRecovered } =
    useLedger();
  const prefs = ledger.preferences;
  const resolvedTheme = useTheme(prefs.theme);
  const game = useGame(prefs, record, {
    totalRounds: ledger.totalRounds,
    loadedFrom: health.loadedFrom,
    initialRecovered,
    onMarkGuideSeen: () => updatePreferences({ fingerGuideSeen: true }),
  });
  const { phase, heldHoming } = game;
  const stages = prefs.lastMode === 'stages';
  const isFullBlind = prefs.lastMode === 'speed' && prefs.lastSpeedLevel === 10;
  const title = roundTitle(prefs.lastMode, stages ? prefs.lastStage : prefs.lastSpeedLevel);
  const os = prefs.osMode === 'auto' ? detectOs() : prefs.osMode;
  const pool = useMemo(
    () =>
      stages
        ? STAGE_KEY_POOLS[prefs.lastStage].codes
        : [
            ...SPEED_CORE_CODES,
            ...(prefs.speedIncludePunctuation ? SPEED_PUNCTUATION_CODES : []),
            ...(prefs.speedIncludeSpace ? ['Space'] : []),
          ],
    [stages, prefs.lastStage, prefs.speedIncludePunctuation, prefs.speedIncludeSpace],
  );
  const beat =
    prefs.lastStage === 6 && prefs.lastStageSpeed === 'fast'
      ? STAGE_6_FAST_BEAT_MS
      : STAGE_SPEED_PARAMS[prefs.lastStageSpeed].beatMs;
  const summary = stages
    ? copy.stageSummary(Math.round((STAGE_NOTE_COUNT * beat) / 1000 + 3))
    : prefs.lastSpeedLevel === 10
      ? copy.blindSummary
      : copy.speedSummary;
  const heatmap = useMemo(() => compute26KeyHeatmap(ledger.keyStats), [ledger.keyStats]);
  const today = formatLocalDate(new Date());
  const checkIns = useMemo(() => getRecentCheckIns(ledger.checkInDates, today), [ledger.checkInDates, today]);

  function preference(change: Partial<UserPreferences>, configure = false) {
    const next = updatePreferences(change);
    if (configure) game.configure(next);
  }
  return (
    <>
      <link rel="icon" href="data:," />
      <DeviceGate theme={prefs.theme} onRequestPause={game.pause} onStageActiveChange={game.setStageActive}>
        <div
          className="kf-shell"
          onPointerDown={(event) => {
            // The toggle owns this gesture. The panel/modal document listener handles other outside clicks.
            const target = event.target instanceof Element ? event.target : null;
            const label = target?.closest('header button')?.getAttribute('aria-label');
            const aboutTrigger = target?.closest('.kf-footer [data-kf-about-trigger]');
            if (
              (game.open || game.guideOpen || game.aboutOpen) &&
              (label === copy.ledger || label === copy.postureGuide || aboutTrigger)
            ) {
              event.stopPropagation();
            }
          }}
        >
          <TopBar
            phase={phase}
            resolvedOs={os}
            ledger={ledger}
            health={health}
            audioAvailable={game.audioAvailable}
            onSelectMode={(v) => preference({ lastMode: v }, true)}
            onSelectStage={(v) => preference({ lastStage: v }, true)}
            onSelectStageSpeed={(v) => preference({ lastStageSpeed: v }, true)}
            onSelectSpeedLevel={(v) => preference({ lastSpeedLevel: v }, true)}
            onTogglePunctuation={() =>
              preference({ speedIncludePunctuation: !prefs.speedIncludePunctuation }, true)
            }
            onToggleSpace={() => preference({ speedIncludeSpace: !prefs.speedIncludeSpace }, true)}
            onSetOsMode={(v) => preference({ osMode: v })}
            onToggleFingerGuide={() => preference({ showFingerGuide: !prefs.showFingerGuide })}
            onOpenGuide={game.toggleGuide}
            onToggleMute={() => preference({ muted: !prefs.muted })}
            onSetTheme={(v) => preference({ theme: v })}
            onOpenLedger={game.toggleLedger}
          />
          <StageLayout>
            <KeyboardView ref={game.keyboard} resolvedOs={os} pool={pool} phase={phase} />
            <HandGuideOverlay
              ref={game.attachHandGuide}
              enabled={prefs.showFingerGuide}
              isFullBlind={isFullBlind}
            />
            {(phase === 'playing' || phase === 'paused') && (
              <Runway ref={game.attachRunway} resolvedOs={os} />
            )}
            <ReadyPrompt
              visible={phase === 'ready'}
              title={title}
              summary={summary}
              resolvedOs={os}
              pool={pool}
              heldHoming={heldHoming}
            />
            {phase === 'playing' && <Hud ref={game.hud} title={title} />}
            {phase === 'paused' && !game.guideOpen && !game.aboutOpen && (
              <PauseOverlay heldHoming={heldHoming} onAbortRound={game.restart} />
            )}
            {phase === 'finished' && game.result && !game.guideOpen && !game.aboutOpen && (
              <ResultSheet
                roundResult={game.result}
                resolvedTheme={resolvedTheme}
                health={health}
                heatmap={heatmap}
                checkIns={checkIns}
                onOpenLedger={game.toggleLedger}
                onRestart={game.restart}
                onNext={() =>
                  preference(
                    stages
                      ? { lastStage: (prefs.lastStage + 1) as StageId }
                      : { lastSpeedLevel: (prefs.lastSpeedLevel + 1) as SpeedLevel },
                    true,
                  )
                }
              />
            )}
            <PostureGuideModal
              open={game.guideOpen}
              phase={phase}
              heldHoming={heldHoming}
              onClose={game.closeGuide}
            />
            <AboutModal open={game.aboutOpen} onClose={game.closeAbout} />
            <div className="kf-footer">
              <div className="kf-footer-start">
                <KfButton
                  className="kf-footer-signature"
                  data-kf-about-trigger="true"
                  aria-haspopup="dialog"
                  aria-expanded={game.aboutOpen}
                  title={CREATOR_CONFIG.aboutTitle}
                  onClick={game.toggleAbout}
                >
                  {CREATOR_CONFIG.authorSignature}
                </KfButton>
                <i className="kf-footer-divider" aria-hidden="true" />
              </div>
              <span className="kf-footer-hint">{copy.footer}</span>
            </div>
          </StageLayout>
          <LiveStatus phase={phase} result={game.result} />
          <LedgerPanel
            open={game.open}
            phase={phase}
            ledger={ledger}
            health={health}
            heatmap={heatmap}
            checkIns={checkIns}
            onCloseLedger={game.closeLedger}
            onDismissRecoveredNotice={dismissRecovered}
            onResetProgress={clearProgress}
            onSetTheme={(v) => preference({ theme: v })}
            onSetOsMode={(v) => preference({ osMode: v })}
          />
        </div>
      </DeviceGate>
    </>
  );
}
