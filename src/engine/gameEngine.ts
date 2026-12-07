import {
  BLIND_FADE_END_PROGRESS, BLIND_FADE_START_PROGRESS, getRowDropDistanceU, getRowTopYU, PLAYABLE_KEY_MAP,
  SPEED_ROUND_DURATION_MS, type FeedbackEvent, type GamePhase, type GeneratedChart, type LiveInputState,
  type RenderNote, type RoundConfig, type RoundRecordInput, type RoundResult, type RunwayFrame,
} from '../contracts';
import { generateChart } from './chartGenerator';
import { HomingGate } from './homingGate';
import { comboMultiplier, Judgment } from './judgment';

export interface GameEngineOptions {
  chartFactory?: (config: RoundConfig) => GeneratedChart;
  onStart?: () => void;
  onFeedback?: (event: FeedbackEvent) => void;
  onBlindCue?: () => void;
  onRecordRound?: (input: RoundRecordInput) => Pick<RoundResult, 'isFirstRound' | 'firstRound' | 'saveOk'>;
  onFinish?: (result: RoundResult) => void;
}

/* The host supplies performance timestamps for keyboard, frame and lifecycle events. */
export class GameEngine {
  private config: RoundConfig;
  private readonly gate = new HomingGate();
  private readonly pressed = new Set<string>();
  private chart!: GeneratedChart;
  private judgment!: Judgment;
  private tailStart = Infinity;
  private maxTravelMs = 0;
  private tailSignaled = false;
  private stageActive = true;
  private state: GamePhase = 'ready';
  private startPerf = 0;
  private pausePerf = 0;
  private totalPaused = 0;
  private elapsed = 0;
  private completed: RoundRecordInput | null = null;
  private summary: RoundResult | null = null;

  constructor(config: RoundConfig, private readonly options: GameEngineOptions = {}) {
    this.config = { ...config };
    this.buildRound();
  }

  get phase() { return this.state; }
  get result() { return this.summary; }
  get recordInput() { return this.completed; }
  get liveInput(): LiveInputState {
    return { pressedCodes: new Set(this.pressed), heldHoming: this.gate.heldHoming };
  }

  private buildRound() {
    this.chart = this.options.chartFactory?.(this.config) ?? generateChart(this.config, Math.random() * 4294967296);
    this.judgment = new Judgment(this.chart, e => this.options.onFeedback?.(e));
    this.maxTravelMs = this.chart.notes.reduce((max, note) => Math.max(max, note.travelDurationMs), 0);
    this.tailStart = this.chart.notes.find(note => note.isBlind)?.spawnTimeMs ?? Infinity;
    this.tailSignaled = false;
    this.elapsed = 0;
    this.totalPaused = 0;
    this.completed = null;
    this.summary = null;
    this.state = 'ready';
  }

  private clearInput() {
    this.gate.clear();
    this.pressed.clear();
  }

  setConfig(config: RoundConfig) {
    this.config = { ...config };
    this.abortRound();
  }

  abortRound() {
    this.clearInput();
    this.buildRound();
  }

  pause(nowPerfMs = performance.now()) {
    this.clearInput();
    if (this.state !== 'playing') return;
    this.elapsed = Math.min(this.clockAt(nowPerfMs), this.chart.roundEndMs ?? Infinity);
    this.pausePerf = nowPerfMs;
    this.state = 'paused';
  }

  setStageActive(active: boolean, nowPerfMs = performance.now()) {
    if (!active) this.pause(nowPerfMs);
    this.stageActive = active;
  }

  handleKeyUp(code: string) {
    this.pressed.delete(code);
    this.gate.keyup(code);
  }

  handleKeyDown(code: string, nowPerfMs = performance.now()) {
    if (!this.stageActive || this.pressed.has(code)) return;
    this.pressed.add(code);
    if (this.gate.keydown(code, this.state, this.stageActive, nowPerfMs)) {
      const resuming = this.state === 'paused';
      if (resuming) {
        this.totalPaused += nowPerfMs - this.pausePerf;
      } else {
        if (this.state === 'finished') this.buildRound();
        this.startPerf = nowPerfMs;
      }
      this.state = 'playing';
      if (!resuming) this.options.onStart?.();
    } else if (this.state === 'playing' && PLAYABLE_KEY_MAP.has(code)) {
      this.advance(nowPerfMs, code);
    }
  }

