import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  FINISHED_RESTART_COOLDOWN_MS, LEDGER_STORAGE_KEY,
  type ActivePanel, type GamePhase, type RunwayFrame, type UserPreferences,
} from '../../contracts';
import { GameEngine, generateChart } from '../../engine';
import { loadLedger } from '../../storage';
import { createKeyboardController } from '../../ui/components/keyboardController';
import { useDeviceGate } from '../../ui/device/useDeviceGate';
import { useGame } from '../useGame';
import { useKeyboard } from '../useKeyboard';
import { useLedger } from '../useLedger';

let now: number;
let nextFrameId: number;
const frames = new Map<number, FrameRequestCallback>();

beforeEach(() => {
  now = 0;
  nextFrameId = 0;
  frames.clear();
  const iframe = document.createElement('iframe');
  document.body.append(iframe);
  const storage = iframe.contentWindow!.localStorage;
  storage.clear();
  vi.stubGlobal('localStorage', storage);
  iframe.remove();
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 522);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(Math, 'random').mockReturnValue(0);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextFrameId, callback);
    return nextFrameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function frameAt(time: number) {
  now = time;
  act(() => {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach((callback) => callback(time));
  });
}

function keyDown(code: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...init });
  act(() => document.activeElement?.dispatchEvent(event));
  return event;
}

function keyUp(code: string, init: KeyboardEventInit = {}) {
  act(() => document.body.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true, ...init })));
}

function home() {
  keyDown('KeyF');
  keyDown('KeyJ');
  keyUp('KeyF');
  keyUp('KeyJ');
}

function focusButton() {
  const button = document.createElement('button');
  document.body.append(button);
  button.focus();
  expect(document.activeElement).toBe(button);
  return button;
}

function mountGame(preferences: Partial<UserPreferences> = {}) {
  const onMarkGuideSeen = vi.fn();
  const { result } = renderHook(() => {
    const ledger = useLedger();
    const game = useGame({ ...ledger.ledger.preferences, ...preferences }, ledger.record, {
      totalRounds: ledger.ledger.totalRounds,
      loadedFrom: ledger.health.loadedFrom,
      initialRecovered: ledger.initialRecovered,
      onMarkGuideSeen: () => {
        onMarkGuideSeen();
        ledger.updatePreferences({ fingerGuideSeen: true });
      },
    });
    const device = useDeviceGate({ onRequestPause: game.pause, onStageActiveChange: game.setStageActive });
    return { game, ledger, device };
  });
  return { result, onMarkGuideSeen };
}

function observeHandGuide() {
  const trace: (RunwayFrame | GamePhase)[] = [];
  const controller = {
    render: (frame: RunwayFrame) => trace.push(frame),
    setPhase: (phase: GamePhase) => trace.push(phase),
    setFullBlind: vi.fn(),
    onFeedback: vi.fn(),
  };
  return { trace, controller };
}

it('lets the browser handle focused controls and uses IME F+J to close the guide and start immediately', () => {
  const { result, onMarkGuideSeen } = mountGame();
  expect(result.current.game.guideOpen).toBe(true);
  const button = focusButton();
  for (const code of ['Tab', 'Enter', 'Space', 'ArrowLeft', 'Escape']) {
    expect(keyDown(code, { key: 'Process', isComposing: true }).defaultPrevented).toBe(false);
    expect(result.current.game.phase).toBe('ready');
    expect(result.current.game.guideOpen).toBe(true);
  }
  expect(onMarkGuideSeen).not.toHaveBeenCalled();

  keyDown('KeyF', { key: 'Process', isComposing: true });
  expect([...result.current.game.heldHoming]).toEqual(['KeyF']);
  act(() => {
    button.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', key: 'Process', isComposing: true, bubbles: true }));
    expect(document.activeElement).not.toBe(button);
    expect(loadLedger().ledger.preferences.fingerGuideSeen).toBe(true);
  });
  expect(result.current.game.phase).toBe('playing');
  expect(result.current.game.guideOpen).toBe(false);
  expect(onMarkGuideSeen).toHaveBeenCalledTimes(1);
});

