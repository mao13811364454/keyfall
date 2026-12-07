import { expect, it } from 'vitest';
import { getRowTopYU, type FeedbackEvent } from '../../contracts';
import { generateChart } from '../chartGenerator';
import { GameEngine } from '../gameEngine';
import { config, fixture, running, start, tap } from './fixtures';

it('aligns row positions and blind opacity, freezes frame history and never highlights a blind note', () => {
  for (const code of ['Digit1', 'KeyT', 'KeyA', 'KeyM', 'Space']) {
    const chart = fixture([code], true);
    const engine = running(chart);
    const n = chart.notes[0]!;
    for (const [p, opacity] of [[0, 1], [.35, 1], [.425, .5], [.5, 0], [1, 0]] as const) {
      const f = engine.frame(n.spawnTimeMs + p * n.travelDurationMs);
      expect(f.primaryTargetNoteId).toBeNull();
      expect(f.notes[0]!.opacity).toBeCloseTo(opacity, 10);
      expect(f.notes[0]!.yU).toBeCloseTo(-1 + p * (getRowTopYU(n.row) + 1), 10);
      for (const part of [f, f.notes, f.notes[0], f.hud]) expect(Object.isFrozen(part)).toBe(true);
      if (code === 'Space' && p === .5) {
        expect(f.notes[0]!.yU + 1).toBeCloseTo(5.64, 10);
        expect(f.notes[0]!.yU + 1).toBeLessThan(5.68);
      }
    }
  }
});

it('signals tail on note 46 entering, once; selects only the earliest visible target', () => {
  const chart = generateChart(config, 2);
  let cues = 0;
  const engine = running(chart, { onBlindCue: () => { cues++; } });
  const first = chart.notes[0]!;
  expect(engine.frame(first.hitTimeMs).primaryTargetNoteId).toBe(first.id);
  const spawn = chart.notes[45]!.spawnTimeMs;
  expect(engine.frame(spawn - 0.01).hud.blindPhase).toBe('none');
  expect(engine.frame(spawn).hud.blindPhase).toBe('tail');
  engine.frame(spawn + 20);
  expect(cues).toBe(1);
});

it.each([1, 4, 10] as const)('keeps a fixed clock and KPM for all last-note outcomes at Lv%i', lv => {
  const cfg = { ...config, mode: 'speed' as const, speedLevel: lv };
  const chart = generateChart(cfg, 8);
  const end = chart.roundEndMs!;
  if (lv === 1) expect([chart.leadInMs, end]).toEqual([4534, 64534]);
  for (const offset of [-100, 190, null]) {
    const events: FeedbackEvent[] = [];
    const engine = running(chart, { onFeedback: e => events.push(e) }, cfg);
    for (const t of [0, Math.floor(chart.leadInMs / 2), chart.leadInMs]) {
      expect(engine.frame(t).hud).toMatchObject({ remainingMs: 60_000, progress: 0, blindPhase: lv === 10 ? 'full' : 'none' });
    }
    const last = chart.notes.at(-1)!;
    for (const note of chart.notes.slice(0, -1)) {
      tap(engine, note.code, note.hitTimeMs);
      if (note.hitTimeMs <= chart.leadInMs + 30000 && note.hitTimeMs + SPEED_BEAT[lv] > chart.leadInMs + 30000) {
        expect(engine.frame(chart.leadInMs + 30000).hud).toMatchObject({ remainingMs: 30000, progress: .5 });
      }
    }
    if (offset !== null) tap(engine, last.code, last.hitTimeMs + offset);
    expect(engine.frame(end - .5).hud.remainingMs).toBe(1);
    expect(engine.phase).toBe('playing');
    expect(engine.frame(end).hud).toMatchObject({ remainingMs: 0, progress: 1 });
    expect(engine.phase).toBe('finished');
    expect(events.at(-1)).toMatchObject({ type: 'judgment', kind: offset === null ? 'miss' : 'good', noteId: last.id, deltaMs: offset });
    expect(engine.result?.kpm).toBe(chart.notes.length - Number(offset === null));
    expect(engine.frame(end + 100).nowMs).toBe(end);
  }
});
const SPEED_BEAT = { 1: 1400, 4: 880, 10: 620 };

