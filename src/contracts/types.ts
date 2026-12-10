export type GameMode = 'stages' | 'speed';
export type StageId = 1 | 2 | 3 | 4 | 5 | 6;
export type StageSpeed = 'slow' | 'medium' | 'fast';
export type SpeedLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export type GamePhase = 'ready' | 'playing' | 'paused' | 'finished';
export type ActivePanel = 'none' | 'ledger' | 'guide' | 'about';

export type OsMode = 'auto' | 'mac' | 'win';
export type ResolvedOsMode = 'mac' | 'win';
export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export type FingerId =
  | 'L_PINKY'
  | 'L_RING'
  | 'L_MIDDLE'
  | 'L_INDEX'
  | 'THUMB'
  | 'R_INDEX'
  | 'R_MIDDLE'
  | 'R_RING'
  | 'R_PINKY';

export type FingerColorToken =
  | 'pinky'
  | 'ring'
  | 'middle'
  | 'leftIndex'
  | 'rightIndex'
  | 'thumb'
  | 'neutral';

export type FingerSlotId =
  | 'L_PINKY' | 'L_RING' | 'L_MIDDLE' | 'L_INDEX' | 'L_THUMB'
  | 'R_THUMB' | 'R_INDEX' | 'R_MIDDLE' | 'R_RING' | 'R_PINKY';

export interface FingerHomeAnchor {
  readonly slotId: FingerSlotId;
  readonly fingerId: FingerId;
  readonly homeCode: string;
  readonly colorToken: Exclude<FingerColorToken, 'neutral'>;
}

export type JudgmentKind = 'hit' | 'miss';
export type ComboTier = 'none' | 'good' | 'perfect';

export type NoteStatus = 'pending' | 'hit' | 'missed';
export type Multiplier = 1 | 1.5 | 2 | 2.5;
export type RoundBadge = 'perfect' | 'mastered' | null;
export type HeatmapLevel = 'unseen' | 'weak' | 'learning' | 'mastered';

export type KeyRow = 0 | 1 | 2 | 3 | 4;

export interface KeyDef {
  code: string;
  row: KeyRow;
  xU: number;
  wU: number;
  label: { mac: string; win: string };
  subLabel?: { mac?: string; win?: string };
  fingerId: FingerId;
  colorToken: FingerColorToken;
  isDecor: boolean;
  homingBump?: boolean;
}

export interface RoundConfig {
  mode: GameMode;
  stage: StageId;
  stageSpeed: StageSpeed;
  speedLevel: SpeedLevel;
  speedIncludePunctuation: boolean;
  speedIncludeSpace: boolean;
}

export interface ChartNote {
  id: string;
  code: string;
  row: KeyRow;
  fingerId: FingerId;
  spawnTimeMs: number;
  hitTimeMs: number;
  travelDurationMs: number;
  isBlind: boolean;
}

export interface GeneratedChart {
  notes: ChartNote[];
  leadInMs: number;
  roundEndMs: number | null;
}

export interface RenderNote {
  id: string;
  code: string;
  yU: number;
  opacity: number;
  isBlind: boolean;
  status: NoteStatus;
}

export interface HudSnapshot {
  score: number;
  combo: number;
  comboTier: ComboTier;
  multiplier: Multiplier;
  progress: number;
  notesJudged: number;
  notesTotal: number;
  remainingMs: number | null;
  blindPhase: 'none' | 'tail' | 'full';
}

export interface RunwayFrame {
  nowMs: number;
  notes: readonly RenderNote[];
  primaryTargetNoteId: string | null;
  hud: HudSnapshot;
}

export interface HandGuideController {
  render(frame: RunwayFrame): void;
  setPhase(phase: GamePhase): void;
  setFullBlind(isFullBlind: boolean): void;
  onFeedback(event: FeedbackEvent): void;
}