  private clockAt(nowPerfMs: number) {
    return Math.max(this.elapsed, nowPerfMs - this.startPerf - this.totalPaused);
  }

  private advance(nowPerfMs: number, code?: string) {
    if (this.state !== 'playing') return;
    const now = this.clockAt(nowPerfMs);
    const end = this.chart.roundEndMs ?? Infinity;
    this.elapsed = Math.min(now, end);
    if (this.config.mode === 'stages' && !this.tailSignaled && this.elapsed >= this.tailStart) {
      this.tailSignaled = true;
      this.options.onBlindCue?.();
    }
    this.judgment.expire(this.elapsed);
    if (code && now <= end && (this.config.mode === 'speed' || this.judgment.judged < this.chart.notes.length)) {
      this.judgment.press(code, this.elapsed);
    }
    if (this.config.mode === 'speed' ? now >= end : this.judgment.judged === this.chart.notes.length) {
      this.judgment.expire(this.elapsed, true);
      this.finish(nowPerfMs);
    }
  }

  private finish(nowPerfMs: number) {
    this.state = 'finished';
    this.gate.finish(nowPerfMs);
    const input = this.judgment.record(this.config, this.elapsed, new Date().toISOString());
    this.completed = input;
    const { keyDeltas: _deltas, recordedAt: _date, ...stats } = input;
    const saved = this.options.onRecordRound?.(input) ?? { isFirstRound: false, firstRound: null, saveOk: false };
    this.summary = { ...stats, ...saved };
    this.options.onFinish?.(this.summary);
  }

  frame(nowPerfMs = performance.now()): RunwayFrame {
    this.advance(nowPerfMs);
    const now = this.elapsed;
    const notes: RenderNote[] = [];
    let primaryTargetNoteId: string | null = null;
    for (const n of this.judgment.pending()) {
      if (n.hitTimeMs - this.maxTravelMs > now) break;
      if (n.spawnTimeMs > now) continue;
      if (!n.isBlind) primaryTargetNoteId ??= n.id;
      let opacity = 1;
      if (n.isBlind) {
        const fadeStart = n.spawnTimeMs + n.travelDurationMs * BLIND_FADE_START_PROGRESS;
        const fadeEnd = n.spawnTimeMs + n.travelDurationMs * BLIND_FADE_END_PROGRESS;
        opacity = Math.max(0, Math.min(1, (fadeEnd - now) / (fadeEnd - fadeStart)));
      }
      const yU = getRowTopYU(n.row) - (n.hitTimeMs - now) / n.travelDurationMs * getRowDropDistanceU(n.row);
      notes.push(Object.freeze({ id: n.id, code: n.code, yU, opacity, status: 'pending', isBlind: n.isBlind }));
    }
    const { leadInMs, roundEndMs } = this.chart;
    const { score, combo, judged } = this.judgment;
    const notesTotal = this.chart.notes.length;
    const duration = SPEED_ROUND_DURATION_MS;
    const hud = Object.freeze({
      score, combo, multiplier: comboMultiplier(combo), notesTotal, notesJudged: judged,
      remainingMs: roundEndMs === null ? null : Math.min(duration, Math.max(0, Math.ceil(roundEndMs - now))),
      progress: roundEndMs === null ? judged / Math.max(1, notesTotal) : Math.min(1, Math.max(0, (now - leadInMs) / duration)),
      blindPhase: roundEndMs === null ? (this.tailSignaled ? 'tail' : 'none') : (this.config.speedLevel === 10 ? 'full' : 'none'),
    } as const);
    return Object.freeze({ nowMs: now, notes: Object.freeze(notes), primaryTargetNoteId, hud });
  }
}