it('keeps guide input limited to fresh F/J and releases held keys through blur and panel changes', () => {
  const { result } = mountGame();
  const root = document.createElement('div');
  for (const code of ['KeyA', 'Space', 'ShiftLeft', 'KeyF', 'KeyJ']) {
    const key = document.createElement('div');
    key.dataset.code = code;
    root.append(key);
  }
  result.current.game.keyboard.current = createKeyboardController(root);

  for (const code of ['KeyA', 'Space', 'ShiftLeft']) expect(keyDown(code).defaultPrevented).toBe(false);
  keyDown('KeyF', { ctrlKey: true });
  keyDown('KeyF', { repeat: true });
  expect(root.querySelector('[data-pressed]')).toBeNull();
  expect(result.current.game.heldHoming.size).toBe(0);
  keyDown('KeyF');
  expect([...result.current.game.heldHoming]).toEqual(['KeyF']);
  act(() => window.dispatchEvent(new Event('blur')));
  keyDown('KeyF', { repeat: true });
  keyDown('KeyJ');
  expect(result.current.game.phase).toBe('ready');
  expect([...result.current.game.heldHoming]).toEqual(['KeyJ']);
  act(() => result.current.game.toggleLedger());
  expect(result.current.game.open).toBe(true);
  expect(result.current.game.guideOpen).toBe(false);
  keyUp('KeyJ', { metaKey: true });
  expect(result.current.game.heldHoming.size).toBe(0);
  act(() => result.current.game.toggleGuide());
  expect(result.current.game.open).toBe(false);
  expect(result.current.game.guideOpen).toBe(true);
  keyDown('KeyF');
  expect(result.current.game.phase).toBe('ready');
  keyUp('KeyF');
  expect(result.current.game.heldHoming.size).toBe(0);
});

it('leaves focused IME Escape to the open panel and pauses the stage when no panel owns it', () => {
  const engine = new GameEngine({
    mode: 'stages', stage: 1, stageSpeed: 'medium', speedLevel: 1,
    speedIncludePunctuation: false, speedIncludeSpace: false,
  });
  const active = { current: true };
  const panel: { current: ActivePanel } = { current: 'none' };
  renderHook(() => useKeyboard(engine, active, panel, () => {}, () => engine.pause()));
  keyDown('KeyF');
  expect(engine.liveInput.heldHoming.has('KeyF')).toBe(true);
  panel.current = 'ledger';
  keyUp('KeyF', { metaKey: true });
  expect(engine.liveInput.heldHoming.has('KeyF')).toBe(false);
  panel.current = 'none';
  home();
  expect(engine.phase).toBe('playing');
  focusButton();
  panel.current = 'guide';
  expect(keyDown('Escape', { key: 'Process', isComposing: true }).defaultPrevented).toBe(false);
  expect(engine.phase).toBe('playing');
  panel.current = 'none';
  keyDown('Escape', { key: 'Process', isComposing: true });
  expect(engine.phase).toBe('paused');
});

it.each(['pause', 'stage deactivation'] as const)('renders the synchronous frozen blind frame on %s between animation frames', (action) => {
  const { result } = mountGame();
  const { trace, controller } = observeHandGuide();
  act(() => result.current.game.attachHandGuide(controller));
  home();
  const config = { mode: 'stages', stage: 1, stageSpeed: 'medium', speedLevel: 1, speedIncludePunctuation: false, speedIncludeSpace: false } as const;
  const firstBlind = generateChart(config).notes[45]!;
  expect(firstBlind).toMatchObject({ id: '45', isBlind: true });
  frameAt(firstBlind.spawnTimeMs - 1);
  expect(trace.at(-1)).toMatchObject({ hud: { blindPhase: 'none' } });
  expect((trace.at(-1) as RunwayFrame).notes.some((note) => note.isBlind)).toBe(false);

  now = firstBlind.spawnTimeMs;
  act(() => {
    if (action === 'pause') result.current.game.pause();
    else result.current.game.setStageActive(false);
    expect(trace.at(-2)).toMatchObject({
      nowMs: now,
      notes: expect.arrayContaining([expect.objectContaining({ id: '45', isBlind: true, status: 'pending' })]),
      hud: { blindPhase: 'none' },
    });
    expect(trace.at(-1)).toBe('paused');
  });
  expect(result.current.game.phase).toBe('paused');

  act(() => result.current.game.attachHandGuide(null));
  now += 1000;
  const remount = observeHandGuide();
  act(() => result.current.game.attachHandGuide(remount.controller));
  expect(remount.controller.setFullBlind).toHaveBeenLastCalledWith(false);
  expect(remount.trace).toEqual(['paused', trace.at(-2)]);
});

