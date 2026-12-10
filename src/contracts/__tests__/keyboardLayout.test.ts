import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DECOR_KEY_CODES,
  FINGER_COLOR_BY_ID,
  FINGER_HOME_ANCHORS,
  KEYBOARD_WIDTH_U,
  KEY_BY_CODE_MAC,
  KEY_BY_CODE_WIN,
  LEDGER_STORAGE_KEY,
  PLAYABLE_KEY_MAP,
  SAME_FINGER_CROSS_ROW_GAP_MS,
  SAME_FINGER_GAP_MS,
  SPAWN_Y_U,
  SPEED_PUNCTUATION_CODES,
  SPEED_CORE_CODES,
  SPEED_SPACE_CODE,
  STAGE_KEY_POOLS,
  getKeyCenterXU,
  getKeyDef,
  getKeyVisualLeftU,
  getKeyVisualWidthU,
  getKeyboardLayout,
  getRowDropDistanceU,
  getRowTopYU,
  getSameFingerGapMs,
} from '../index';
import type {
  FingerColorToken,
  FingerId,
  KeyDef,
  KeyRow,
  ResolvedOsMode,
  StageId,
} from '../index';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../../..');

// 严格对齐 .ai/ui-spec.md §1.4 的全量 61 键（双平台合并）色区真相表
const EXPECTED_COLOR_TOKENS: Readonly<Record<string, FingerColorToken>> = {
  // Row 0
  Backquote: 'neutral',
  Digit1: 'pinky',
  Digit2: 'ring',
  Digit3: 'middle',
  Digit4: 'leftIndex',
  Digit5: 'leftIndex',
  Digit6: 'rightIndex',
  Digit7: 'rightIndex',
  Digit8: 'middle',
  Digit9: 'ring',
  Digit0: 'pinky',
  Minus: 'pinky',
  Equal: 'pinky',
  Backspace: 'pinky',
  // Row 1
  Tab: 'neutral',
  KeyQ: 'pinky',
  KeyW: 'ring',
  KeyE: 'middle',
  KeyR: 'leftIndex',
  KeyT: 'leftIndex',
  KeyY: 'rightIndex',
  KeyU: 'rightIndex',
  KeyI: 'middle',
  KeyO: 'ring',
  KeyP: 'pinky',
  BracketLeft: 'pinky',
  BracketRight: 'pinky',
  Backslash: 'neutral',
  // Row 2
  CapsLock: 'neutral',
  KeyA: 'pinky',
  KeyS: 'ring',
  KeyD: 'middle',
  KeyF: 'leftIndex',
  KeyG: 'leftIndex',
  KeyH: 'rightIndex',
  KeyJ: 'rightIndex',
  KeyK: 'middle',
  KeyL: 'ring',
  Semicolon: 'pinky',
  Quote: 'pinky',
  Enter: 'pinky',
  // Row 3
  ShiftLeft: 'neutral',
  KeyZ: 'pinky',
  KeyX: 'ring',
  KeyC: 'middle',
  KeyV: 'leftIndex',
  KeyB: 'leftIndex',
  KeyN: 'rightIndex',
  KeyM: 'rightIndex',
  Comma: 'middle',
  Period: 'ring',
  Slash: 'pinky',
  ShiftRight: 'neutral',
  // Row 4
  ControlLeft: 'neutral',
  AltLeft: 'neutral',
  MetaLeft: 'neutral',
  Space: 'thumb',
  MetaRight: 'neutral',
  AltRight: 'neutral',
  Fn: 'neutral',
  ContextMenu: 'neutral',
  ControlRight: 'neutral',
};

