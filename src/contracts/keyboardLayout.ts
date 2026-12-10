import type { FingerHomeAnchor, FingerId, FingerSlotId, KeyDef, ResolvedOsMode } from './types';

function sameLabel(text: string): { mac: string; win: string } {
  return { mac: text, win: text };
}

const SHARED_ROWS_0_TO_3: readonly KeyDef[] = [
  // Row 0 (14 keys, sum wU = 15.0)
  { code: 'Backquote', row: 0, xU: 0, wU: 1, label: sameLabel('`'), fingerId: 'L_PINKY', colorToken: 'neutral', isDecor: true },
  { code: 'Digit1', row: 0, xU: 1, wU: 1, label: sameLabel('1'), fingerId: 'L_PINKY', colorToken: 'pinky', isDecor: false },
  { code: 'Digit2', row: 0, xU: 2, wU: 1, label: sameLabel('2'), fingerId: 'L_RING', colorToken: 'ring', isDecor: false },
  { code: 'Digit3', row: 0, xU: 3, wU: 1, label: sameLabel('3'), fingerId: 'L_MIDDLE', colorToken: 'middle', isDecor: false },
  { code: 'Digit4', row: 0, xU: 4, wU: 1, label: sameLabel('4'), fingerId: 'L_INDEX', colorToken: 'leftIndex', isDecor: false },
  { code: 'Digit5', row: 0, xU: 5, wU: 1, label: sameLabel('5'), fingerId: 'L_INDEX', colorToken: 'leftIndex', isDecor: false },
  { code: 'Digit6', row: 0, xU: 6, wU: 1, label: sameLabel('6'), fingerId: 'R_INDEX', colorToken: 'rightIndex', isDecor: false },
  { code: 'Digit7', row: 0, xU: 7, wU: 1, label: sameLabel('7'), fingerId: 'R_INDEX', colorToken: 'rightIndex', isDecor: false },
  { code: 'Digit8', row: 0, xU: 8, wU: 1, label: sameLabel('8'), fingerId: 'R_MIDDLE', colorToken: 'middle', isDecor: false },
  { code: 'Digit9', row: 0, xU: 9, wU: 1, label: sameLabel('9'), fingerId: 'R_RING', colorToken: 'ring', isDecor: false },
  { code: 'Digit0', row: 0, xU: 10, wU: 1, label: sameLabel('0'), fingerId: 'R_PINKY', colorToken: 'pinky', isDecor: false },
  { code: 'Minus', row: 0, xU: 11, wU: 1, label: sameLabel('-'), fingerId: 'R_PINKY', colorToken: 'pinky', isDecor: false },
  { code: 'Equal', row: 0, xU: 12, wU: 1, label: sameLabel('='), fingerId: 'R_PINKY', colorToken: 'pinky', isDecor: false },
  { code: 'Backspace', row: 0, xU: 13, wU: 2, label: { mac: 'delete', win: 'Backspace' }, fingerId: 'R_PINKY', colorToken: 'pinky', isDecor: false },

  // Row 1 (14 keys, sum wU = 15.0)
  { code: 'Tab', row: 1, xU: 0, wU: 1.5, label: { mac: 'tab', win: 'Tab' }, fingerId: 'L_PINKY', colorToken: 'neutral', isDecor: true },
  { code: 'KeyQ', row: 1, xU: 1.5, wU: 1, label: sameLabel('Q'), fingerId: 'L_PINKY', colorToken: 'pinky', isDecor: false },
  { code: 'KeyW', row: 1, xU: 2.5, wU: 1, label: sameLabel('W'), fingerId: 'L_RING', colorToken: 'ring', isDecor: false },
  { code: 'KeyE', row: 1, xU: 3.5, wU: 1, label: sameLabel('E'), fingerId: 'L_MIDDLE', colorToken: 'middle', isDecor: false },
  { code: 'KeyR', row: 1, xU: 4.5, wU: 1, label: sameLabel('R'), fingerId: 'L_INDEX', colorToken: 'leftIndex', isDecor: false },
  { code: 'KeyT', row: 1, xU: 5.5, wU: 1, label: sameLabel('T'), fingerId: 'L_INDEX', colorToken: 'leftIndex', isDecor: false },
  { code: 'KeyY', row: 1, xU: 6.5, wU: 1, label: sameLabel('Y'), fingerId: 'R_INDEX', colorToken: 'rightIndex', isDecor: false },
  { code: 'KeyU', row: 1, xU: 7.5, wU: 1, label: sameLabel('U'), fingerId: 'R_INDEX', colorToken: 'rightIndex', isDecor: false },
  { code: 'KeyI', row: 1, xU: 8.5, wU: 1, label: sameLabel('I'), fingerId: 'R_MIDDLE', colorToken: 'middle', isDecor: false },
  { code: 'KeyO', row: 1, xU: 9.5, wU: 1, label: sameLabel('O'), fingerId: 'R_RING', colorToken: 'ring', isDecor: false },
  { code: 'KeyP', row: 1, xU: 10.5, wU: 1, label: sameLabel('P'), fingerId: 'R_PINKY', colorToken: 'pinky', isDecor: false },
  { code: 'BracketLeft', row: 1, xU: 11.5, wU: 1, label: sameLabel('['), fingerId: 'R_PINKY', colorToken: 'pinky', isDecor: false },
  { code: 'BracketRight', row: 1, xU: 12.5, wU: 1, label: sameLabel(']'), fingerId: 'R_PINKY', colorToken: 'pinky', isDecor: false },
  { code: 'Backslash', row: 1, xU: 13.5, wU: 1.5, label: sameLabel('\\'), fingerId: 'R_PINKY', colorToken: 'neutral', isDecor: true },

  // Row 2 (13 keys, sum wU = 15.0)
  { code: 'CapsLock', row: 2, xU: 0, wU: 1.75, label: { mac: 'caps lock', win: 'Caps Lock' }, fingerId: 'L_PINKY', colorToken: 'neutral', isDecor: true },
  { code: 'KeyA', row: 2, xU: 1.75, wU: 1, label: sameLabel('A'), fingerId: 'L_PINKY', colorToken: 'pinky', isDecor: false },
  { code: 'KeyS', row: 2, xU: 2.75, wU: 1, label: sameLabel('S'), fingerId: 'L_RING', colorToken: 'ring', isDecor: false },
  { code: 'KeyD', row: 2, xU: 3.75, wU: 1, label: sameLabel('D'), fingerId: 'L_MIDDLE', colorToken: 'middle', isDecor: false },
  { code: 'KeyF', row: 2, xU: 4.75, wU: 1, label: sameLabel('F'), fingerId: 'L_INDEX', colorToken: 'leftIndex', isDecor: false, homingBump: true },
  { code: 'KeyG', row: 2, xU: 5.75, wU: 1, label: sameLabel('G'), fingerId: 'L_INDEX', colorToken: 'leftIndex', isDecor: false },
  { code: 'KeyH', row: 2, xU: 6.75, wU: 1, label: sameLabel('H'), fingerId: 'R_INDEX', colorToken: 'rightIndex', isDecor: false },
  { code: 'KeyJ', row: 2, xU: 7.75, wU: 1, label: sameLabel('J'), fingerId: 'R_INDEX', colorToken: 'rightIndex', isDecor: false, homingBump: true },
  { code: 'KeyK', row: 2, xU: 8.75, wU: 1, label: sameLabel('K'), fingerId: 'R_MIDDLE', colorToken: 'middle', isDecor: false },
  { code: 'KeyL', row: 2, xU: 9.75, wU: 1, label: sameLabel('L'), fingerId: 'R_RING', colorToken: 'ring', isDecor: false },
  { code: 'Semicolon', row: 2, xU: 10.75, wU: 1, label: sameLabel(';'), fingerId: 'R_PINKY', colorToken: 'pinky', isDecor: false },
  { code: 'Quote', row: 2, xU: 11.75, wU: 1, label: sameLabel("'"), fingerId: 'R_PINKY', colorToken: 'pinky', isDecor: false },
  { code: 'Enter', row: 2, xU: 12.75, wU: 2.25, label: { mac: 'return', win: 'Enter' }, fingerId: 'R_PINKY', colorToken: 'pinky', isDecor: false },

  // Row 3 (12 keys, sum wU = 15.0)
  { code: 'ShiftLeft', row: 3, xU: 0, wU: 2.25, label: { mac: 'shift', win: 'Shift' }, subLabel: { mac: '⇧' }, fingerId: 'L_PINKY', colorToken: 'neutral', isDecor: true },
  { code: 'KeyZ', row: 3, xU: 2.25, wU: 1, label: sameLabel('Z'), fingerId: 'L_PINKY', colorToken: 'pinky', isDecor: false },
  { code: 'KeyX', row: 3, xU: 3.25, wU: 1, label: sameLabel('X'), fingerId: 'L_RING', colorToken: 'ring', isDecor: false },
  { code: 'KeyC', row: 3, xU: 4.25, wU: 1, label: sameLabel('C'), fingerId: 'L_MIDDLE', colorToken: 'middle', isDecor: false },
  { code: 'KeyV', row: 3, xU: 5.25, wU: 1, label: sameLabel('V'), fingerId: 'L_INDEX', colorToken: 'leftIndex', isDecor: false },
  { code: 'KeyB', row: 3, xU: 6.25, wU: 1, label: sameLabel('B'), fingerId: 'L_INDEX', colorToken: 'leftIndex', isDecor: false },
  { code: 'KeyN', row: 3, xU: 7.25, wU: 1, label: sameLabel('N'), fingerId: 'R_INDEX', colorToken: 'rightIndex', isDecor: false },
  { code: 'KeyM', row: 3, xU: 8.25, wU: 1, label: sameLabel('M'), fingerId: 'R_INDEX', colorToken: 'rightIndex', isDecor: false },
  { code: 'Comma', row: 3, xU: 9.25, wU: 1, label: sameLabel(','), fingerId: 'R_MIDDLE', colorToken: 'middle', isDecor: false },
  { code: 'Period', row: 3, xU: 10.25, wU: 1, label: sameLabel('.'), fingerId: 'R_RING', colorToken: 'ring', isDecor: false },
  { code: 'Slash', row: 3, xU: 11.25, wU: 1, label: sameLabel('/'), fingerId: 'R_PINKY', colorToken: 'pinky', isDecor: false },
  { code: 'ShiftRight', row: 3, xU: 12.25, wU: 2.75, label: { mac: 'shift', win: 'Shift' }, subLabel: { mac: '⇧' }, fingerId: 'R_PINKY', colorToken: 'neutral', isDecor: true },
];

