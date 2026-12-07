import type { KeyRow, SpeedLevel, StageId, StageSpeed } from './types';

// ============ 舞台与键帽几何（唯一真相源） ============
export const KEYBOARD_WIDTH_U = 15.0;
export const STAGE_WIDTH_U = 15.5;
export const STAGE_HEIGHT_U = 11.8;
export const STAGE_INSET_X_U = 0.25; // (STAGE_WIDTH_U - KEYBOARD_WIDTH_U) / 2
export const RUNWAY_HEIGHT_U = 5.80;
export const KEYBOARD_TOP_U = 5.80;
export const SPAWN_Y_U = -1.0;
export const KEY_HEIGHT_U = 1.0;
export const KEY_GAP_U = 0.12;
export const KEY_INSET_U = 0.06; // KEY_GAP_U / 2
export const ROW_PITCH_U = 1.12;
export const ROW_TOP_Y_U: readonly [number, number, number, number, number] = [
  5.80,
  6.92,
  8.04,
  9.16,
  10.28,
];

// ============ 视口缩放与设备门断点 ============
export const VIEWPORT_PAD_X_PX = 48;
export const VIEWPORT_PAD_Y_PX = 120;
export const UNIT_PX_MIN = 34;
export const UNIT_PX_MAX = 60;
export const MIN_STAGE_VIEWPORT_HEIGHT_PX = 522; // Math.ceil(34 * 11.8 + 120)
export const MOBILE_BREAKPOINT_PX = 768;
export const TABLET_BREAKPOINT_PX = 1024;

// ============ 判定、物理与状态机 ============
export const HIT_BASE_SCORE = 100;
export const COMBO_TIER_GOOD = 10;
export const COMBO_TIER_PERFECT = 20;
export const COMBO_MILESTONE_STEP = 10;
export const WRONG_KEY_FLASH_MS = 180;
export const BLIND_FADE_START_PROGRESS = 0.20;
export const BLIND_FADE_END_PROGRESS = 0.30;
export const MIN_COLUMN_GAP_U = 1.6;
export const SAME_FINGER_GAP_MS = 450;
export const SAME_FINGER_CROSS_ROW_GAP_MS = 550;
export const MIN_SPAWN_TIME_MS = 300;
export const FINISHED_RESTART_COOLDOWN_MS = 300;
export const STAGE_1_GH_MIN_COUNT = 3;

// ============ 关卡与速度档位参数表 ============
export const STAGE_NOTE_COUNT = 60;
export const SPEED_ROUND_DURATION_MS = 60_000;
export const STAGE_6_FAST_BEAT_MS = 950;
export const STAGE_6_FAST_FALL_SPEED_U = 3.2;

export interface StageSpeedParam {
  readonly beatMs: number;
  readonly fallSpeedU: number;
}

export const STAGE_SPEED_PARAMS: Readonly<Record<StageSpeed, StageSpeedParam>> = {
  slow: { beatMs: 1350, fallSpeedU: 2.5 },
  medium: { beatMs: 1100, fallSpeedU: 3.2 },
  fast: { beatMs: 880, fallSpeedU: 4.0 },
};

export interface SpeedLevelParam {
  readonly beatMs: number;
  readonly fallSpeedU: number;
  readonly isBlind: boolean;
}

export const SPEED_LEVEL_PARAMS: Readonly<Record<SpeedLevel, SpeedLevelParam>> = {
  1: { beatMs: 1400, fallSpeedU: 2.4, isBlind: false },
  2: { beatMs: 1200, fallSpeedU: 2.8, isBlind: false },
  3: { beatMs: 1020, fallSpeedU: 3.2, isBlind: false },
  4: { beatMs: 880, fallSpeedU: 3.6, isBlind: false },
  5: { beatMs: 760, fallSpeedU: 4.1, isBlind: false },
  6: { beatMs: 660, fallSpeedU: 4.6, isBlind: false },
  7: { beatMs: 570, fallSpeedU: 5.2, isBlind: false },
  8: { beatMs: 490, fallSpeedU: 5.8, isBlind: false },
  9: { beatMs: 420, fallSpeedU: 6.5, isBlind: false },
  10: { beatMs: 620, fallSpeedU: 4.8, isBlind: true },
};

export const SPEED_CORE_CODES: readonly string[] = [
  'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP',
  'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL',
  'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM',
];

export const SPEED_PUNCTUATION_CODES: readonly string[] = ['Comma', 'Period', 'Semicolon', 'Slash'];
export const SPEED_SPACE_CODE = 'Space' as const;

export const STAGE_1_ANCHOR_CODES: readonly string[] = [
  'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon',
];

export const STAGE_1_EXTENDED_CODES: readonly string[] = [
  'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon',
];

export interface StageKeyPool {
  readonly codes: readonly string[];
}

export interface Stage1KeyPool extends StageKeyPool {
  readonly anchorCodes: readonly string[];
  readonly extendedCodes: readonly string[];
}

export type StageKeyPools = Readonly<
  Record<Exclude<StageId, 1>, StageKeyPool> & {
    readonly 1: Stage1KeyPool;
  }
>;

export const STAGE_1_KEY_POOL: Stage1KeyPool = {
  codes: STAGE_1_EXTENDED_CODES,
  anchorCodes: STAGE_1_ANCHOR_CODES,
  extendedCodes: STAGE_1_EXTENDED_CODES,
};

export const STAGE_KEY_POOLS: StageKeyPools = {
  1: STAGE_1_KEY_POOL,
  2: { codes: ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP'] },
  3: { codes: ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash', 'Space'] },
  4: { codes: [...SPEED_CORE_CODES, ...SPEED_PUNCTUATION_CODES, SPEED_SPACE_CODE] },
  5: {
    codes: [
      'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5',
      'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0',
      'Backspace', 'Enter',
    ],
  },
  6: { codes: ['Semicolon', 'Quote', 'Slash', 'Minus', 'Equal', 'BracketLeft', 'BracketRight'] },
};

// ============ 存储与徽章 ============
export const LEDGER_STORAGE_KEY = 'keyfall:ledger:v1';
export const LEDGER_SCHEMA_VERSION = 1 as const;
export const HEATMAP_REACTION_FAST_MS = 350;
export const HEATMAP_REACTION_RANGE_MS = 1050;
export const LEGACY_REACTION_BASELINE_MS = 700;
export const EWMA_ALPHA = 0.25;
export const CHECKIN_RETENTION_DAYS = 60;
export const CHECKIN_DISPLAY_DAYS = 14;
export const HEATMAP_MIN_ATTEMPTS = 3;
export const MASTERY_ACCURACY_THRESHOLD = 0.85;
export const PERFECT_BADGE_ACCURACY_THRESHOLD = 0.95;

// ============ 共享纯几何与同指间隔助手 ============
export function getRowTopYU(row: KeyRow): number {
  return ROW_TOP_Y_U[row];
}

export function getRowDropDistanceU(row: KeyRow): number {
  return ROW_TOP_Y_U[row] - SPAWN_Y_U;
}

export function getKeyVisualLeftU(xU: number): number {
  return STAGE_INSET_X_U + xU + KEY_INSET_U;
}

export function getKeyVisualWidthU(wU: number): number {
  return wU - KEY_GAP_U;
}

export function getKeyCenterXU(xU: number, wU: number): number {
  return STAGE_INSET_X_U + xU + wU / 2;
}

export function getSameFingerGapMs(rowA: KeyRow, rowB: KeyRow): number {
  return rowA === rowB ? SAME_FINGER_GAP_MS : SAME_FINGER_CROSS_ROW_GAP_MS;
}