// 严格对齐 .ai/plan.md §2.3 Row 0–4 的全部 48 个可玩键（!isDecor）逐键指法真相表
const EXPECTED_PLAYABLE_FINGERS: Readonly<Record<string, FingerId>> = {
  // Row 0 (13 playable keys)
  Digit1: 'L_PINKY',
  Digit2: 'L_RING',
  Digit3: 'L_MIDDLE',
  Digit4: 'L_INDEX',
  Digit5: 'L_INDEX',
  Digit6: 'R_INDEX',
  Digit7: 'R_INDEX',
  Digit8: 'R_MIDDLE',
  Digit9: 'R_RING',
  Digit0: 'R_PINKY',
  Minus: 'R_PINKY',
  Equal: 'R_PINKY',
  Backspace: 'R_PINKY',
  // Row 1 (12 playable keys)
  KeyQ: 'L_PINKY',
  KeyW: 'L_RING',
  KeyE: 'L_MIDDLE',
  KeyR: 'L_INDEX',
  KeyT: 'L_INDEX',
  KeyY: 'R_INDEX',
  KeyU: 'R_INDEX',
  KeyI: 'R_MIDDLE',
  KeyO: 'R_RING',
  KeyP: 'R_PINKY',
  BracketLeft: 'R_PINKY',
  BracketRight: 'R_PINKY',
  // Row 2 (12 playable keys)
  KeyA: 'L_PINKY',
  KeyS: 'L_RING',
  KeyD: 'L_MIDDLE',
  KeyF: 'L_INDEX',
  KeyG: 'L_INDEX',
  KeyH: 'R_INDEX',
  KeyJ: 'R_INDEX',
  KeyK: 'R_MIDDLE',
  KeyL: 'R_RING',
  Semicolon: 'R_PINKY',
  Quote: 'R_PINKY',
  Enter: 'R_PINKY',
  // Row 3 (10 playable keys)
  KeyZ: 'L_PINKY',
  KeyX: 'L_RING',
  KeyC: 'L_MIDDLE',
  KeyV: 'L_INDEX',
  KeyB: 'L_INDEX',
  KeyN: 'R_INDEX',
  KeyM: 'R_INDEX',
  Comma: 'R_MIDDLE',
  Period: 'R_RING',
  Slash: 'R_PINKY',
  // Row 4 (1 playable key)
  Space: 'THUMB',
};

function groupByRow(layout: readonly KeyDef[]): Map<KeyRow, KeyDef[]> {
  const rows = new Map<KeyRow, KeyDef[]>([
    [0, []],
    [1, []],
    [2, []],
    [3, []],
    [4, []],
  ]);
  for (const key of layout) {
    rows.get(key.row)?.push(key);
  }
  return rows;
}

