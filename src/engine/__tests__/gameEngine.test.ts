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
    for (const [p, opacity] of [[0, 1], [.2, 1], [.25, .5], [.3, 0], [.99, 0]] as const) {
      const f = engine.frame(n.spawnTimeMs + p * n.travelDurationMs);
      expect(f.primaryTargetNoteId).toBeNull();
      expect(f.notes[0]!.opacity).toBeCloseTo(opacity, 10);
      expect(f.notes[0]!.yU).toBeCloseTo(-1 + p * (getRowTopYU(n.row) + 1), 10);
      for (const part of [f, f.notes, f.notes[0], f.hud]) expect(Object.isFrozen(part)).toBe(true);
      if (p === .3) expect(f.notes[0]!.yU + 1).toBeLessThan(5.68);
      if (code === 'Space' && p === .3) expect(f.notes[0]!.yU + 1).toBeCloseTo(3.384, 10);
    }
  }
});

it('signals tail on note 46 entering, once; selects only the earliest visible target', () => {
  const chart = generateChart(config, 2);
  let cues = 0;
  const engine = running(chart, { onBlindCue: () => { cues++; } });
  const first = chart.notes[0]!;
  expect(engine.frame(first.hitTimeMs - 1).primaryTargetNoteId).toBe(first.id);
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
  for (const offset of [-100, -1, null]) {
    const events: FeedbackEvent[] = [];
    const engine = running(chart, { onFeedback: e => events.push(e) }, cfg);
    for (const t of [0, Math.floor(chart.leadInMs / 2), chart.leadInMs - 1]) {
      expect(engine.frame(t).hud).toMatchObject({ remainingMs: 60_000, progress: 0, blindPhase: lv === 10 ? 'full' : 'none' });
    }
    const last = chart.notes.at(-1)!;
    for (const note of chart.notes.slice(0, -1)) {
      tap(engine, note.code, note.hitTimeMs - 1);
      if (note.hitTimeMs <= chart.leadInMs + 30000 && note.hitTimeMs + SPEED_BEAT[lv] > chart.leadInMs + 30000) {
        expect(engine.frame(chart.leadInMs + 30000).hud).toMatchObject({ remainingMs: 30000, progress: .5 });
      }
    }
    if (offset !== null) tap(engine, last.code, last.hitTimeMs + offset);
    expect(engine.frame(end - .5).hud.remainingMs).toBe(1);
    expect(engine.phase).toBe('playing');
    expect(engine.frame(end).hud).toMatchObject({ remainingMs: 0, progress: 1 });
    expect(engine.phase).toBe('finished');
    expect(events.at(-1)).toMatchObject({ type: 'judgment', kind: offset === null ? 'miss' : 'hit', noteId: last.id, reactionMs: offset === null ? null : last.hitTimeMs + offset - last.spawnTimeMs });
    expect(engine.result?.kpm).toBe(chart.notes.length - Number(offset === null));
    expect(engine.frame(end + 100).nowMs).toBe(end);
  }
});
const SPEED_BEAT = { 1: 1400, 4: 880, 10: 620 };

it.each([0, -1])('resolves the last beat at the speed deadline, offset %i', offset => {
  const cfg = { ...config, mode: 'speed' as const };
  const chart = fixture(['KeyA', 'KeyK'], false, 60000);
  chart.roundEndMs = chart.leadInMs + 60000;
  const engine = running(chart, {}, cfg);
  tap(engine, 'KeyK', chart.roundEndMs + offset);
  if (offset === -1) expect(engine.phase).toBe('playing');
  engine.frame(chart.roundEndMs);
  expect(engine.phase).toBe('finished');
  const hits = offset < 0 ? 1 : 0;
  expect(engine.result).toMatchObject({ hits, misses: 2 - hits, kpm: hits, wrongKeyPresses: 0 });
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

it.each(['spawn', 'midway', 'last', 'overlap'] as const)('judges the falling note at %s', point => {
  const chart = fixture(['KeyA'], true);
  const note = chart.notes[0]!;
  const events: FeedbackEvent[] = [];
  const engine = running(chart, { onFeedback: e => events.push(e) });
  const at = { spawn: note.spawnTimeMs, midway: note.spawnTimeMs + note.travelDurationMs / 2,
    last: note.hitTimeMs - 1, overlap: note.hitTimeMs }[point];
  const missed = point === 'overlap';
  const r = at - note.spawnTimeMs;
  tap(engine, 'KeyA', at);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ type: 'judgment', kind: missed ? 'miss' : 'hit', code: 'KeyA',
    noteId: note.id, atMs: at, isBlind: true, opacityAtHit: point === 'spawn' ? 1 : 0,
    comboAfter: missed ? 0 : 1, comboTier: 'none', milestone: null, reactionMs: missed ? null : r,
    travelDurationMs: note.travelDurationMs });
  const event = events[0]!;
  if (event.type !== 'judgment') throw Error('missing judgment');
  expect(event.yU).toBeCloseTo(-1 + r / note.travelDurationMs * (getRowTopYU(note.row) + 1), 10);
  expect(engine.result).toMatchObject({ hits: missed ? 0 : 1, misses: missed ? 1 : 0,
    avgReactionMs: missed ? null : Math.round(r), accuracy: missed ? 0 : 1 });
});

it('finds an earlier-spawning Space beyond a pending short-row note', () => {
  const chart = fixture(['Digit1', 'Space'], false, 500);
  const [first, second] = chart.notes;
  expect(second!.spawnTimeMs).toBeLessThan(first!.spawnTimeMs);
  const events: FeedbackEvent[] = [];
  const engine = running(chart, { onFeedback: e => events.push(e) });
  tap(engine, 'Space', second!.spawnTimeMs);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ kind: 'hit', noteId: '1', reactionMs: 0 });
});