const SPACE_KEY: KeyDef = {
  code: 'Space',
  row: 4,
  xU: 3.75,
  wU: 6.25,
  label: { mac: '空格', win: '空格' },
  fingerId: 'THUMB',
  colorToken: 'thumb',
  isDecor: false,
};

// Row 4 Mac (8 keys, sum wU = 15.0)
const MAC_ROW_4: readonly KeyDef[] = [
  { code: 'ControlLeft', row: 4, xU: 0, wU: 1.25, label: { mac: 'control', win: 'Ctrl' }, subLabel: { mac: '⌃' }, fingerId: 'L_PINKY', colorToken: 'neutral', isDecor: true },
  { code: 'AltLeft', row: 4, xU: 1.25, wU: 1.25, label: { mac: 'option', win: 'Alt' }, subLabel: { mac: '⌥' }, fingerId: 'THUMB', colorToken: 'neutral', isDecor: true },
  { code: 'MetaLeft', row: 4, xU: 2.5, wU: 1.25, label: { mac: 'command', win: 'Win' }, subLabel: { mac: '⌘' }, fingerId: 'THUMB', colorToken: 'neutral', isDecor: true },
  SPACE_KEY,
  { code: 'MetaRight', row: 4, xU: 10.0, wU: 1.25, label: { mac: 'command', win: 'Win' }, subLabel: { mac: '⌘' }, fingerId: 'THUMB', colorToken: 'neutral', isDecor: true },
  { code: 'AltRight', row: 4, xU: 11.25, wU: 1.25, label: { mac: 'option', win: 'Alt' }, subLabel: { mac: '⌥' }, fingerId: 'THUMB', colorToken: 'neutral', isDecor: true },
  { code: 'Fn', row: 4, xU: 12.5, wU: 1.25, label: { mac: 'fn', win: 'Fn' }, fingerId: 'R_PINKY', colorToken: 'neutral', isDecor: true },
  { code: 'ControlRight', row: 4, xU: 13.75, wU: 1.25, label: { mac: 'control', win: 'Ctrl' }, subLabel: { mac: '⌃' }, fingerId: 'R_PINKY', colorToken: 'neutral', isDecor: true },
];

