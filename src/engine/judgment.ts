import {
  GOOD_WINDOW_MS, MASTERY_ACCURACY_THRESHOLD, MISS_TIMEOUT_MS, PERFECT_BADGE_ACCURACY_THRESHOLD,
  PERFECT_WINDOW_MS, SPEED_ROUND_DURATION_MS, WRONG_KEY_ATTRIBUTION_WINDOW_MS,
  type ChartNote, type FeedbackEvent, type GeneratedChart, type JudgmentKind, type Multiplier,
  type RoundConfig, type RoundKeyStatDelta, type RoundRecordInput,
} from '../contracts';

export function judgeTiming(deltaMs: number): JudgmentKind {
  const error = Math.abs(deltaMs);
  if (error <= PERFECT_WINDOW_MS) return 'perfect';
  if (error <= GOOD_WINDOW_MS) return 'good';
  return 'miss';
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
  perfects = 0;
  goods = 0;
  misses = 0;
  wrongKeyPresses = 0;
  private readonly resolved = new Set<string>();
  private readonly attributed = new Set<string>();
  private readonly deltas: Record<string, RoundKeyStatDelta> = {};
  private firstPending = 0;

  constructor(private readonly chart: GeneratedChart, private readonly emit: (event: FeedbackEvent) => void) {}

  get judged() { return this.resolved.size; }

  *pending(): IterableIterator<ChartNote> {
    for (let i = this.firstPending; i < this.chart.notes.length; i++) {
      const note = this.chart.notes[i]!;
      if (!this.resolved.has(note.id)) yield note;
    }
  }

  private delta(code: string) {
    return this.deltas[code] ??= { attempts: 0, hits: 0, perfects: 0, absErrorsMs: [] };
  }

  private resolve(note: ChartNote, kind: JudgmentKind, nowMs: number) {
    this.resolved.add(note.id);
    while (this.firstPending < this.chart.notes.length && this.resolved.has(this.chart.notes[this.firstPending]!.id)) {
      this.firstPending++;
    }
    const delta = this.delta(note.code);
    delta.attempts++;
    const deltaMs = kind === 'miss' ? null : nowMs - note.hitTimeMs;
    if (deltaMs === null) {
      this.misses++;
      this.combo = 0;
    } else {
      delta.hits++;
      delta.absErrorsMs.push(Math.abs(deltaMs));
      if (kind === 'perfect') { this.perfects++; delta.perfects++; }
      else this.goods++;
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.score += (kind === 'perfect' ? 100 : 60) * comboMultiplier(this.combo);
    }
    this.emit({ type: 'judgment', kind, noteId: note.id, code: note.code, isBlind: note.isBlind, atMs: nowMs, deltaMs });
  }

  expire(nowMs: number, finish = false) {
    for (const note of this.pending()) {
      if (!finish && nowMs - note.hitTimeMs <= MISS_TIMEOUT_MS) break;
      this.resolve(note, 'miss', nowMs);
    }
  }

  press(code: string, nowMs: number) {
    let target: ChartNote | undefined;
    for (const note of this.pending()) {
      if (note.spawnTimeMs > nowMs) continue;
      target ??= note;
      if (note.hitTimeMs - nowMs > GOOD_WINDOW_MS) break;
      if (note.code !== code) continue;
      const kind = judgeTiming(nowMs - note.hitTimeMs);
      if (kind !== 'miss') {
        this.resolve(note, kind, nowMs);
        return;
      }
    }
    this.wrongKeyPresses++;
    this.combo = 0;
    let attributedTargetCode: string | null = null;
    if (target && Math.abs(nowMs - target.hitTimeMs) <= WRONG_KEY_ATTRIBUTION_WINDOW_MS && !this.attributed.has(target.id)) {
      this.attributed.add(target.id);
      this.delta(target.code).attempts++;
      attributedTargetCode = target.code;
    }
    this.emit({ type: 'wrongKey', code, attributedTargetCode, atMs: nowMs });
  }

  record(config: RoundConfig, finishMs: number, recordedAt: string): RoundRecordInput {
    const notesTotal = this.chart.notes.length;
    const hits = this.perfects + this.goods;
    const attempts = hits + this.misses + this.wrongKeyPresses;
    const accuracy = attempts ? hits / attempts : 0;
    const speed = config.mode === 'speed';
    const activeMs = speed ? SPEED_ROUND_DURATION_MS : Math.max(1000, finishMs - this.chart.leadInMs);
    const perfect = notesTotal > 0 && accuracy >= PERFECT_BADGE_ACCURACY_THRESHOLD &&
      !this.misses && !this.wrongKeyPresses && this.maxCombo === notesTotal;
    return {
      mode: config.mode, stageOrLevel: speed ? config.speedLevel : config.stage,
      stageSpeed: speed ? null : config.stageSpeed, recordedAt, score: this.score, maxCombo: this.maxCombo,
      notesTotal, perfects: this.perfects, goods: this.goods, misses: this.misses,
      wrongKeyPresses: this.wrongKeyPresses, accuracy, kpm: Math.round(hits / activeMs * 60_000),
      badge: perfect ? 'perfect' : accuracy >= MASTERY_ACCURACY_THRESHOLD ? 'mastered' : null,
      keyDeltas: this.deltas,
    };
  }
}