it('accepts a same-frame +190ms input at the speed deadline before sweeping pending notes', () => {
  const cfg = { ...config, mode: 'speed' as const };
  const chart = fixture(['KeyA', 'KeyK'], false, 59810);
  chart.roundEndMs = chart.leadInMs + 60000;
  const engine = running(chart, {}, cfg);
  tap(engine, 'KeyK', chart.roundEndMs);
  expect(engine.phase).toBe('finished');
  expect(engine.result).toMatchObject({ goods: 1, misses: 1, kpm: 1 });
});

it('clears partial chords on blur, gates every start and freezes the clock across repeated pauses', () => {
  const chart = fixture(['KeyA']);
  const engine = new GameEngine(config, { chartFactory: () => chart });
  engine.setStageActive(false, 0);
  start(engine);
  expect(engine.phase).toBe('ready');
  engine.setStageActive(true, 0);
  engine.handleKeyDown('KeyF', 5);
  expect([...engine.liveInput.heldHoming]).toEqual(['KeyF']);
  expect(engine.phase).toBe('ready');
  engine.pause(10);
  engine.handleKeyDown('KeyJ', 20);
  expect(engine.phase).toBe('ready');
  engine.handleKeyDown('KeyF', 30);
  expect(engine.phase).toBe('playing');
  const at = 3030;
  const before = engine.frame(at);
  engine.pause(at);
  expect(engine.liveInput.pressedCodes.size).toBe(0);
  expect(engine.frame(at + 15000)).toEqual(before);
  start(engine, at + 15000);
  expect(engine.frame(at + 15000)).toEqual(before);
  engine.setStageActive(false, at + 15100);
  expect(engine.liveInput.heldHoming.size).toBe(0);
  start(engine, at + 16000);
  expect(engine.phase).toBe('paused');
  expect(engine.frame(at + 25100).nowMs).toBe(3100);
  engine.setStageActive(true, at + 25100);
  expect(engine.phase).toBe('paused');
  start(engine, at + 25100);
  expect(engine.frame(at + 25200)).toMatchObject({ nowMs: 3200, hud: { notesJudged: 0 } });
  engine.pause(at + 25200);
  engine.abortRound();
  expect(engine.phase).toBe('ready');
  expect(engine.result).toBeNull();
  expect(engine.recordInput).toBeNull();
  expect(engine.frame(at + 30000).nowMs).toBe(0);
});

it('requires two fresh keydowns after the finished cooldown and on the active stage', () => {
  const engine = running(fixture(['KeyF']));
  engine.handleKeyDown('KeyF', 5000);
  expect(engine.phase).toBe('finished');
  expect(engine.liveInput.heldHoming.size).toBe(0);
  engine.handleKeyUp('KeyF');
  engine.handleKeyDown('KeyF', 5299);
  engine.handleKeyDown('KeyJ', 5299);
  expect(engine.frame(5300).hud.notesJudged).toBe(1);
  engine.handleKeyUp('KeyJ');
  tap(engine, 'KeyJ', 5300);
  expect(engine.phase).toBe('finished');
  engine.setStageActive(false, 5301);
  start(engine, 5400);
  expect(engine.phase).toBe('finished');
  engine.setStageActive(true, 5401);
  start(engine, 5401);
  expect(engine.phase).toBe('playing');
  expect(engine.frame(5401).hud.notesJudged).toBe(0);
  expect(engine.result).toBeNull();
});

it.each([-191, -190, -91, -90, 0, 90, 91, 190, 191])('resolves signed timing edge %i', delta => {
  const events: FeedbackEvent[] = [];
  const engine = running(fixture(['KeyA']), { onFeedback: e => events.push(e) });
  tap(engine, 'KeyA', 5000 + delta);
  engine.frame(5191);
  const kind = Math.abs(delta) <= 90 ? 'perfect' : Math.abs(delta) <= 190 ? 'good' : 'miss';
  expect(events).toContainEqual({ type: 'judgment', kind, noteId: '0', code: 'KeyA',
    isBlind: false, deltaMs: kind === 'miss' ? null : delta, atMs: kind === 'miss' ? 5191 : 5000 + delta });
});

it('consumes earliest matching pending note even when a later one is closer', () => {
  const events: FeedbackEvent[] = [];
  const engine = running(fixture(['KeyA', 'KeyA'], false, 120), { onFeedback: e => events.push(e) });
  tap(engine, 'KeyA', 5120);
  expect(events).toEqual([{ type: 'judgment', kind: 'good', code: 'KeyA', noteId: '0', isBlind: false, deltaMs: 120, atMs: 5120 }]);
  expect(engine.frame(5120).primaryTargetNoteId).toBe('1');
  tap(engine, 'KeyA', 5125);
  expect(engine.result).toMatchObject({ score: 160, kpm: 120, perfects: 1, goods: 1 });
});