it('synchronizes full-blind mode on configure and controller attachment', () => {
  const { result } = mountGame({ fingerGuideSeen: true });
  const { ledger } = result.current.ledger;
  const first = observeHandGuide();
  act(() => result.current.game.attachHandGuide(first.controller));
  act(() => result.current.game.configure({ ...ledger.preferences, lastMode: 'speed', lastSpeedLevel: 10 }));
  expect(first.controller.setFullBlind).toHaveBeenLastCalledWith(true);
  const remount = observeHandGuide();
  act(() => {
    result.current.game.attachHandGuide(null);
    result.current.game.attachHandGuide(remount.controller);
  });
  expect(remount.controller.setFullBlind).toHaveBeenLastCalledWith(true);
  expect(remount.trace).toEqual(['ready', expect.objectContaining({ hud: expect.objectContaining({ blindPhase: 'full' }) })]);
});

it('pauses on opening the guide in a round and blocks F+J until the guide closes', () => {
  const { result } = mountGame();
  home();
  act(() => result.current.game.toggleGuide());
  expect(result.current.game.phase).toBe('paused');
  expect(result.current.game.guideOpen).toBe(true);
  home();
  expect(result.current.game.phase).toBe('paused');
  expect(result.current.game.heldHoming.size).toBe(0);
  act(() => result.current.game.closeGuide());
  expect(result.current.game.phase).toBe('paused');
  home();
  expect(result.current.game.phase).toBe('playing');
});

it('keeps the finished result through a guide visit beyond restart cooldown and blurs on the next start', () => {
  const { result } = mountGame();
  home();
  frameAt(150_000);
  expect(result.current.game.phase).toBe('finished');
  const finished = result.current.game.result;
  expect(finished).not.toBeNull();
  act(() => result.current.game.toggleGuide());
  now += FINISHED_RESTART_COOLDOWN_MS + 1;
  home();
  expect(result.current.game.phase).toBe('finished');
  expect(result.current.game.result).toBe(finished);
  act(() => result.current.game.closeGuide());
  expect(result.current.game.result).toBe(finished);
  const button = focusButton();
  home();
  expect(document.activeElement).not.toBe(button);
  expect(result.current.game.phase).toBe('playing');
});

it.each([
  ['ready', 3, 'Space'], ['paused', 5, 'Enter'],
] as const)('clears a focused button before %s homing returns, then judges %s-stage input %s', (phase, stage, code) => {
  const { result } = mountGame({ lastStage: stage });
  const { controller } = observeHandGuide();
  act(() => result.current.game.attachHandGuide(controller));
  if (phase === 'paused') {
    home();
    act(() => result.current.game.toggleGuide());
    act(() => result.current.game.closeGuide());
    expect(result.current.game.phase).toBe('paused');
  }
  const button = focusButton();
  const click = vi.fn();
  button.addEventListener('click', click);
  keyDown('KeyF');
  act(() => {
    button.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', bubbles: true }));
    expect(document.activeElement).toBe(document.body);
  });
  keyUp('KeyF');
  keyUp('KeyJ');
  expect(result.current.game.phase).toBe('playing');

  const chart = generateChart({
    mode: 'stages', stage, stageSpeed: 'medium', speedLevel: 1, speedIncludePunctuation: false, speedIncludeSpace: false,
  });
  const target = chart.notes.find((note) => note.code === code)!;
  const prior = chart.notes[chart.notes.indexOf(target) - 1];
  now = Math.max(target.spawnTimeMs, prior?.hitTimeMs ?? 0);
  expect(now).toBeLessThan(target.hitTimeMs);
  expect(keyDown(code).defaultPrevented).toBe(true);
  expect(controller.onFeedback).toHaveBeenCalledWith(expect.objectContaining({
    type: 'judgment', kind: 'hit', noteId: target.id, code,
  }));
  expect(click).not.toHaveBeenCalled();
});