// Row 4 Win (8 keys, sum wU = 15.0)
const WIN_ROW_4: readonly KeyDef[] = [
  { code: 'ControlLeft', row: 4, xU: 0, wU: 1.25, label: { mac: 'control', win: 'Ctrl' }, subLabel: { mac: '⌃' }, fingerId: 'L_PINKY', colorToken: 'neutral', isDecor: true },
  { code: 'MetaLeft', row: 4, xU: 1.25, wU: 1.25, label: { mac: 'command', win: 'Win' }, subLabel: { mac: '⌘' }, fingerId: 'THUMB', colorToken: 'neutral', isDecor: true },
  { code: 'AltLeft', row: 4, xU: 2.5, wU: 1.25, label: { mac: 'option', win: 'Alt' }, subLabel: { mac: '⌥' }, fingerId: 'THUMB', colorToken: 'neutral', isDecor: true },
  SPACE_KEY,
  { code: 'AltRight', row: 4, xU: 10.0, wU: 1.25, label: { mac: 'option', win: 'Alt' }, subLabel: { mac: '⌥' }, fingerId: 'THUMB', colorToken: 'neutral', isDecor: true },
  { code: 'MetaRight', row: 4, xU: 11.25, wU: 1.25, label: { mac: 'command', win: 'Win' }, subLabel: { mac: '⌘' }, fingerId: 'THUMB', colorToken: 'neutral', isDecor: true },
  { code: 'ContextMenu', row: 4, xU: 12.5, wU: 1.25, label: { mac: 'menu', win: 'Menu' }, fingerId: 'R_PINKY', colorToken: 'neutral', isDecor: true },
  { code: 'ControlRight', row: 4, xU: 13.75, wU: 1.25, label: { mac: 'control', win: 'Ctrl' }, subLabel: { mac: '⌃' }, fingerId: 'R_PINKY', colorToken: 'neutral', isDecor: true },
];

