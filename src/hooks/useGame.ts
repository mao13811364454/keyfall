import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FeedbackEvent, GamePhase, UserPreferences } from '../contracts';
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
    speedIncludeCommaPeriod: p.speedIncludeCommaPeriod,
    speedIncludeSpace: p.speedIncludeSpace,
  };
}

export function useGame(prefs: UserPreferences, onRecordRound: GameEngineOptions['onRecordRound']) {
  const runway = useRef<RunwayRenderer>(null);
  const keyboard = useRef<KeyboardController>(null);
  const hud = useRef<HudController>(null);
  const active = useRef(true);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<GamePhase>('ready');
  const [audioAvailable, setAudioAvailable] = useState(() => soundEngine.isAvailable());
  const [engine] = useState(() => {
    let combo = 0;
    function feedback(event: FeedbackEvent) {
      runway.current?.onFeedback(event);
      keyboard.current?.onFeedback(event);
      if (event.type === 'wrongKey' || event.kind === 'miss') {
        combo = 0;
        soundEngine.playSoftMiss();
      } else {
        combo++;
        if (event.kind === 'perfect') soundEngine.playPerfect(combo);
        else soundEngine.playGood();
      }
    }
    return new GameEngine(roundConfig(prefs), {
      onRecordRound,
      onFeedback: feedback,
      onBlindCue: () => soundEngine.playBlindCue(),
      onStart() {
        combo = 0;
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
    if (previousPhase.current !== engine.phase) {
      previousPhase.current = engine.phase;
      setPhase(engine.phase);
    }
    if (engine.phase === 'paused' || engine.phase === 'ready') {
      setHeld((prev) =>
        prev.size === input.heldHoming.size && [...prev].every((k) => input.heldHoming.has(k))
          ? prev
          : input.heldHoming,
      );
    }
  }, [engine]);
  const pause = useCallback(() => {
    engine.pause();
    syncInput();
  }, [engine, syncInput]);
  function setStageActive(value: boolean) {
    active.current = value;
    engine.setStageActive(value);
    if (!value) setOpen(false);
    syncInput();
  }
  useKeyboard(engine, active, open, syncInput, pause);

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
    syncInput();
  }
  function toggleLedger() {
    if (!open) pause();
    setOpen(!open);
  }
  return {
    phase,
    heldHoming,
    result: engine.result,
    audioAvailable: audioAvailable && soundEngine.isAvailable(),
    attachRunway,
    keyboard,
    hud,
    pause,
    setStageActive,
    configure,
    restart,
    open,
    toggleLedger,
    closeLedger: () => setOpen(false),
  };
}