export type FeedbackEvent =
  | {
      type: 'judgment';
      kind: 'hit';
      noteId: string;
      code: string;
      isBlind: boolean;
      yU: number;
      opacityAtHit: number;
      reactionMs: number;
      travelDurationMs: number;
      comboAfter: number;
      comboTier: ComboTier;
      milestone: number | null;
      atMs: number;
    }
  | {
      type: 'judgment';
      kind: 'miss';
      noteId: string;
      code: string;
      isBlind: boolean;
      yU: number;
      opacityAtHit: number;
      reactionMs: null;
      travelDurationMs: number;
      comboAfter: 0;
      comboTier: 'none';
      milestone: null;
      atMs: number;
    }
  | {
      type: 'wrongKey';
      code: string;
      attributedTargetCode: string | null;
      atMs: number;
    };

export interface LiveInputState {
  pressedCodes: ReadonlySet<string>;
  heldHoming: ReadonlySet<'KeyF' | 'KeyJ'>;
}

export interface UserPreferences {
  osMode: OsMode;
  theme: ThemePreference;
  muted: boolean;
  lastMode: GameMode;
  lastStage: StageId;
  lastStageSpeed: StageSpeed;
  lastSpeedLevel: SpeedLevel;
  speedIncludePunctuation: boolean;
  speedIncludeSpace: boolean;
  showFingerGuide: boolean;
  fingerGuideSeen: boolean;
}

export interface FirstRoundRecord {
  recordedAt: string;
  mode: GameMode;
  stageOrLevel: number;
  kpm: number;
  accuracy: number;
}

export interface KeyStatRecord {
  attempts: number;
  hits: number;
  /**
   * V1.1 反应时间 EWMA（ms）。
   * - 新建 V1.1 键在 hits === 0 时为 0；首次 V1.1 命中后记录真实 reactionMs EWMA（>= 0）。
   * - 仅当记录来自 V1.0 旧账本且尚未产生 V1.1 真实命中样本时为 null（此时必须成对携带 legacyPerfects 与 legacyEwmaAbsErrorMs）。
   */
  ewmaReactionMs: number | null;
  legacyPerfects?: number;
  legacyEwmaAbsErrorMs?: number;
}

export interface RoundKeyStatDelta {
  attempts: number;
  hits: number;
  reactionTimesMs: number[];
}

export interface RoundRecordInput {
  mode: GameMode;
  stageOrLevel: number;
  stageSpeed: StageSpeed | null;
  score: number;
  maxCombo: number;
  notesTotal: number;
  hits: number;
  misses: number;
  wrongKeyPresses: number;
  avgReactionMs: number | null;
  accuracy: number;
  kpm: number;
  badge: RoundBadge;
  keyDeltas: Record<string, RoundKeyStatDelta>;
  recordedAt: string;
}

export interface LedgerV1 {
  schemaVersion: 1;
  preferences: UserPreferences;
  firstRound: FirstRoundRecord | null;
  totalRounds: number;
  keyStats: Record<string, KeyStatRecord>;
  checkInDates: string[];
  masteredStages: StageId[];
  perfectStages: StageId[];
  masteredSpeedLevels: SpeedLevel[];
  perfectSpeedLevels: SpeedLevel[];
}

export interface LedgerHealth {
  storage: 'ok' | 'unavailable';
  loadedFrom: 'empty' | 'stored' | 'recovered';
  lastSaveOk: boolean;
}

export interface LoadLedgerResult {
  ledger: LedgerV1;
  health: LedgerHealth;
}

export interface SaveLedgerResult {
  ok: boolean;
}

export interface CheckInCell {
  date: string;
  done: boolean;
  isToday: boolean;
}

export interface RoundResult {
  mode: GameMode;
  stageOrLevel: number;
  stageSpeed: StageSpeed | null;
  score: number;
  maxCombo: number;
  notesTotal: number;
  hits: number;
  misses: number;
  wrongKeyPresses: number;
  avgReactionMs: number | null;
  accuracy: number;
  kpm: number;
  badge: RoundBadge;
  isFirstRound: boolean;
  firstRound: FirstRoundRecord | null;
  saveOk: boolean;
}