export const KEYBOARD_LAYOUT_MAC: readonly KeyDef[] = [...SHARED_ROWS_0_TO_3, ...MAC_ROW_4];
export const KEYBOARD_LAYOUT_WIN: readonly KeyDef[] = [...SHARED_ROWS_0_TO_3, ...WIN_ROW_4];

export const KEY_BY_CODE_MAC: ReadonlyMap<string, KeyDef> = new Map(
  KEYBOARD_LAYOUT_MAC.map((key) => [key.code, key]),
);

export const KEY_BY_CODE_WIN: ReadonlyMap<string, KeyDef> = new Map(
  KEYBOARD_LAYOUT_WIN.map((key) => [key.code, key]),
);

export const PLAYABLE_KEY_MAP: ReadonlyMap<string, KeyDef> = new Map(
  KEYBOARD_LAYOUT_MAC.filter((key) => !key.isDecor).map((key) => [key.code, key]),
);

const homeCodes = [
  ['L_PINKY', 'KeyA'], ['L_RING', 'KeyS'], ['L_MIDDLE', 'KeyD'], ['L_INDEX', 'KeyF'],
  ['L_THUMB', 'Space'], ['R_THUMB', 'Space'],
  ['R_INDEX', 'KeyJ'], ['R_MIDDLE', 'KeyK'], ['R_RING', 'KeyL'], ['R_PINKY', 'Semicolon'],
] as const satisfies readonly (readonly [FingerSlotId, string])[];

export const FINGER_HOME_ANCHORS: readonly FingerHomeAnchor[] = homeCodes.map(([slotId, homeCode]) => {
  const key = PLAYABLE_KEY_MAP.get(homeCode);
  const expectedFinger = slotId === 'L_THUMB' || slotId === 'R_THUMB' ? 'THUMB' : slotId;
  if (!key || key.fingerId !== expectedFinger || key.colorToken === 'neutral') {
    throw new Error(`Invalid home key ${homeCode} for ${slotId}`);
  }
  return { slotId, homeCode, fingerId: key.fingerId, colorToken: key.colorToken };
});

export const FINGER_COLOR_BY_ID = Object.fromEntries(
  FINGER_HOME_ANCHORS.map(({ fingerId, colorToken }) => [fingerId, colorToken]),
) as Readonly<Record<FingerId, FingerHomeAnchor['colorToken']>>;

export const DECOR_KEY_CODES: ReadonlySet<string> = new Set([
  ...KEYBOARD_LAYOUT_MAC.filter((key) => key.isDecor).map((key) => key.code),
  ...KEYBOARD_LAYOUT_WIN.filter((key) => key.isDecor).map((key) => key.code),
]);

export function getKeyboardLayout(osMode: ResolvedOsMode): readonly KeyDef[] {
  return osMode === 'mac' ? KEYBOARD_LAYOUT_MAC : KEYBOARD_LAYOUT_WIN;
}

export function getKeyDef(code: string, osMode?: ResolvedOsMode): KeyDef | undefined {
  if (osMode === 'mac') {
    return KEY_BY_CODE_MAC.get(code);
  }
  if (osMode === 'win') {
    return KEY_BY_CODE_WIN.get(code);
  }
  return KEY_BY_CODE_MAC.get(code) ?? KEY_BY_CODE_WIN.get(code);
}