it('reopens across the actual 522 → 521 → 522 height gate without writing, until the user switches panels', () => {
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 522);
  const write = vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem');
  const { result, onMarkGuideSeen } = mountGame();
  function resize(height: number) {
    vi.stubGlobal('innerHeight', height);
    act(() => window.dispatchEvent(new Event('resize')));
  }
  expect(result.current.game.guideOpen).toBe(true);
  expect(write).not.toHaveBeenCalled();
  resize(521);
  expect(result.current.device.reason).toBe('height');
  expect(result.current.game.guideOpen).toBe(false);
  expect(write).not.toHaveBeenCalled();
  resize(522);
  expect(result.current.device.reason).toBeNull();
  expect(result.current.game.guideOpen).toBe(true);
  expect(write).not.toHaveBeenCalled();
  act(() => result.current.game.toggleLedger());
  expect(result.current.game.guideOpen).toBe(false);
  expect(result.current.game.open).toBe(true);
  expect(onMarkGuideSeen).toHaveBeenCalledTimes(1);
  expect(write).toHaveBeenCalledTimes(1);
  expect(loadLedger().ledger.preferences.fingerGuideSeen).toBe(true);
  resize(521);
  resize(522);
  expect(result.current.game.open).toBe(false);
  expect(result.current.game.guideOpen).toBe(false);
  expect(write).toHaveBeenCalledTimes(1);
});

it('waits for stage activation before showing the guide on a short viewport', () => {
  vi.stubGlobal('innerHeight', 521);
  const { result, onMarkGuideSeen } = mountGame();
  expect(result.current.device.reason).toBe('height');
  expect(result.current.game.guideOpen).toBe(false);
  home();
  expect(result.current.game.phase).toBe('ready');
  vi.stubGlobal('innerHeight', 522);
  act(() => window.dispatchEvent(new Event('resize')));
  expect(result.current.game.guideOpen).toBe(true);
  expect(onMarkGuideSeen).not.toHaveBeenCalled();
});

it.each(['record', 'clearProgress'] as const)('protects recovered storage after dismiss until %s deliberately writes', (action) => {
  const damaged = '{"preferences":';
  localStorage.setItem(LEDGER_STORAGE_KEY, damaged);
  const write = vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem');
  const { result, onMarkGuideSeen } = mountGame();
  expect(result.current.ledger.health.loadedFrom).toBe('recovered');
  expect(result.current.ledger.initialRecovered).toBe(true);
  expect(result.current.game.guideOpen).toBe(false);
  act(() => result.current.ledger.dismissRecovered());
  expect(result.current.ledger.health.loadedFrom).toBe('empty');
  expect(result.current.ledger.initialRecovered).toBe(true);
  expect(result.current.game.guideOpen).toBe(false);
  act(() => result.current.game.toggleGuide());
  expect(result.current.game.guideOpen).toBe(true);
  act(() => result.current.game.closeGuide());
  expect(result.current.game.guideOpen).toBe(false);
  expect(onMarkGuideSeen).not.toHaveBeenCalled();
  act(() => result.current.game.toggleGuide());
  home();
  expect(result.current.game.phase).toBe('playing');
  expect(result.current.game.guideOpen).toBe(false);
  expect(onMarkGuideSeen).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBe(damaged);

  if (action === 'record') {
    frameAt(150_000);
    expect(result.current.game.phase).toBe('finished');
    expect(loadLedger().ledger.totalRounds).toBe(1);
  } else {
    act(() => result.current.ledger.clearProgress());
    expect(loadLedger().ledger.totalRounds).toBe(0);
  }
  expect(result.current.ledger.initialRecovered).toBe(false);
  expect(write).toHaveBeenCalledTimes(1);
});

it.each(['openAbout', 'toggleAbout'] as const)('%s pauses a round and blocks input until the panel closes', (open) => {
  const { result } = mountGame();
  const { controller } = observeHandGuide();
  act(() => result.current.game.attachHandGuide(controller));
  home();
  expect(result.current.game.phase).toBe('playing');
  act(() => {
    result.current.game[open]();
    result.current.game.openAbout();
  });
  expect(result.current.game.phase).toBe('paused');
  expect(result.current.game.aboutOpen).toBe(true);
  frameAt(150_000);
  expect(keyDown('Space').defaultPrevented).toBe(false);
  keyDown('KeyA');
  home();
  expect(controller.onFeedback).not.toHaveBeenCalled();
  expect(result.current.game.phase).toBe('paused');
  expect(result.current.game.heldHoming.size).toBe(0);
  act(() => result.current.game.toggleAbout());
  expect(result.current.game.aboutOpen).toBe(false);
  expect(result.current.game.phase).toBe('paused');
  home();
  expect(result.current.game.phase).toBe('playing');
});