describe('60% ANSI 61 键布局与共享几何契约', () => {
  it('derives the ten ordered home anchors and all nine finger colors from the playable keys', () => {
    expect(FINGER_HOME_ANCHORS.map(({ slotId, homeCode, fingerId, colorToken }) =>
      [slotId, homeCode, fingerId, colorToken],
    )).toEqual([
      ['L_PINKY', 'KeyA', 'L_PINKY', 'pinky'],
      ['L_RING', 'KeyS', 'L_RING', 'ring'],
      ['L_MIDDLE', 'KeyD', 'L_MIDDLE', 'middle'],
      ['L_INDEX', 'KeyF', 'L_INDEX', 'leftIndex'],
      ['L_THUMB', 'Space', 'THUMB', 'thumb'],
      ['R_THUMB', 'Space', 'THUMB', 'thumb'],
      ['R_INDEX', 'KeyJ', 'R_INDEX', 'rightIndex'],
      ['R_MIDDLE', 'KeyK', 'R_MIDDLE', 'middle'],
      ['R_RING', 'KeyL', 'R_RING', 'ring'],
      ['R_PINKY', 'Semicolon', 'R_PINKY', 'pinky'],
    ]);
    for (const { homeCode, fingerId, colorToken } of FINGER_HOME_ANCHORS) {
      expect(PLAYABLE_KEY_MAP.get(homeCode)).toMatchObject({ fingerId, colorToken });
    }
    expect(FINGER_COLOR_BY_ID).toEqual({
      L_PINKY: 'pinky', L_RING: 'ring', L_MIDDLE: 'middle', L_INDEX: 'leftIndex',
      THUMB: 'thumb', R_INDEX: 'rightIndex', R_MIDDLE: 'middle', R_RING: 'ring', R_PINKY: 'pinky',
    });
  });

  it.each<ResolvedOsMode>(['mac', 'win'])(
    '%s 平台返回精确 61 键且 5 行每行宽度之和精确等于 15.0u',
    (osMode) => {
      const layout = getKeyboardLayout(osMode);
      expect(layout).toHaveLength(61);

      const uniqueCodes = new Set(layout.map((k) => k.code));
      expect(uniqueCodes.size).toBe(61);

      const rows = groupByRow(layout);
      expect(rows.get(0)?.length).toBe(14);
      expect(rows.get(1)?.length).toBe(14);
      expect(rows.get(2)?.length).toBe(13);
      expect(rows.get(3)?.length).toBe(12);
      expect(rows.get(4)?.length).toBe(8);

      for (const rowIndex of [0, 1, 2, 3, 4] as const) {
        const keys = rows.get(rowIndex) ?? [];
        const widthSum = keys.reduce((acc, k) => acc + k.wU, 0);
        expect(widthSum).toBeCloseTo(KEYBOARD_WIDTH_U, 9);
      }
    },
  );

  it('Mac 与 Win 底排 8 键物理键码、标注与 Backspace/Enter 双平台标注精确一致', () => {
    const macRow4 = getKeyboardLayout('mac').filter((k) => k.row === 4);
    expect(macRow4.map((k) => `${k.code}(${k.label.mac})`)).toEqual([
      'ControlLeft(control)',
      'AltLeft(option)',
      'MetaLeft(command)',
      'Space(空格)',
      'MetaRight(command)',
      'AltRight(option)',
      'Fn(fn)',
      'ControlRight(control)',
    ]);

    const winRow4 = getKeyboardLayout('win').filter((k) => k.row === 4);
    expect(winRow4.map((k) => `${k.code}(${k.label.win})`)).toEqual([
      'ControlLeft(Ctrl)',
      'MetaLeft(Win)',
      'AltLeft(Alt)',
      'Space(空格)',
      'AltRight(Alt)',
      'MetaRight(Win)',
      'ContextMenu(Menu)',
      'ControlRight(Ctrl)',
    ]);

    expect(getKeyDef('Backspace', 'mac')?.label.mac).toBe('delete');
    expect(getKeyDef('Backspace', 'win')?.label.win).toBe('Backspace');
    expect(getKeyDef('Enter', 'mac')?.label.mac).toBe('return');
    expect(getKeyDef('Enter', 'win')?.label.win).toBe('Enter');
  });

  it('Space 槽位在双平台恒为 [3.75, 10.00]，且 KeyF/KeyJ 为唯一 homingBump', () => {
    for (const osMode of ['mac', 'win'] as const) {
      const space = getKeyDef('Space', osMode);
      expect(space).toBeDefined();
      expect(space?.xU).toBe(3.75);
      expect((space?.xU ?? 0) + (space?.wU ?? 0)).toBe(10.0);

      const layout = getKeyboardLayout(osMode);
      const homingCodes = layout.filter((k) => k.homingBump === true).map((k) => k.code);
      expect(homingCodes).toEqual(['KeyF', 'KeyJ']);
    }
  });

  it('全部 61 键 colorToken 与 ui-spec §1.4 逐键一致，且左右食指色区区分', () => {
    for (const osMode of ['mac', 'win'] as const) {
      for (const key of getKeyboardLayout(osMode)) {
        expect(key.colorToken).toBe(EXPECTED_COLOR_TOKENS[key.code]);
      }
    }

    const keyF = PLAYABLE_KEY_MAP.get('KeyF');
    const keyJ = PLAYABLE_KEY_MAP.get('KeyJ');
    expect(keyF?.fingerId).toBe('L_INDEX');
    expect(keyJ?.fingerId).toBe('R_INDEX');
    expect(keyF?.colorToken).toBe('leftIndex');
    expect(keyJ?.colorToken).toBe('rightIndex');
    expect(keyF?.colorToken).not.toBe(keyJ?.colorToken);
  });

  it('全部 48 个可玩键（!isDecor）的 fingerId 与 plan.md §2.3 Row 0–4 逐键精确一致', () => {
    expect(Object.keys(EXPECTED_PLAYABLE_FINGERS)).toHaveLength(48);
    expect(PLAYABLE_KEY_MAP.size).toBe(48);

    for (const osMode of ['mac', 'win'] as const) {
      const playableKeys = getKeyboardLayout(osMode).filter((k) => !k.isDecor);
      expect(playableKeys).toHaveLength(48);

      for (const key of playableKeys) {
        expect(EXPECTED_PLAYABLE_FINGERS[key.code]).toBeDefined();
        expect(key.fingerId).toBe(EXPECTED_PLAYABLE_FINGERS[key.code]);
        expect(PLAYABLE_KEY_MAP.get(key.code)?.fingerId).toBe(
          EXPECTED_PLAYABLE_FINGERS[key.code],
        );
      }
    }
  });

  it('STAGE_KEY_POOLS[1] 挂载冻结字段 anchorCodes/extendedCodes，且全部可下落键池与 DECOR_KEY_CODES 零交集', () => {
    expect(SPEED_PUNCTUATION_CODES).toEqual(['Comma', 'Period', 'Semicolon', 'Slash']);
    expect(STAGE_KEY_POOLS[3].codes).toEqual(['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash', 'Space']);
    expect(STAGE_KEY_POOLS[4].codes).toEqual([...SPEED_CORE_CODES, ...SPEED_PUNCTUATION_CODES, 'Space']);
    expect(STAGE_KEY_POOLS[6].codes).toEqual(['Semicolon', 'Quote', 'Slash', 'Minus', 'Equal', 'BracketLeft', 'BracketRight']);
    const stage1 = STAGE_KEY_POOLS[1];
    expect(stage1.anchorCodes).toEqual([
      'KeyA',
      'KeyS',
      'KeyD',
      'KeyF',
      'KeyJ',
      'KeyK',
      'KeyL',
      'Semicolon',
    ]);
    expect(stage1.anchorCodes).toHaveLength(8);
    expect(stage1.anchorCodes).not.toContain('KeyG');
    expect(stage1.anchorCodes).not.toContain('KeyH');

    expect(stage1.extendedCodes).toEqual([
      'KeyA',
      'KeyS',
      'KeyD',
      'KeyF',
      'KeyG',
      'KeyH',
      'KeyJ',
      'KeyK',
      'KeyL',
      'Semicolon',
    ]);
    expect(stage1.extendedCodes).toHaveLength(10);
    expect(stage1.extendedCodes).toContain('KeyG');
    expect(stage1.extendedCodes).toContain('KeyH');
    expect(stage1.codes).toEqual(stage1.extendedCodes);

    const allPlayablePoolCodes = new Set<string>([
      ...stage1.anchorCodes,
      ...stage1.extendedCodes,
      ...SPEED_CORE_CODES,
      ...SPEED_PUNCTUATION_CODES,
      SPEED_SPACE_CODE,
    ]);
    for (const stage of [1, 2, 3, 4, 5, 6] as StageId[]) {
      expect(STAGE_KEY_POOLS[stage].codes.length).toBeGreaterThan(0);
      for (const code of STAGE_KEY_POOLS[stage].codes) {
        allPlayablePoolCodes.add(code);
      }
    }

    for (const code of allPlayablePoolCodes) {
      expect(DECOR_KEY_CODES.has(code)).toBe(false);
      expect(PLAYABLE_KEY_MAP.has(code)).toBe(true);
    }
  });

  it('任意行内相邻两键槽位零重叠且无缝覆盖 [0, 15.0]，全 61 键满足横向几何守恒', () => {
    for (const osMode of ['mac', 'win'] as const) {
      const layout = getKeyboardLayout(osMode);
      const rows = groupByRow(layout);

      for (const rowIndex of [0, 1, 2, 3, 4] as const) {
        const keys = rows.get(rowIndex) ?? [];
        let cursor = 0;
        for (const key of keys) {
          expect(Math.abs(key.xU - cursor)).toBeLessThan(1e-9);
          cursor = key.xU + key.wU;
        }
        expect(Math.abs(cursor - KEYBOARD_WIDTH_U)).toBeLessThan(1e-9);
      }

      for (const key of layout) {
        const reconstructedCenter =
          getKeyVisualLeftU(key.xU) + getKeyVisualWidthU(key.wU) / 2;
        const expectedCenter = getKeyCenterXU(key.xU, key.wU);
        expect(Math.abs(reconstructedCenter - expectedCenter)).toBeLessThan(1e-9);
      }
    }

    // u = 50px 下 Space 未独立取整的连续像素基准校验
    const space = PLAYABLE_KEY_MAP.get('Space');
    expect(space).toBeDefined();
    const u = 50;
    const leftPx = getKeyVisualLeftU(space!.xU) * u;
    const widthPx = getKeyVisualWidthU(space!.wU) * u;
    const centerPx = getKeyCenterXU(space!.xU, space!.wU) * u;
    expect(leftPx).toBeCloseTo(203, 9);
    expect(widthPx).toBeCloseTo(306.5, 9);
    expect(centerPx).toBeCloseTo(356.25, 9);
    expect(leftPx + widthPx / 2).toBeCloseTo(centerPx, 9);
  });

  it('PLAYABLE_KEY_MAP 在 Mac 与 Win 双平台间键集合与几何 100% 等价', () => {
    const macPlayable = getKeyboardLayout('mac').filter((k) => !k.isDecor);
    const winPlayable = getKeyboardLayout('win').filter((k) => !k.isDecor);

    expect(macPlayable).toHaveLength(winPlayable.length);
    expect(PLAYABLE_KEY_MAP.size).toBe(macPlayable.length);

    for (const macKey of macPlayable) {
      const winKey = KEY_BY_CODE_WIN.get(macKey.code);
      const mapKey = PLAYABLE_KEY_MAP.get(macKey.code);
      expect(winKey).toBeDefined();
      expect(mapKey).toBeDefined();
      expect(KEY_BY_CODE_MAC.get(macKey.code)).toEqual(macKey);
      expect(winKey).toEqual(macKey);
      expect(mapKey).toEqual(macKey);
    }
  });

  it('纵向落距、渐隐安全边界与动态同指安全间隔公式正确', () => {
    expect(getRowTopYU(0)).toBe(5.80);
    expect(getRowTopYU(4)).toBe(10.28);
    expect(getRowDropDistanceU(0)).toBeCloseTo(6.80, 9);
    expect(getRowDropDistanceU(4)).toBeCloseTo(11.28, 9);

    // 最深行 Space (Row 4) 下落进度 p = 0.30 时键帽底边 = SPAWN_Y_U + 0.3 * drop + 1.0 = 3.384u < 5.68u
    const spaceFadeEndBottomU = SPAWN_Y_U + 0.3 * getRowDropDistanceU(4) + 1.0;
    expect(spaceFadeEndBottomU).toBeCloseTo(3.384, 9);
    expect(spaceFadeEndBottomU).toBeLessThan(5.68);

    expect(getSameFingerGapMs(2, 2)).toBe(SAME_FINGER_GAP_MS);
    expect(getSameFingerGapMs(1, 2)).toBe(SAME_FINGER_CROSS_ROW_GAP_MS);
  });
});