it('consumes the earliest matching note and expires before pressing on the same frame', () => {
  const events: FeedbackEvent[] = [];
  const engine = running(fixture(['KeyA', 'KeyA', 'KeyA'], false, 120), { onFeedback: e => events.push(e) });
  tap(engine, 'KeyA', 4999);
  expect(engine.frame(4999).primaryTargetNoteId).toBe('1');
  tap(engine, 'KeyA', 5120);
  expect(events.map(e => e.type === 'judgment' && [e.kind, e.noteId])).toEqual([['hit', '0'], ['miss', '1'], ['hit', '2']]);
  expect(engine.result).toMatchObject({ score: 200, kpm: 120, hits: 2, misses: 1, maxCombo: 1 });
});

it.each([false, true])('scores sixty hits with one optional wrong press (%s)', wrong => {
  const chart = generateChart(config, 0);
  const events: FeedbackEvent[] = [];
  const engine = running(chart, { onFeedback: e => events.push(e) });
  let combo = 0;
  let score = 0;
  for (const [i, note] of chart.notes.entries()) {
    if (wrong && i === 29) {
      tap(engine, 'Space', note.hitTimeMs - 200);
      combo = 0;
    }
    tap(engine, 'ShiftLeft', note.hitTimeMs - 10);
    tap(engine, note.code, note.hitTimeMs - 1);
    combo++;
    const multiplier = combo >= 40 ? 2.5 : combo >= 20 ? 2 : combo >= 10 ? 1.5 : 1;
    score += multiplier * 100;
    const comboTier = combo >= 20 ? 'perfect' : combo >= 10 ? 'good' : 'none';
    expect(engine.frame(note.hitTimeMs).hud).toMatchObject({ multiplier, score, combo, comboTier });
    expect(events.at(-1)).toMatchObject({ kind: 'hit', comboAfter: combo, comboTier, milestone: combo % 10 === 0 ? combo : null });
  }
  expect(engine.result).toMatchObject({ hits: 60, misses: 0, accuracy: 60 / (wrong ? 61 : 60),
    maxCombo: wrong ? 31 : 60, badge: wrong ? 'mastered' : 'perfect' });
});

it('counts 100 individual wrong presses and preserves the pending note', () => {
  const engine = running(fixture(['KeyA']));
  for (let i = 0; i < 100; i++) tap(engine, 'KeyS', 4600 + i);
  expect(engine.frame(4800).primaryTargetNoteId).toBe('0');
  tap(engine, 'KeyA', 4999);
  expect(engine.result).toMatchObject({ wrongKeyPresses: 100, hits: 1, accuracy: 1/101, badge: null });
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

it('attributes once throughout the blind note lifetime and never charges an unspawned or later target', () => {
  const events: FeedbackEvent[] = [];
  const chart = fixture(['KeyA', 'KeyS'], true, 150);
  const engine = running(chart, { onFeedback: e => events.push(e) });
  for (const at of [299, 3000, 3001, 3002, 3003, 3004]) tap(engine, 'KeyL', at);
  expect(events.map(e => e.type === 'wrongKey' && e.attributedTargetCode)).toEqual([null, 'KeyA', null, null, null, null]);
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
  tap(engine, 'KeyA', 4999);
  engine.frame(9000);
  expect(writes).toBe(1);
  expect(engine.result).toMatchObject({ isFirstRound: true, saveOk: false, firstRound: { kpm: 60, accuracy: 1 } });
});

it('hits zero opacity exactly at the fade endpoint of later blind notes despite timestamp rounding', () => {
  const cfg = { ...config, mode: 'speed' as const, speedLevel: 10 as const, speedIncludeSpace: true };
  const chart = generateChart(cfg, 12);
  for (const note of chart.notes) {
    const engine = running(chart, {}, cfg);
    const time = note.spawnTimeMs + note.travelDurationMs * .3;
    expect(engine.frame(time).notes.find(n => n.id === note.id)?.opacity).toBe(0);
  }
});

it('returns exact Lv10 row 1 opacity endpoints despite fractional travel duration', () => {
  const chart = fixture(['KeyT'], true);
  const travelDurationMs = 7.92 / 4.8 * 1000;
  Object.assign(chart.notes[0]!, { spawnTimeMs: 7200, travelDurationMs, hitTimeMs: 7200 + travelDurationMs });
  const engine = running(chart, {}, { ...config, mode: 'speed', speedLevel: 10 });
  expect(engine.frame(7530).notes[0]!.opacity).toBe(1);
  expect(engine.frame(7612.5).notes[0]!.opacity).toBeCloseTo(.5, 6);
  expect(engine.frame(7695).notes[0]!.opacity).toBe(0);
});

it('uses the rendered fade position in feedback and averages reaction samples across rows', () => {
  const chart = fixture(['KeyR', 'KeyM'], true, 2000);
  const events: FeedbackEvent[] = [];
  const engine = running(chart, { onFeedback: e => events.push(e) });
  const samples = chart.notes.map((note, i) => {
    const at = note.spawnTimeMs + (i ? 400.9 : note.travelDurationMs * .25);
    const frameNote = engine.frame(at).notes.find(n => n.id === note.id)!;
    tap(engine, note.code, at);
    expect(events.at(-1)).toMatchObject({ kind: 'hit', yU: frameNote.yU, opacityAtHit: frameNote.opacity });
    return at - note.spawnTimeMs;
  });
  expect(engine.result?.avgReactionMs).toBe(Math.round((samples[0]! + samples[1]!) / 2));
});