it('retains the same finished result while about blocks restart beyond cooldown', () => {
  const { result } = mountGame();
  home();
  frameAt(150_000);
  const finished = result.current.game.result;
  expect(finished).not.toBeNull();
  act(() => result.current.game.openAbout());
  now += FINISHED_RESTART_COOLDOWN_MS + 1;
  home();
  expect(result.current.game.phase).toBe('finished');
  expect(result.current.game.result).toBe(finished);
  act(() => result.current.game.closeAbout());
  expect(result.current.game.aboutOpen).toBe(false);
  expect(result.current.game.result).toBe(finished);
  focusButton();
  keyDown('KeyF');
  keyDown('KeyJ');
  expect(document.activeElement).toBe(document.body);
  expect(result.current.game.phase).toBe('playing');
});

it('switches the initial guide to about, marks it seen once and returns to ready on close', () => {
  const write = vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem');
  const { result, onMarkGuideSeen } = mountGame();
  expect(result.current.game.guideOpen).toBe(true);
  act(() => {
    result.current.game.openAbout();
    result.current.game.openAbout();
  });
  expect(result.current.game.guideOpen).toBe(false);
  expect(result.current.game.aboutOpen).toBe(true);
  home();
  expect(result.current.game.phase).toBe('ready');
  expect(result.current.game.heldHoming.size).toBe(0);
  act(() => {
    result.current.game.closeAbout();
    result.current.game.closeAbout();
  });
  expect(result.current.game.aboutOpen).toBe(false);
  expect(result.current.game.guideOpen).toBe(false);
  expect(result.current.game.phase).toBe('ready');
  expect(onMarkGuideSeen).toHaveBeenCalledTimes(1);
  expect(write).toHaveBeenCalledTimes(1);
  expect(loadLedger().ledger.preferences.fingerGuideSeen).toBe(true);
});

it('preserves damaged storage through manual guide and about even after recovery is acknowledged', () => {
  const damaged = '{"preferences":';
  localStorage.setItem(LEDGER_STORAGE_KEY, damaged);
  const write = vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem');
  const { result, onMarkGuideSeen } = mountGame();
  expect(result.current.game.guideOpen).toBe(false);
  act(() => result.current.ledger.dismissRecovered());
  act(() => result.current.game.toggleGuide());
  expect(result.current.game.guideOpen).toBe(true);
  act(() => result.current.game.openAbout());
  expect(result.current.game.guideOpen).toBe(false);
  expect(result.current.game.aboutOpen).toBe(true);
  act(() => result.current.game.closeAbout());
  expect(result.current.game.aboutOpen).toBe(false);
  expect(result.current.game.guideOpen).toBe(false);
  expect(result.current.game.phase).toBe('ready');
  expect(onMarkGuideSeen).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBe(damaged);
});

it('replaces the ledger with about and clears about when height falls below 522', () => {
  const { result } = mountGame();
  act(() => result.current.game.toggleLedger());
  expect(result.current.game.open).toBe(true);
  act(() => result.current.game.closeAbout());
  expect(result.current.game.open).toBe(true);
  act(() => result.current.game.openAbout());
  expect(result.current.game.aboutOpen).toBe(true);
  expect(result.current.game.open).toBe(false);
  vi.stubGlobal('innerHeight', 521);
  act(() => window.dispatchEvent(new Event('resize')));
  expect(result.current.device.reason).toBe('height');
  expect(result.current.game.aboutOpen).toBe(false);
  vi.stubGlobal('innerHeight', 522);
  act(() => window.dispatchEvent(new Event('resize')));
  expect(result.current.device.reason).toBeNull();
  expect(result.current.game.aboutOpen).toBe(false);
  expect(result.current.game.open).toBe(false);
});