function extractInlineHeadScript(htmlFileName: string): string {
  const htmlPath = path.join(PROJECT_ROOT, htmlFileName);
  const html = fs.readFileSync(htmlPath, 'utf8');

  // 严禁包含外部 URL
  expect(html).not.toMatch(/https?:\/\/|src\s*=\s*["']\/\/|href\s*=\s*["']\/\//i);

  const headMatch = html.match(/<head>([\s\S]*?)<\/head>/i);
  expect(headMatch).not.toBeNull();
  const scriptMatch = headMatch![1]?.match(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/i);
  expect(scriptMatch).not.toBeNull();

  const code = (scriptMatch![1] ?? '').trim();
  const nonEmptyLines = code.split('\n').filter((line) => line.trim().length > 0);
  expect(nonEmptyLines.length).toBeLessThan(15);
  return code;
}

function runInlineThemeScript(
  scriptCode: string,
  options: {
    getItem: (key: string) => string | null;
    matchMediaDark?: boolean | 'missing';
  },
): string | undefined {
  const dataset: Record<string, string> = {};
  const fakeDocument = {
    documentElement: { dataset },
  };
  const fakeLocalStorage = {
    getItem: options.getItem,
  };
  const fakeWindow =
    options.matchMediaDark === 'missing'
      ? {}
      : {
          matchMedia: (query: string) => ({
            matches:
              query === '(prefers-color-scheme: dark)'
                ? Boolean(options.matchMediaDark)
                : false,
          }),
        };

  const runner = new Function('window', 'document', 'localStorage', scriptCode);
  runner(fakeWindow, fakeDocument, fakeLocalStorage);
  return dataset.theme;
}

describe.each(['index.html', 'preview.html'])(
  '%s G11 防白屏内联主题脚本行为',
  (htmlFileName) => {
    const scriptCode = extractInlineHeadScript(htmlFileName);

    it('preferences.theme === "dark" 时同步写入 data-theme="dark"', () => {
      const theme = runInlineThemeScript(scriptCode, {
        getItem: (key) =>
          key === LEDGER_STORAGE_KEY
            ? JSON.stringify({ schemaVersion: 1, preferences: { theme: 'dark' } })
            : null,
        matchMediaDark: false,
      });
      expect(theme).toBe('dark');
    });

    it('preferences.theme === "system" 且系统偏好深色时写入 data-theme="dark"', () => {
      const theme = runInlineThemeScript(scriptCode, {
        getItem: (key) =>
          key === LEDGER_STORAGE_KEY
            ? JSON.stringify({ schemaVersion: 1, preferences: { theme: 'system' } })
            : null,
        matchMediaDark: true,
      });
      expect(theme).toBe('dark');
    });

    it('preferences.theme === "system" 且系统偏好浅色或 matchMedia 缺失时写入 data-theme="light"', () => {
      const lightTheme = runInlineThemeScript(scriptCode, {
        getItem: () => null,
        matchMediaDark: false,
      });
      expect(lightTheme).toBe('light');

      const fallbackTheme = runInlineThemeScript(scriptCode, {
        getItem: () => null,
        matchMediaDark: 'missing',
      });
      expect(fallbackTheme).toBe('light');
    });

    it('系统偏好深色时 getItem() 返回 null 按 system 得 "dark"，返回空字符串 "" 视作损坏 JSON 静默回退 "light"', () => {
      const missingTheme = runInlineThemeScript(scriptCode, {
        getItem: () => null,
        matchMediaDark: true,
      });
      expect(missingTheme).toBe('dark');

      const emptyStringTheme = runInlineThemeScript(scriptCode, {
        getItem: () => '',
        matchMediaDark: true,
      });
      expect(emptyStringTheme).toBe('light');
    });

    it('localStorage 内容为损坏 JSON 时不抛错并静默回退 "light"', () => {
      const theme = runInlineThemeScript(scriptCode, {
        getItem: () => '{invalid-json',
        matchMediaDark: true,
      });
      expect(theme).toBe('light');
    });

    it('localStorage.getItem 抛出 SecurityError 时不抛错并静默回退 "light"', () => {
      const theme = runInlineThemeScript(scriptCode, {
        getItem: () => {
          throw new DOMException('Blocked by browser privacy settings', 'SecurityError');
        },
        matchMediaDark: true,
      });
      expect(theme).toBe('light');
    });
  },
);
