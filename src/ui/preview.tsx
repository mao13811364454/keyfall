import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  SPEED_CORE_CODES,
  SPEED_PUNCTUATION_CODES,
  STAGE_KEY_POOLS,
  STAGE_SPEED_PARAMS,
  STAGE_6_FAST_BEAT_MS,
  getKeyDef,
  getRowTopYU,
  type FeedbackEvent,
  type GamePhase,
  type HandGuideController,
  type HudSnapshot,
  type LedgerV1,
  type LiveInputState,
  type RenderNote,
  type RoundResult,
  type StageId,
  type SpeedLevel,
  type UserPreferences,
} from '../contracts';
import { comboMultiplier, comboTier } from '../engine/judgment';
import { getRecentCheckIns } from '../storage/checkIn';
import { compute26KeyHeatmap } from '../storage/heatmap';
import {
  copy,
  roundTitle,
  DeviceGate,
  StageLayout,
  TopBar,
  Runway,
  RunwayRenderer,
  KeyboardView,
  type KeyboardController,
  HandGuideOverlay,
  PostureGuideModal,
  Hud,
  type HudController,
  ReadyPrompt,
  PauseOverlay,
  ResultSheet,
  LedgerPanel,
  LiveStatus,
  KfButton,
} from './index';

const initialLedger: LedgerV1 = {
  schemaVersion: 1,
  preferences: {
    osMode: 'auto',
    theme: 'system',
    muted: false,
    lastMode: 'stages',
    lastStage: 1,
    lastStageSpeed: 'medium',
    lastSpeedLevel: 1,
    speedIncludePunctuation: false,
    speedIncludeSpace: false,
    showFingerGuide: true,
    fingerGuideSeen: true,
  },
  firstRound: null,
  totalRounds: 0,
  keyStats: {},
  checkInDates: [],
  masteredStages: [],
  perfectStages: [],
  masteredSpeedLevels: [],
  perfectSpeedLevels: [],
};
const health = { storage: 'ok', loadedFrom: 'empty', lastSaveOk: true } as const;
const initialHud: HudSnapshot = {
  score: 0,
  combo: 0,
  comboTier: 'none',
  multiplier: 1,
  progress: 0,
  notesJudged: 0,
  notesTotal: 60,
  remainingMs: null,
  blindPhase: 'none',
};
const emptyInput = (): LiveInputState => ({ pressedCodes: new Set(), heldHoming: new Set() });
const checkIns = getRecentCheckIns([], '2026-12-07');
const heatmap = compute26KeyHeatmap({});
const ignore = () => {};
const crowd = ['KeyF', 'Enter', 'Space', ...SPEED_CORE_CODES.filter((c) => c !== 'KeyF').slice(0, 12)];
const sequence = ['normal', 'hit', 'blind', 'half', 'hidden', 'miss'] as const;
function Preview() {
  const [ledger, setLedger] = useState(initialLedger);
  const [phase, setPhase] = useState<GamePhase>('ready');
  const [open, setOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [u, setU] = useState<number>();
  const [demo, setDemo] = useState<'crowd' | 'sequence'>('crowd');
  const [stageActive, setStageActive] = useState(true);
  const [input, setInput] = useState(emptyInput);
  const elapsedRef = useRef(0);
  const renderer = useRef<RunwayRenderer>(null);
  const keyboard = useRef<KeyboardController>(null);
  const handGuide = useRef<HandGuideController>(null);
  const hud = useRef<HudController>(null);
  const prefs = ledger.preferences;
  const stages = prefs.lastMode === 'stages';
  const n = stages ? prefs.lastStage : prefs.lastSpeedLevel;
  const isFullBlind = prefs.lastMode === 'speed' && prefs.lastSpeedLevel === 10;
  const title = roundTitle(prefs.lastMode, n);
  const os = prefs.osMode === 'auto' ? (/Mac/.test(navigator.platform) ? 'mac' : 'win') : prefs.osMode;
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
  function preference(changes: Partial<UserPreferences>, config = false) {
    setLedger((prev) => ({ ...prev, preferences: { ...prev.preferences, ...changes } }));
    if (config) setPhase('ready');
  }
  const pause = useCallback(() => {
    setInput(emptyInput());
    setPhase((p) => (p === 'playing' ? 'paused' : p));
  }, []);
  const showLedger = () => {
    pause();
    setGuideOpen(false);
    setOpen((v) => !v);
  };
  const toggleGuide = () => {
    if (guideOpen) {
      setGuideOpen(false);
    } else {
      pause();
      setOpen(false);
      setGuideOpen(true);
    }
  };
  const result: RoundResult = {
    mode: prefs.lastMode,
    stageOrLevel: n,
    stageSpeed: stages ? prefs.lastStageSpeed : null,
    score: 6580,
    maxCombo: 38,
    notesTotal: 60,
    hits: 58,
    avgReactionMs: 247,
    misses: 2,
    wrongKeyPresses: 0,
    accuracy: 58 / 60,
    kpm: 85,
    badge: 'mastered',
    isFirstRound: true,
    firstRound: null,
    saveOk: true,
  };
  useEffect(() => {
    if (!stageActive || open) return;
    const pressed = new Set<string>();
    function key(e: KeyboardEvent) {
      if (e.target instanceof HTMLElement && e.target.closest('button,select,summary,input')) return;
      if (e.repeat) return;
      if (guideOpen && phase !== 'ready') return;
      if (e.code === 'Escape' && e.type === 'keydown') {
        if (!guideOpen) pause();
        return;
      }
      if (guideOpen && e.code !== 'KeyF' && e.code !== 'KeyJ') return;
      if (e.type === 'keydown') pressed.add(e.code);
      else pressed.delete(e.code);
      const held = new Set((['KeyF', 'KeyJ'] as const).filter((c) => pressed.has(c)));
      setInput({ pressedCodes: new Set(pressed), heldHoming: held });
      if (held.size === 2) {
        setGuideOpen(false);
        setPhase('playing');
      }
    }
    function blur() {
      pressed.clear();
      pause();
    }
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', blur);
    };
  }, [stageActive, open, guideOpen, phase, pause]);
  useEffect(() => {
    elapsedRef.current = 0;
  }, [demo]);
  useEffect(() => {
    if (phase === 'ready' || phase === 'finished') elapsedRef.current = 0;
    if (!stageActive || phase !== 'playing') {
      if (phase !== 'paused')
        renderer.current?.render({ nowMs: 0, notes: [], primaryTargetNoteId: null, hud: initialHud });
      return;
    }
    const start = performance.now() - elapsedRef.current;
    let raf = 0;
    let previousStep = -1;
    function tick(now: number) {
      const elapsed = now - start;
      elapsedRef.current = elapsed;
      const step = Math.floor(elapsed / 800);
      const state = sequence[step % sequence.length]!;
      const single = demo === 'sequence';
      const blind = single && step % sequence.length >= 2;
      const notes: RenderNote[] = single
        ? [
            {
              id: blind ? 'blind' : 'normal',
              code: 'KeyF',
              yU: 2 + (elapsed % 800) / 800,
              opacity: state === 'half' ? 0.5 : state === 'hidden' || state === 'miss' ? 0 : 1,
              isBlind: blind,
              status: state === 'hit' ? 'hit' : state === 'miss' ? 'missed' : 'pending',
            },
          ]
        : crowd.map((code, i) => ({
            id: code,
            code,
            yU: ((elapsed / 2800 + i / crowd.length) % 1) * (getRowTopYU(getKeyDef(code)!.row) + 1) - 1,
            opacity: 1,
            isBlind: false,
            status: 'pending',
          }));
      const sequenceHit = state !== 'normal' && state !== 'miss';
      const combo = single ? Number(sequenceHit) : step % 40;
      const snapshot = {
        ...initialHud,
        score: step * 100,
        combo,
        comboTier: comboTier(combo),
        multiplier: comboMultiplier(combo),
        progress: (step % 60) / 60,
        notesJudged: step % 60,
        remainingMs: stages ? null : (60 - (step % 60)) * 1000,
        blindPhase: blind ? ('tail' as const) : ('none' as const),
      };
      const frame = { nowMs: elapsed, primaryTargetNoteId: notes[0]!.id, notes, hud: snapshot };
      if (single && step !== previousStep && (state === 'hit' || state === 'miss')) {
        const current = notes[0]!;
        const pose = {
          type: 'judgment' as const,
          noteId: current.id,
          code: current.code,
          isBlind: blind,
          yU: current.yU,
          opacityAtHit: current.opacity,
          travelDurationMs: 800,
          milestone: null,
          atMs: elapsed,
        };
        const event: FeedbackEvent = state === 'hit'
          ? { ...pose, kind: 'hit', reactionMs: elapsed % 800, comboAfter: combo, comboTier: snapshot.comboTier }
          : { ...pose, kind: 'miss', reactionMs: null, comboAfter: 0, comboTier: 'none' };
        renderer.current?.onFeedback(event);
        keyboard.current?.onFeedback(event);
        handGuide.current?.onFeedback(event);
      }
      renderer.current?.render(frame);
      keyboard.current?.render(frame);
      handGuide.current?.render(frame);
      hud.current?.render(snapshot);
      previousStep = step;
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [stageActive, phase, demo, stages]);
  const beat =
    prefs.lastStage === 6 && prefs.lastStageSpeed === 'fast'
      ? STAGE_6_FAST_BEAT_MS
      : STAGE_SPEED_PARAMS[prefs.lastStageSpeed].beatMs;
  return (
    <DeviceGate theme={prefs.theme} onRequestPause={pause} onStageActiveChange={setStageActive}>
      <div
        className="kf-shell"
        onPointerDown={(event) => {
          const label =
            event.target instanceof Element
              ? event.target.closest('header button')?.getAttribute('aria-label')
              : null;
          if ((open || guideOpen) && (label === copy.ledger || label === copy.postureGuide)) {
            event.stopPropagation();
          }
        }}
      >
        <TopBar
          phase={phase}
          resolvedOs={os}
          ledger={ledger}
          health={health}
          audioAvailable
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
          onOpenGuide={toggleGuide}
          onToggleMute={() => preference({ muted: !prefs.muted })}
          onSetTheme={(v) => preference({ theme: v })}
          onOpenLedger={showLedger}
        />
        <StageLayout unitPx={u}>
          <KeyboardView ref={keyboard} resolvedOs={os} pool={pool} phase={phase} input={input} />
          <HandGuideOverlay
            ref={handGuide}
            enabled={prefs.showFingerGuide}
            isFullBlind={isFullBlind}
            phase={phase}
          />
          <Runway ref={renderer} resolvedOs={os} />
          <ReadyPrompt
            visible={phase === 'ready'}
            title={title}
            resolvedOs={os}
            pool={pool}
            heldHoming={input.heldHoming}
            summary={
              stages
                ? copy.stageSummary(Math.round((60 * beat) / 1000 + 3))
                : n === 10
                  ? copy.blindSummary
                  : copy.speedSummary
            }
          />
          {phase === 'playing' && <Hud ref={hud} title={title} />}
          {phase === 'paused' && !guideOpen && (
            <PauseOverlay heldHoming={input.heldHoming} onAbortRound={() => setPhase('ready')} />
          )}
          {phase === 'finished' && !guideOpen && (
            <ResultSheet
              heatmap={heatmap}
              checkIns={checkIns}
              roundResult={result}
              health={health}
              onOpenLedger={showLedger}
              onRestart={() => setPhase('ready')}
              onNext={() =>
                preference(
                  stages ? { lastStage: (n + 1) as StageId } : { lastSpeedLevel: (n + 1) as SpeedLevel },
                  true,
                )
              }
            />
          )}
          <PostureGuideModal
            open={guideOpen}
            phase={phase}
            heldHoming={input.heldHoming}
            onClose={() => setGuideOpen(false)}
          />
          <div className="kf-footer">{copy.footer}</div>
        </StageLayout>
        <LiveStatus phase={phase} result={result} />
        <LedgerPanel
          open={open}
          phase={phase}
          ledger={ledger}
          health={health}
          heatmap={heatmap}
          checkIns={checkIns}
          onCloseLedger={() => setOpen(false)}
          onDismissRecoveredNotice={ignore}
          onResetProgress={() => setLedger({ ...initialLedger, preferences: prefs })}
          onSetTheme={(v) => preference({ theme: v })}
          onSetOsMode={(v) => preference({ osMode: v })}
        />
        <details className="kf-preview">
          <summary>{copy.preview}</summary>
          <label>
            {copy.demoPhase}
            <select
              value={phase}
              onChange={(e) => {
                setOpen(false);
                setPhase(e.target.value as GamePhase);
              }}
            >
              {Object.entries(copy.phases).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            {copy.unit}
            <select value={u ?? ''} onChange={(e) => setU(Number(e.target.value) || undefined)}>
              <option value="">{copy.autoUnit}</option>
              {[36, 50, 56].map((v) => (
                <option key={v} value={v}>
                  {v}px
                </option>
              ))}
            </select>
          </label>
          <KfButton
            onClick={() => {
              setDemo(demo === 'crowd' ? 'sequence' : 'crowd');
              setPhase('playing');
            }}
          >
            {demo === 'crowd' ? copy.sequence : copy.crowd}
          </KfButton>
        </details>
      </div>
    </DeviceGate>
  );
}
createRoot(document.getElementById('root')!).render(<Preview />);
