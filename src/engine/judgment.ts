import {
  COMBO_MILESTONE_STEP, COMBO_TIER_GOOD, COMBO_TIER_PERFECT, HIT_BASE_SCORE,
  MASTERY_ACCURACY_THRESHOLD, PERFECT_BADGE_ACCURACY_THRESHOLD, SPEED_ROUND_DURATION_MS,
  type ChartNote, type ComboTier, type FeedbackEvent, type GeneratedChart, type JudgmentKind,
  type Multiplier, type RoundConfig, type RoundKeyStatDelta, type RoundRecordInput,
} from '../contracts';
import { computeNoteVisual } from './physics';

export function comboTier(combo: number): ComboTier {
  if (combo >= COMBO_TIER_PERFECT) return 'perfect';
  return combo >= COMBO_TIER_GOOD ? 'good' : 'none';
}

export function comboMultiplier(combo: number): Multiplier {
  if (combo >= 40) return 2.5;
  if (combo >= 20) return 2;
  return combo >= 10 ? 1.5 : 1;
}

export class Judgment {
  score = 0;
  combo = 0;
  maxCombo = 0;
  hits = 0;
  private sumReactionMs = 0;
  readonly maxTravelMs: number;
  misses = 0;
  wrongKeyPresses = 0;
  private readonly resolved = new Set<string>();
  private readonly attributed = new Set<string>();
  private readonly deltas: Record<string, RoundKeyStatDelta> = {};
  private firstPending = 0;

  constructor(private readonly chart: GeneratedChart, private readonly emit: (event: FeedbackEvent) => void) {
    this.maxTravelMs = chart.notes.reduce((max, note) => Math.max(max, note.travelDurationMs), 0);
  }

  get judged() { return this.resolved.size; }

  *pending(): IterableIterator<ChartNote> {
    for (let i = this.firstPending; i < this.chart.notes.length; i++) {
      const note = this.chart.notes[i]!;
      if (!this.resolved.has(note.id)) yield note;
    }
  }

  private delta(code: string) {
    return this.deltas[code] ??= { attempts: 0, hits: 0, reactionTimesMs: [] };
  }

  private resolve(note: ChartNote, kind: JudgmentKind, nowMs: number) {
    this.resolved.add(note.id);
    while (this.firstPending < this.chart.notes.length && this.resolved.has(this.chart.notes[this.firstPending]!.id)) {
      this.firstPending++;
    }
    const delta = this.delta(note.code);
    delta.attempts++;
    const { yU, opacity } = computeNoteVisual(note, kind === 'miss' ? note.hitTimeMs : nowMs);
    const event = { type: 'judgment' as const, noteId: note.id, code: note.code, isBlind: note.isBlind,
      yU, opacityAtHit: opacity, travelDurationMs: note.travelDurationMs, atMs: nowMs };
    if (kind === 'miss') {
      this.misses++;
      this.combo = 0;
      this.emit({ ...event, kind, reactionMs: null, comboAfter: 0, comboTier: 'none', milestone: null });
      return;
    }
    const reactionMs = nowMs - note.spawnTimeMs;
    this.hits++;
    this.sumReactionMs += reactionMs;
    delta.hits++;
    delta.reactionTimesMs.push(reactionMs);
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.score += HIT_BASE_SCORE * comboMultiplier(this.combo);
    this.emit({ ...event, kind, reactionMs, comboAfter: this.combo, comboTier: comboTier(this.combo),
      milestone: this.combo % COMBO_MILESTONE_STEP === 0 ? this.combo : null });
  }

  expire(nowMs: number, finish = false) {
    for (const note of this.pending()) {
      if (!finish && nowMs < note.hitTimeMs) break;
      this.resolve(note, 'miss', nowMs);
    }
  }

  press(code: string, nowMs: number) {
    let target: ChartNote | undefined;
    for (const note of this.pending()) {
      if (note.hitTimeMs - this.maxTravelMs > nowMs) break;
      if (note.spawnTimeMs > nowMs || nowMs >= note.hitTimeMs) continue;
      target ??= note;
      if (note.code === code) {
        this.resolve(note, 'hit', nowMs);
        return;
      }
    }
    this.wrongKeyPresses++;
    this.combo = 0;
    let attributedTargetCode: string | null = null;
    if (target && !this.attributed.has(target.id)) {
      this.attributed.add(target.id);
      this.delta(target.code).attempts++;
      attributedTargetCode = target.code;
    }
    this.emit({ type: 'wrongKey', code, attributedTargetCode, atMs: nowMs });
  }

  record(config: RoundConfig, finishMs: number, recordedAt: string): RoundRecordInput {
    const notesTotal = this.chart.notes.length;
    const { hits } = this;
    const attempts = hits + this.misses + this.wrongKeyPresses;
    const accuracy = attempts ? hits / attempts : 0;
    const speed = config.mode === 'speed';
    const activeMs = speed ? SPEED_ROUND_DURATION_MS : Math.max(1000, finishMs - this.chart.leadInMs);
    const perfect = notesTotal > 0 && accuracy >= PERFECT_BADGE_ACCURACY_THRESHOLD &&
      !this.misses && !this.wrongKeyPresses && this.maxCombo === notesTotal;
    return {
      mode: config.mode, stageOrLevel: speed ? config.speedLevel : config.stage,
      stageSpeed: speed ? null : config.stageSpeed, recordedAt, score: this.score, maxCombo: this.maxCombo,
      notesTotal, hits, avgReactionMs: hits ? Math.round(this.sumReactionMs / hits) : null, misses: this.misses,
      wrongKeyPresses: this.wrongKeyPresses, accuracy, kpm: Math.round(hits / activeMs * 60_000),
      badge: perfect ? 'perfect' : accuracy >= MASTERY_ACCURACY_THRESHOLD ? 'mastered' : null,
      keyDeltas: this.deltas,
    };
  }
}
