import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ActivePanel, FeedbackEvent, GamePhase, HandGuideController, LedgerHealth, UserPreferences } from '../contracts';
import { GameEngine, type GameEngineOptions } from '../engine';
import { soundEngine } from '../audio';
import type { HudController, KeyboardController, RunwayRenderer } from '../ui';
import { useKeyboard } from './useKeyboard';

function roundConfig(p: UserPreferences) {
  return {
    mode: p.lastMode,
    stage: p.lastStage,
    stageSpeed: p.lastStageSpeed,
    speedLevel: p.lastSpeedLevel,
    speedIncludePunctuation: p.speedIncludePunctuation,
    speedIncludeSpace: p.speedIncludeSpace,
  };
}

export interface UseGameGuideOptions {
  totalRounds: number;
  loadedFrom: LedgerHealth['loadedFrom'];
  initialRecovered: boolean;
  onMarkGuideSeen: () => void;
}

function isFullBlind(prefs: UserPreferences) {
  return prefs.lastMode === 'speed' && prefs.lastSpeedLevel === 10;
}

export function useGame(
  prefs: UserPreferences,
  onRecordRound: GameEngineOptions['onRecordRound'],
  guide?: UseGameGuideOptions,
) {
  const runway = useRef<RunwayRenderer>(null);
  const keyboard = useRef<KeyboardController>(null);
  const hud = useRef<HudController>(null);
  const handGuide = useRef<HandGuideController>(null);
  const fullBlind = useRef(isFullBlind(prefs));
  const active = useRef(true);
  const [stageActive, setStageActiveState] = useState(true);
  // Native input reads the panel immediately, before React commits the overlay change.
  const panel = useRef<ActivePanel>('none');
  const [activePanel, setActivePanel] = useState<ActivePanel>('none');
  const autoGuideDismissed = useRef(false);
  const recoveredProtected = guide?.initialRecovered || guide?.loadedFrom === 'recovered';
  const markGuideSeen = !recoveredProtected && !prefs.fingerGuideSeen ? guide?.onMarkGuideSeen : undefined;
  const markGuideSeenRef = useRef(markGuideSeen);
  useLayoutEffect(() => { markGuideSeenRef.current = markGuideSeen; }, [markGuideSeen]);
  const setPanel = useCallback((next: ActivePanel) => {
    panel.current = next;
    setActivePanel(next);
  }, []);
  const dismissGuide = useCallback((next: ActivePanel = 'none') => {
    if (panel.current !== 'guide') return;
    autoGuideDismissed.current = true;
    setPanel(next);
    markGuideSeenRef.current?.();
  }, [setPanel]);
  const showAutoGuide = guide?.totalRounds === 0 && !recoveredProtected && !prefs.fingerGuideSeen;
  useLayoutEffect(() => {
    if (stageActive && active.current && showAutoGuide && !autoGuideDismissed.current && panel.current === 'none') {
      setPanel('guide');
    }
  }, [stageActive, showAutoGuide, activePanel, setPanel]);

  const [phase, setPhase] = useState<GamePhase>('ready');
  const [audioAvailable, setAudioAvailable] = useState(() => soundEngine.isAvailable());
  const [engine] = useState(() => {
    function feedback(event: FeedbackEvent) {
      runway.current?.onFeedback(event);
      keyboard.current?.onFeedback(event);
      handGuide.current?.onFeedback(event);
      if (event.type === 'wrongKey' || event.kind === 'miss') {
        soundEngine.playSoftMiss();
      } else soundEngine.playHit(event.comboAfter);
    }
    return new GameEngine(roundConfig(prefs), {
      onRecordRound,
      onFeedback: feedback,
      onBlindCue: () => soundEngine.playBlindCue(),
      onStart() {
        soundEngine.playStart();
      },
      onFinish() {
        soundEngine.playFinish();
      },
    });
  });
  const attachRunway = useCallback(
    (controller: RunwayRenderer | null) => {
      runway.current = controller;
      if (controller && engine.phase === 'paused') controller.render(engine.frame());
    },
    [engine],
  );
  const [heldHoming, setHeld] = useState(() => engine.liveInput.heldHoming);
  const previousPhase = useRef(engine.phase);
  const syncInput = useCallback(() => {
    const input = engine.liveInput;
    keyboard.current?.setInput(input);
    const next = engine.phase;
    const previous = previousPhase.current;
    if (previous !== next) {
      previousPhase.current = next;
      if (next === 'playing') {
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && focused !== document.body) focused.blur();
        if (previous === 'ready') dismissGuide();
      }
      // The frozen clock may include a blind note that entered after the last animation frame.
      if (next === 'paused') handGuide.current?.render(engine.frame());
      handGuide.current?.setPhase(next);
      setPhase(next);
    }
    if (next === 'paused' || next === 'ready') {
      setHeld((prev) =>
        prev.size === input.heldHoming.size && [...prev].every((k) => input.heldHoming.has(k))
          ? prev
          : input.heldHoming,
      );
    }
  }, [engine, dismissGuide]);
  const attachHandGuide = useCallback((controller: HandGuideController | null) => {
    handGuide.current = controller;
    if (!controller) return;
    controller.setFullBlind(fullBlind.current);
    controller.setPhase(engine.phase);
    controller.render(engine.frame());
    if (engine.phase !== previousPhase.current) syncInput();
  }, [engine, syncInput]);
  const pause = useCallback(() => {
    engine.pause();
    syncInput();
  }, [engine, syncInput]);
  const setStageActive = useCallback((value: boolean) => {
    active.current = value;
    setStageActiveState(value);
    engine.setStageActive(value);
    if (!value) setPanel('none');
    syncInput();
  }, [engine, setPanel, syncInput]);
  useKeyboard(engine, active, panel, syncInput, pause);

  useLayoutEffect(() => {
    soundEngine.setMuted(prefs.muted);
  }, [prefs.muted]);
  useEffect(() => {
    let mounted = true;
    function remove() {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    }
    function unlock() {
      remove();
      void soundEngine.unlock().then(() => {
        if (mounted) setAudioAvailable(soundEngine.isAvailable());
      });
    }
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    return () => {
      mounted = false;
      remove();
    };
  }, []);

  useLayoutEffect(() => {
    if (phase !== 'playing') return;
    let id: number;
    function tick(now: number) {
      if (engine.phase !== 'playing') return;
      const frame = engine.frame(now);
      runway.current?.render(frame);
      keyboard.current?.render(frame);
      hud.current?.render(frame.hud);
      handGuide.current?.render(frame);
      if (engine.phase === 'playing') id = requestAnimationFrame(tick);
      else syncInput();
    }
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [engine, phase, syncInput]);

  function restart() {
    engine.abortRound();
    syncInput();
  }
  function configure(p: UserPreferences) {
    engine.setConfig(roundConfig(p));
    fullBlind.current = isFullBlind(p);
    handGuide.current?.setFullBlind(fullBlind.current);
    syncInput();
  }
  function toggleLedger() {
    if (panel.current === 'ledger') setPanel('none');
    else {
      pause();
      if (panel.current === 'guide') dismissGuide('ledger');
      else setPanel('ledger');
    }
  }
  function closeGuide() {
    dismissGuide();
  }
  function toggleGuide() {
    if (panel.current === 'guide') closeGuide();
    else {
      pause();
      setPanel('guide');
    }
  }
  function openAbout() {
    if (panel.current === 'about') return;
    pause();
    if (panel.current === 'guide') dismissGuide('about');
    else setPanel('about');
  }
  function closeAbout() {
    if (panel.current === 'about') setPanel('none');
  }
  function toggleAbout() {
    if (panel.current === 'about') closeAbout();
    else openAbout();
  }
  return {
    phase,
    heldHoming,
    result: engine.result,
    audioAvailable: audioAvailable && soundEngine.isAvailable(),
    attachRunway,
    keyboard,
    hud,
    handGuide,
    attachHandGuide,
    pause,
    setStageActive,
    configure,
    restart,
    open: activePanel === 'ledger',
    toggleLedger,
    closeLedger: () => { if (panel.current === 'ledger') setPanel('none'); },
    guideOpen: activePanel === 'guide',
    toggleGuide,
    closeGuide,
    dismissGuide: closeGuide,
    aboutOpen: activePanel === 'about',
    openAbout,
    closeAbout,
    toggleAbout,
  };
}