it.each([false, true])('scores sixty hits with one optional wrong press (%s)', wrong => {
  const chart = generateChart(config, 0);
  const engine = running(chart);
  let combo = 0;
  let score = 0;
  for (const [i, note] of chart.notes.entries()) {
    if (wrong && i === 29) {
      tap(engine, 'Space', note.hitTimeMs - 200);
      combo = 0;
    }
    tap(engine, 'ShiftLeft', note.hitTimeMs - 10);
    tap(engine, note.code, note.hitTimeMs);
    combo++;
    const multiplier = combo >= 40 ? 2.5 : combo >= 20 ? 2 : combo >= 10 ? 1.5 : 1;
    score += multiplier * 100;
    expect(engine.frame(note.hitTimeMs).hud).toMatchObject({ multiplier, score, combo });
  }
  expect(engine.result).toMatchObject({ perfects: 60, misses: 0, accuracy: 60 / (wrong ? 61 : 60),
    maxCombo: wrong ? 31 : 60, badge: wrong ? 'mastered' : 'perfect' });
});

it('counts 100 individual wrong presses and preserves the pending note', () => {
  const engine = running(fixture(['KeyA']));
  for (let i = 0; i < 100; i++) tap(engine, 'KeyS', 4600 + i);
  expect(engine.frame(4800).primaryTargetNoteId).toBe('0');
  tap(engine, 'KeyA', 5000);
  expect(engine.result).toMatchObject({ wrongKeyPresses: 100, perfects: 1, accuracy: 1/101, badge: null });
});

it('pauses before judging or recording when the device gate closes between frames', () => {
  const engine = running(fixture(['KeyA']));
  engine.frame(4980);
  engine.setStageActive(false, 5191);
  expect(engine.phase).toBe('paused');
  expect(engine.frame(15191).hud.notesJudged).toBe(0);
  engine.abortRound();
  expect(engine.recordInput).toBeNull();
});

it('starts at the exact 300ms boundary once both keys have been released', () => {
  const engine = running(fixture(['KeyJ']));
  tap(engine, 'KeyJ', 5000);
  start(engine, 5299);
  expect(engine.phase).toBe('finished');
  start(engine, 5300);
  expect(engine.phase).toBe('playing');
});

it('honors the inclusive attribution window and never charges an unspawned or later target', () => {
  const events: FeedbackEvent[] = [];
  const chart = fixture(['KeyA', 'KeyS'], true, 150);
  const engine = running(chart, { onFeedback: e => events.push(e) });
  for (const at of [100, 4549, 4550, 4600]) tap(engine, 'KeyL', at);
  expect(events.map(e => e.type === 'wrongKey' && e.attributedTargetCode)).toEqual([null, null, 'KeyA', null]);
  engine.frame(5500);
  expect(engine.recordInput?.keyDeltas).toMatchObject({ KeyA: { attempts: 2 }, KeyS: { attempts: 1 } });
});

it('propagates the actual persistence outcome once per completed round', () => {
  const chart = fixture(['KeyA']);
  let writes = 0;
  const engine = running(chart, { onRecordRound: input => {
    writes++;
    return { isFirstRound: true, firstRound: { mode: input.mode, stageOrLevel: input.stageOrLevel,
      kpm: input.kpm, accuracy: input.accuracy, recordedAt: input.recordedAt }, saveOk: false };
  } });
  tap(engine, 'KeyA', 5000);
  engine.frame(9000);
  expect(writes).toBe(1);
  expect(engine.result).toMatchObject({ isFirstRound: true, saveOk: false, firstRound: { kpm: 60, accuracy: 1 } });
});

it('hits zero opacity exactly at the midpoint of later blind notes despite timestamp rounding', () => {
  const cfg = { ...config, mode: 'speed' as const, speedLevel: 10 as const, speedIncludeSpace: true };
  const chart = generateChart(cfg, 12);
  for (const note of chart.notes) {
    const engine = running(chart, {}, cfg);
    const time = note.spawnTimeMs + note.travelDurationMs * .5;
    expect(engine.frame(time).notes.find(n => n.id === note.id)?.opacity).toBe(0);
  }
});
