import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { filesUnder, networkIssues } from './networkGate';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { soundEngine } from '../audio';
import {
  FINISHED_RESTART_COOLDOWN_MS,
  getKeyDef,
  LEDGER_STORAGE_KEY,
  SPEED_CORE_CODES,
  SPEED_PUNCTUATION_CODES,
  STAGE_KEY_POOLS,
} from '../contracts';
import { GameEngine, generateChart } from '../engine';
import { config } from '../engine/__tests__/fixtures';
import { loadLedger } from '../storage';
import { copy, roundTitle } from '../ui';
import { mediaStub } from '../ui/__tests__/fixtures';

let now = 0;
let nextFrame = 0;
const frames = new Map<number, FrameRequestCallback>();
function advance(ms: number) {
  now += ms;
  act(() => {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach((callback) => callback(now));
  });
}
function key(code: string, options: KeyboardEventInit = {}, target: EventTarget = document.body) {
  const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...options });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}
function release(code: string) {
  fireEvent.keyUp(document.body, { code });
}
function home() {
  key('KeyF');
  key('KeyJ');
  release('KeyF');
  release('KeyJ');
}
function finish() {
  advance(150_000);
  expect(screen.getByRole('heading', { name: copy.finished })).toBeTruthy();
}
function button(name: string) {
  return screen.getByRole('button', { name });
}
function click(name: string) {
  fireEvent.click(button(name));
}
function select(group: string, name: string) {
  fireEvent.click(within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name }));
}
function gameStatus(root: Document) {
  return root.querySelector('.kf-shell > .kf-sr[role="status"]')!;
}
function phase(expected: keyof typeof copy.phases) {
  expect(gameStatus(document).textContent).toContain(copy.phases[expected]);
}
function pressButton(name: string) {
  const control = button(name);
  fireEvent.pointerDown(control);
  fireEvent.click(control);
}
function resize(width: number, height: number) {
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', height);
  fireEvent(window, new Event('resize'));
}
function mount() {
  return render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

let productionFiles: string[] | undefined;
function buildProduction() {
  if (productionFiles) return productionFiles;
  const require = createRequire(import.meta.url);
  const vite = join(dirname(require.resolve('vite/package.json')), 'bin/vite.js');
  execFileSync(process.execPath, [vite, 'build'], {
    stdio: 'pipe',
    env: { ...process.env, NODE_ENV: 'production' },
  });
  return (productionFiles = filesUnder('dist', true));
}

function openProductionTab() {
  const bundle = readFileSync(buildProduction().find((file) => file.endsWith('.js'))!, 'utf8');
  const require = createRequire(import.meta.url);
  const { JSDOM } = require('jsdom') as {
    JSDOM: new (html: string, options: object) => { window: Window & typeof globalThis };
  };
  const tokens = readFileSync('src/styles/tokens.css', 'utf8');
  const { window: tab } = new JSDOM(`<style>${tokens}</style><div id="root"></div>`, {
    runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://keyfall.test/',
  });
  let time = 0;
  const callbacks = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  Object.defineProperties(tab, {
    Date: { value: Date },
    localStorage: { value: localStorage },
    innerWidth: { value: 1440 },
    innerHeight: { value: 600 },
    matchMedia: { value: window.matchMedia },
    requestAnimationFrame: { value: (cb: FrameRequestCallback) => {
      callbacks.set(++frameId, cb);
      return frameId;
    } },
    cancelAnimationFrame: { value: (id: number) => callbacks.delete(id) },
  });
  Object.defineProperty(tab.performance, 'now', { value: () => time });
  tab.Math.random = () => 0.5;
  tab.eval(bundle);
  const view = within(tab.document.body);
  function press(code: string, type = 'keydown') {
    (tab.document.activeElement ?? tab.document.body).dispatchEvent(
      new tab.KeyboardEvent(type, { code, bubbles: true, cancelable: true }),
    );
  }
  return {
    document: tab.document,
    close: () => tab.close(),
    click: (name: string) => view.getByRole<HTMLButtonElement>('button', { name }).click(),
    posture: () => view.queryByRole('dialog', { name: copy.postureTitle }),
    result: () => view.queryByRole('heading', { name: copy.finished }),
    select: (group: string, name: string) =>
      within(view.getByRole('radiogroup', { name: group })).getByRole<HTMLButtonElement>('radio', { name }).click(),
    status: () => gameStatus(tab.document).textContent,
    press,
    home() {
      press('KeyF'); press('KeyJ');
      press('KeyF', 'keyup'); press('KeyJ', 'keyup');
    },
    advanceTo(ms: number) {
      time = ms;
      const pending = [...callbacks.values()];
      callbacks.clear();
      pending.forEach((callback) => callback(time));
    },
  };
}

const stageOneNotes = generateChart(config, 0.5 * 2 ** 32).notes;
async function finishPerfectStageOne(tab: ReturnType<typeof openProductionTab>) {
  for (const note of stageOneNotes) {
    tab.advanceTo(note.hitTimeMs - 1);
    tab.press(note.code);
    tab.press(note.code, 'keyup');
  }
  tab.advanceTo(150_000);
  await vi.waitFor(() => expect(tab.result()).toBeTruthy());
}

beforeEach(() => {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  vi.stubGlobal('localStorage', frame.contentWindow!.localStorage);
  frame.remove();
  localStorage.clear();
  now = 0;
  frames.clear();
  mediaStub();
  resize(1440, 600);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('完整对局', () => {
  it('按物理 KeyF 命中，后台冻结，首局结算和次局对比都来自真实账本', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const chart = generateChart(config, 0.5 * 2 ** 32);
    const note = chart.notes.find((n) => n.code === 'KeyF')!;
    const hits = vi.spyOn(soundEngine, 'playHit');
    const finishSound = vi.spyOn(soundEngine, 'playFinish');
    const view = mount();
    phase('ready');
    expect(screen.getByRole('heading', { name: '第 1 关 · 基准大本营' })).toBeTruthy();
    home();
    phase('playing');
    advance(note.hitTimeMs - 1);
    key('KeyF', { key: 'Process', isComposing: true });
    expect(document.querySelector('[data-kf-feedback-layer] [data-active]')).toBeTruthy();
    expect(hits).toHaveBeenCalledWith(1);
    advance(0);
    const afterHit = document.querySelector('.kf-hud-progress')!.textContent;
    expect(afterHit).toBe(chart.notes.indexOf(note) + 1 + ' / 60');
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    phase('paused');
    expect(document.querySelector('.kf-key[data-pressed]')).toBeNull();
    advance(5000);
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    phase('paused');
    home();
    advance(0);
    expect(document.querySelector('.kf-hud-progress')!.textContent).toBe(afterHit);
    finish();
    expect(screen.getByText(copy.firstNote)).toBeTruthy();
    expect(finishSound).toHaveBeenCalledTimes(1);
    expect(view.container.querySelectorAll('[role="img"][data-level]')).toHaveLength(26);
    expect(view.container.querySelectorAll('[data-today]')).toHaveLength(14);
    expect(view.container.querySelector('[data-today="true"][data-done="true"]')).toBeTruthy();
    expect(loadLedger().ledger.keyStats.KeyF?.hits).toBe(1);
    expect(loadLedger().ledger.totalRounds).toBe(1);
    home();
    phase('finished');
    advance(301);
    home();
    phase('playing');
    finish();
    expect(screen.getByText(/首局（第 1 关/)).toBeTruthy();
    click(copy.restart);
    phase('ready');
    home();
    finish();
    click(copy.nextStage);
    phase('ready');
    expect(loadLedger().ledger.preferences.lastStage).toBe(2);
  });

  it.each([null, 0, 247])('实局从生成到结算，平均反应为 %s', (reactionMs) => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const first = generateChart(config, 0.5 * 2 ** 32).notes[0]!;
    mount();
    home();
    if (reactionMs !== null) {
      advance(first.spawnTimeMs + reactionMs);
      key(first.code);
      release(first.code);
      const flower = document.querySelector<HTMLElement>('[data-kf-feedback-layer] [data-active]')!;
      expect(flower).toBeTruthy();
      if (reactionMs === 0) {
        const u = parseFloat(document.querySelector<HTMLElement>('[data-kf-stage]')!.style.getPropertyValue('--u'));
        expect(flower.style.transform).toContain(', ' + (-u) + 'px, 0)');
      }
    }
    finish();
    const stats = document.querySelector('.kf-stats')!;
    expect(stats.children[0]!.textContent).toBe(reactionMs === null ? '命中 0' : '命中 1');
    expect(stats.children[4]!.textContent).toBe('平均反应 ' + (reactionMs === null ? '—' : reactionMs + 'ms'));
  });

  it.each(['stages', 'speed'] as const)('在 %s 连续命中跨两档，超时断连并保存六项统计', (mode) => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const hits = vi.spyOn(soundEngine, 'playHit');
    const miss = vi.spyOn(soundEngine, 'playSoftMiss');
    const chart = generateChart({ ...config, mode }, 0.5 * 2 ** 32);
    mount();
    if (mode === 'speed') select(copy.mode, copy.speed);
    home();
    // A press between two animation frames must use its own timestamp.
    for (const [i, n] of chart.notes.slice(0, 21).entries()) {
      advance(n.hitTimeMs - now - 20);
      now += 10;
      key(n.code);
      release(n.code);
      expect(hits).toHaveBeenNthCalledWith(i + 1, i + 1);
      advance(0);
      expect(document.querySelector('.kf-combo-tier')!.textContent)
        .toBe(i < 9 ? '' : i < 19 ? 'GOOD' : 'PERFECT');
    }
    advance(chart.notes[21]!.hitTimeMs - now);
    expect(miss).toHaveBeenCalled();
    expect(document.querySelector('.kf-combo-tier')!.textContent).toBe('');
    finish();
    const stats = Array.from(document.querySelectorAll('.kf-stats > span'), el => el.textContent);
    expect(stats).toEqual(['命中 21', '错过 ' + (chart.notes.length - 21), '误触 0', '最大连击 21',
      expect.stringMatching(/^平均反应 \d+ms$/), expect.stringMatching(/^得分 \d+$/)]);
    expect(document.querySelectorAll('[role="img"][data-level]')).toHaveLength(26);
  });

  it('重载偏好后准备态和实键池一致，含两组独立开关', () => {
    let view = mount();
    const preview = () => Array.from(document.querySelectorAll('.kf-pool-preview > span'), el => el.textContent);
    for (const stage of [3, 4, 6] as const) {
      select(copy.stage, String(stage));
      expect(preview()).toEqual(STAGE_KEY_POOLS[stage].codes.map(c => getKeyDef(c)!.label.win));
    }
    select(copy.mode, copy.speed);
    for (const [punctuation, space] of [[false, false], [true, false], [false, true], [true, true]]) {
      for (const [label, value] of [[copy.includePunctuation, punctuation], [copy.includeSpace, space]] as const)
        if (button(label).getAttribute('aria-pressed') !== String(value)) click(label);
      view.unmount();
      view = mount();
      const allowed = [...SPEED_CORE_CODES, ...(punctuation ? SPEED_PUNCTUATION_CODES : []), ...(space ? ['Space'] : [])];
      expect(preview()).toEqual(allowed.map(c => getKeyDef(c)!.label.win));
      expect(loadLedger().ledger.preferences).toMatchObject({ speedIncludePunctuation: punctuation, speedIncludeSpace: space });
    }
  });

  it('每项配置在 playing 切换都回准备态，偏好立即生效，放弃不入账', () => {
    mount();
    home();
    select(copy.os, 'Mac');
    phase('playing');
    expect(document.querySelector('[data-code="MetaLeft"]')?.textContent).toContain('command');
    click(copy.mute);
    phase('playing');
    expect(soundEngine.isMuted()).toBe(true);
    click(copy.theme);
    phase('playing');
    expect(document.documentElement.dataset.theme).toBe('dark');
    for (const change of [
      () => select(copy.stage, '2'),
      () => select(copy.pace, copy.fast),
      () => select(copy.mode, copy.speed),
      () => select(copy.level, '9'),
      () => click(copy.includePunctuation),
      () => click(copy.includeSpace),
    ]) {
      change();
      phase('ready');
      home();
      phase('playing');
    }
    click(copy.ledger);
    phase('paused');
    home();
    phase('paused');
    fireEvent.pointerDown(button(copy.ledger));
    fireEvent.click(button(copy.ledger));
    expect(screen.queryByRole('complementary')).toBeNull();
    click(copy.abort);
    phase('ready');
    const { ledger } = loadLedger();
    expect(ledger.totalRounds).toBe(0);
    expect(ledger.checkInDates).toEqual([]);
    expect(ledger.preferences).toMatchObject({
      lastMode: 'speed',
      lastStage: 2,
      lastSpeedLevel: 9,
      lastStageSpeed: 'fast',
      speedIncludeSpace: true,
      speedIncludePunctuation: true,
      osMode: 'mac',
      theme: 'dark',
      muted: true,
    });
    home();
    finish();
    click(copy.nextLevel);
    phase('ready');
    expect(loadLedger().ledger.preferences.lastSpeedLevel).toBe(10);
  });

  it('舞台六次 Space 全部拦截且只判一次，组合键与控件激活放行', () => {
    mount();
    home();
    const dispatch = vi.spyOn(GameEngine.prototype, 'handleKeyDown');
    for (let i = 0; i < 6; i++) expect(key('Space', { repeat: i > 0 }).defaultPrevented).toBe(true);
    expect(dispatch.mock.calls.filter(([code]) => code === 'Space')).toHaveLength(1);
    release('Space');
    expect(key('KeyR', { metaKey: true }).defaultPrevented).toBe(false);
    expect(key('KeyT', { ctrlKey: true }).defaultPrevented).toBe(false);
    key('ShiftLeft');
    expect(document.querySelector('[data-code="ShiftLeft"][data-pressed]')).toBeTruthy();
    release('ShiftLeft');
    button(copy.ledger).focus();
    for (const code of ['Enter', 'Space', 'Tab', 'ArrowRight']) {
      expect(key(code).defaultPrevented).toBe(false);
      expect(key(code, {}, button(copy.ledger)).defaultPrevented).toBe(false);
    }
    finish();
    expect(document.querySelector('.kf-stats')?.textContent).toContain('误触 1');
  });

  it('高度门和失焦丢弃归位键，重挂后主动恢复且时钟冻结', () => {
    mount();
    key('KeyF');
    fireEvent(window, new Event('blur'));
    key('KeyJ');
    phase('ready');
    release('KeyJ');
    home();
    advance(3200);
    const progress = document.querySelector('.kf-hud-progress')!.textContent;
    const cap = document.querySelector<HTMLElement>('[data-note-id]')!;
    const id = cap.dataset.noteId!;
    const position = cap.style.transform;
    resize(1440, 500);
    expect(document.querySelector('[data-kf-stage]')).toBeNull();
    home();
    advance(5000);
    resize(1440, 600);
    phase('paused');
    expect(document.querySelector<HTMLElement>(`[data-note-id="${id}"]`)?.style.transform).toBe(position);
    home();
    advance(0);
    phase('playing');
    expect(document.querySelector('.kf-hud-progress')!.textContent).toBe(progress);
    expect(document.querySelector<HTMLElement>(`[data-note-id="${id}"]`)!.style.transform).toBe(position);
  });

  it('跟随系统主题直至手动覆盖，恢复自动后继续监听', () => {
    const change = mediaStub();
    mount();
    act(() => change('(prefers-color-scheme: dark)', true));
    expect(document.documentElement.dataset.theme).toBe('dark');
    click(copy.theme);
    expect(loadLedger().ledger.preferences.theme).toBe('light');
    act(() => {
      change('(prefers-color-scheme: dark)', false);
      change('(prefers-color-scheme: dark)', true);
    });
    expect(document.documentElement.dataset.theme).toBe('light');
    click(copy.ledger);
    click(copy.autoTheme);
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('粗指针绕过仅覆盖指针门，高度 521 与 522 之间重新挂载', () => {
    mediaStub({ '(pointer: coarse)': true });
    resize(900, 500);
    mount();
    expect(screen.getByText(copy.heightGate)).toBeTruthy();
    expect(screen.queryByText(copy.bypass)).toBeNull();
    resize(900, 600);
    click(copy.bypass);
    home();
    phase('playing');
    resize(900, 521);
    expect(document.querySelector('[data-kf-stage]')).toBeNull();
    expect(screen.queryByText(copy.bypass)).toBeNull();
    resize(900, 522);
    phase('paused');
  });

  it('偏好失败、完局失败与后续成功的提示各自准确', () => {
    mount();
    const fail = vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem').mockImplementation(() => {
      throw Error('quota');
    });
    click(copy.mute);
    phase('ready');
    expect(document.querySelector('[data-kf-notice-dot]')).toBeTruthy();
    click(copy.ledger);
    expect(screen.getByText(copy.storage)).toBeTruthy();
    key('Escape');
    home();
    finish();
    fail.mockRestore();
    click(copy.theme);
    expect(document.querySelector('[data-kf-notice-dot]')).toBeNull();
    expect(screen.getByText(copy.storage)).toBeTruthy();
    expect(loadLedger().ledger.totalRounds).toBe(1);
  });

  it('存储禁用时仍然可以完局与查看内存战绩', () => {
    vi.spyOn(Object.getPrototypeOf(localStorage), 'getItem').mockImplementation(() => {
      throw Error('disabled');
    });
    mount();
    home();
    finish();
    click(copy.allRecords);
    expect(screen.getAllByText(copy.storage)).toHaveLength(2);
    expect(screen.getByText(copy.rounds(1))).toBeTruthy();
  });

  it('损坏恢复只提示一次，确认清空保留偏好并清掉打卡', () => {
    localStorage.setItem(LEDGER_STORAGE_KEY, '{');
    mount();
    click(copy.ledger);
    expect(screen.getByText(copy.recovered)).toBeTruthy();
    key('Escape');
    click(copy.ledger);
    expect(screen.queryByText(copy.recovered)).toBeNull();
    key('Escape');
    click(copy.mute);
    home();
    finish();
    click(copy.allRecords);
    click(copy.clear);
    key('Escape');
    expect(screen.queryByText(copy.confirm)).toBeNull();
    click(copy.clear);
    click(copy.confirm);
    expect(screen.getByText(copy.cleared)).toBeTruthy();
    const { ledger } = loadLedger();
    expect(ledger).toMatchObject({ totalRounds: 0, firstRound: null, keyStats: {}, checkInDates: [] });
    expect(ledger.preferences.muted).toBe(true);
  });

  it('有 Web Audio 能力时显示正常静音按钮，在用户输入前不创建上下文', () => {
    const createContext = vi.fn();
    vi.stubGlobal('AudioContext', createContext);
    mount();
    expect(button(copy.mute).title).toBe(copy.mute);
    expect(createContext).not.toHaveBeenCalled();
  });

  it.each(['pointerdown', 'keydown'])('首次 %s 解锁一次并显示音频能力', async (gesture) => {
    const unlock = vi.spyOn(soundEngine, 'unlock');
    mount();
    expect(unlock).not.toHaveBeenCalled();
    expect(button(copy.mute).title).toBe(copy.noAudio);
    await act(async () => {
      if (gesture === 'keydown') key('KeyF');
      else fireEvent.pointerDown(document.body);
      key('KeyJ');
      fireEvent.pointerDown(document.body);
    });
    expect(unlock).toHaveBeenCalledTimes(1);
  });
});

describe('V1.2 姿势卡与指法引导', () => {
  const oldLedger = {
    schemaVersion: 1,
    preferences: {
      osMode: 'auto', theme: 'system', muted: false, lastMode: 'stages',
      lastStage: 1, lastStageSpeed: 'medium', lastSpeedLevel: 1,
      speedIncludePunctuation: false, speedIncludeSpace: false,
    },
    totalRounds: 3,
    firstRound: { recordedAt: '2026-12-01', mode: 'stages', stageOrLevel: 1, accuracy: 0.9, kpm: 45 },
    checkInDates: ['2026-12-01'],
    masteredStages: [1], perfectStages: [], masteredSpeedLevels: [], perfectSpeedLevels: [],
    keyStats: {
      KeyF: { attempts: 10, hits: 9, ewmaReactionMs: 125, legacyPerfects: 8, legacyEwmaAbsErrorMs: 42 },
    },
  };
  const posture = () => screen.queryByRole('dialog', { name: copy.postureTitle });
  const records = () => screen.queryByRole('complementary', { name: copy.ledger });
  const overlays = () => document.querySelectorAll('[data-kf-stage] .kf-overlay');
  const guideEnabled = () => document.querySelector('.kf-hand-layer')?.getAttribute('data-enabled');
  const watchWrites = () => vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem');
  const fillStorage = () => watchWrites().mockImplementation(() => {
    throw new DOMException('quota', 'QuotaExceededError');
  });

  it.each(['关闭首次姿势卡', '完成第二局'] as const)('双窗口共享账本，旧窗口%s保留已写成绩', async (action) => {
    const a = openProductionTab();
    const b = openProductionTab();
    try {
      await vi.waitFor(() => {
        expect(a.posture()).toBeTruthy();
        expect(b.posture()).toBeTruthy();
      });
      a.home();
      if (action === '完成第二局') b.home();
      await vi.waitFor(() => expect(a.status()).toContain(copy.phases.playing));
      a.click(copy.fingerGuide);
      await finishPerfectStageOne(a);
      const saved = loadLedger().ledger;
      expect(saved.totalRounds).toBe(1);
      expect(saved.firstRound?.accuracy).toBe(1);
      expect(saved.checkInDates).toHaveLength(1);
      expect(saved.masteredStages).toEqual([1]);
      expect(saved.perfectStages).toEqual([1]);
      expect(saved.keyStats.KeyF?.hits).toBeGreaterThan(0);
      expect(saved.preferences.showFingerGuide).toBe(false);

      if (action === '关闭首次姿势卡') {
        expect(b.posture()).toBeTruthy();
        b.press('Escape');
        await vi.waitFor(() => expect(b.posture()).toBeNull());
        expect(loadLedger().ledger).toEqual({
          ...saved, preferences: { ...saved.preferences, fingerGuideSeen: true },
        });
      } else {
        await vi.waitFor(() => expect(b.status()).toContain(copy.phases.playing));
        b.advanceTo(150_000);
        await vi.waitFor(() => expect(b.result()).toBeTruthy());
        const combined = loadLedger().ledger;
        expect(combined.totalRounds).toBe(2);
        expect(combined.firstRound).toEqual(saved.firstRound);
        expect(combined.perfectStages).toEqual([1]);
        expect(combined.keyStats.KeyF?.hits).toBe(saved.keyStats.KeyF?.hits);
        expect(combined.preferences.showFingerGuide).toBe(false);
      }
    } finally {
      a.close();
      b.close();
    }
  });

  it('双窗口配额恢复后，偏好写回保留另一窗口满分首局', async () => {
    const a = openProductionTab();
    const b = openProductionTab();
    try {
      await vi.waitFor(() => {
        expect(a.posture()).toBeTruthy();
        expect(b.posture()).toBeTruthy();
      });
      const quota = fillStorage();
      b.click(copy.postureStart);
      await vi.waitFor(() => expect(b.posture()).toBeNull());
      expect(quota).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBeNull();
      quota.mockRestore();

      a.home();
      await vi.waitFor(() => expect(a.status()).toContain(copy.phases.playing));
      await finishPerfectStageOne(a);
      const saved = loadLedger().ledger;
      expect(saved.totalRounds).toBe(1);
      expect(saved.firstRound?.accuracy).toBe(1);
      expect(saved.checkInDates).toHaveLength(1);
      expect(saved.masteredStages).toEqual([1]);
      expect(saved.perfectStages).toEqual([1]);
      expect(saved.keyStats.KeyF?.hits).toBeGreaterThan(0);

      b.click(copy.fingerGuide);
      expect(loadLedger().ledger).toEqual({
        ...saved, preferences: { ...saved.preferences, showFingerGuide: false },
      });
    } finally {
      a.close();
      b.close();
    }
  });

  it('双窗口配额恢复后重放未保存对局，保留另一窗口已保存的满分首局', async () => {
    const a = openProductionTab();
    const b = openProductionTab();
    try {
      await vi.waitFor(() => {
        expect(a.posture()).toBeTruthy();
        expect(b.posture()).toBeTruthy();
      });
      const quota = fillStorage();
      b.home();
      await vi.waitFor(() => expect(b.status()).toContain(copy.phases.playing));
      b.advanceTo(150_000);
      await vi.waitFor(() => expect(b.result()).toBeTruthy());
      expect(b.document.querySelector('.kf-stats')?.firstElementChild?.textContent).toBe(`${copy.hit} 0`);
      expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBeNull();
      quota.mockRestore();

      a.home();
      await vi.waitFor(() => expect(a.status()).toContain(copy.phases.playing));
      await finishPerfectStageOne(a);
      const saved = loadLedger().ledger;
      expect(saved).toMatchObject({
        totalRounds: 1, firstRound: { accuracy: 1 }, perfectStages: [1], keyStats: { KeyF: { hits: 7 } },
      });

      b.click(copy.fingerGuide);
      const combined = loadLedger().ledger;
      expect(combined).toMatchObject({
        totalRounds: 2, firstRound: saved.firstRound, perfectStages: [1], preferences: { showFingerGuide: false },
      });
      expect(combined.keyStats.KeyF?.hits).toBe(7);
    } finally {
      a.close();
      b.close();
    }
  });

  it('双窗口跨日重放未保存对局，保留前后两天打卡', async () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    const a = openProductionTab();
    const b = openProductionTab();
    try {
      await vi.waitFor(() => {
        expect(a.posture()).toBeTruthy();
        expect(b.posture()).toBeTruthy();
      });
      const quota = fillStorage();
      b.home();
      await vi.waitFor(() => expect(b.status()).toContain(copy.phases.playing));
      b.advanceTo(150_000);
      await vi.waitFor(() => expect(b.result()).toBeTruthy());
      expect(b.document.querySelector('.kf-stats')?.firstElementChild?.textContent).toBe(`${copy.hit} 0`);
      expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBeNull();
      quota.mockRestore();

      vi.setSystemTime(new Date(2026, 11, 10, 12));
      a.home();
      await vi.waitFor(() => expect(a.status()).toContain(copy.phases.playing));
      await finishPerfectStageOne(a);
      expect(loadLedger().ledger).toMatchObject({
        totalRounds: 1, firstRound: { accuracy: 1 }, checkInDates: ['2026-12-10'],
      });

      b.click(copy.fingerGuide);
      const saved = loadLedger().ledger;
      expect(saved.totalRounds).toBe(2);
      expect(saved.checkInDates).toEqual(['2026-12-09', '2026-12-10']);
    } finally {
      a.close();
      b.close();
      vi.useRealTimers();
    }
  });

  it('配额恢复后跳过过期的清空，保留另一窗口后来保存的对局', async () => {
    const first = openProductionTab();
    try {
      await vi.waitFor(() => expect(first.posture()).toBeTruthy());
      first.home();
      await vi.waitFor(() => expect(first.status()).toContain(copy.phases.playing));
      await finishPerfectStageOne(first);
      expect(loadLedger().ledger).toMatchObject({ totalRounds: 1, keyStats: { KeyF: { hits: 7 } } });
    } finally {
      first.close();
    }

    mount();
    const a = openProductionTab();
    try {
      await vi.waitFor(() => expect(a.status()).toBe(copy.phases.ready));
      const quota = fillStorage();
      click(copy.ledger);
      click(copy.clear);
      click(copy.confirm);
      expect(within(records()!).getByText(copy.rounds(0))).toBeTruthy();
      expect(loadLedger().ledger.totalRounds).toBe(1);
      quota.mockRestore();

      a.home();
      await vi.waitFor(() => expect(a.status()).toContain(copy.phases.playing));
      await finishPerfectStageOne(a);
      const saved = loadLedger().ledger;
      expect(saved).toMatchObject({ totalRounds: 2, keyStats: { KeyF: { hits: 14 } } });

      key('Escape');
      click(copy.fingerGuide);
      expect(loadLedger().ledger).toEqual({
        ...saved, preferences: { ...saved.preferences, showFingerGuide: false },
      });
    } finally {
      a.close();
    }
  });

  it('配额恢复后重试清空，战绩面板与磁盘都保持零局', () => {
    localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify({
      ...oldLedger, totalRounds: 1, firstRound: { ...oldLedger.firstRound, accuracy: 1 }, perfectStages: [1],
    }));
    mount();
    const quota = fillStorage();
    click(copy.ledger);
    click(copy.clear);
    click(copy.confirm);
    expect(within(records()!).getByText(copy.rounds(0))).toBeTruthy();
    expect(loadLedger().ledger.totalRounds).toBe(1);
    quota.mockRestore();

    key('Escape');
    click(copy.fingerGuide);
    click(copy.ledger);
    expect(loadLedger().ledger).toMatchObject({
      totalRounds: 0, firstRound: null, perfectStages: [], preferences: { showFingerGuide: false },
    });
    const panel = within(records()!);
    expect(panel.getByText(copy.rounds(0))).toBeTruthy();
    expect(panel.queryByText(`${copy.first} ·`, { exact: false })).toBeNull();
    expect(panel.queryByText(copy.badges.perfect, { exact: false })).toBeNull();
    expect(button(copy.fingerGuide).getAttribute('aria-pressed')).toBe('false');
  });

  it('配额恢复后补存首次姿势卡已看标记，新窗口不再自动弹卡', async () => {
    localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(loadLedger().ledger));
    expect(loadLedger()).toMatchObject({
      health: { loadedFrom: 'stored' }, ledger: { totalRounds: 0, preferences: { fingerGuideSeen: false } },
    });
    mount();
    expect(posture()).toBeTruthy();
    const quota = fillStorage();
    click(copy.postureStart);
    expect(posture()).toBeNull();
    expect(loadLedger().ledger.preferences.fingerGuideSeen).toBe(false);
    quota.mockRestore();

    click(copy.fingerGuide);
    expect(loadLedger().ledger.preferences).toMatchObject({ fingerGuideSeen: true, showFingerGuide: false });
    const tab = openProductionTab();
    try {
      await vi.waitFor(() => expect(tab.status()).toBe(copy.phases.ready));
      expect(tab.posture()).toBeNull();
    } finally {
      tab.close();
    }
  });

  it('持续配额满时连续两局在内存各计一次', () => {
    fillStorage();
    mount();
    home();
    finish();
    advance(FINISHED_RESTART_COOLDOWN_MS + 1);
    home();
    phase('playing');
    finish();
    click(copy.allRecords);
    expect(within(records()!).getByText(copy.rounds(2))).toBeTruthy();
    expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBeNull();
  });

  it('双窗口从损坏账本启动，先后完局保留首局、两局进度和满分徽章', async () => {
    const corrupt = JSON.stringify({ ...oldLedger, preferences: { ...oldLedger.preferences, showFingerGuide: 1 } });
    localStorage.setItem(LEDGER_STORAGE_KEY, corrupt);
    const a = openProductionTab();
    const b = openProductionTab();
    try {
      await vi.waitFor(() => {
        expect(a.status()).toBe(copy.phases.ready);
        expect(b.status()).toBe(copy.phases.ready);
      });
      expect(a.posture()).toBeNull();
      expect(b.posture()).toBeNull();
      expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBe(corrupt);

      a.home();
      await vi.waitFor(() => expect(a.status()).toContain(copy.phases.playing));
      await finishPerfectStageOne(a);
      const first = loadLedger().ledger.firstRound;
      expect(first?.accuracy).toBe(1);
      b.home();
      await vi.waitFor(() => expect(b.status()).toContain(copy.phases.playing));
      b.advanceTo(150_000);
      await vi.waitFor(() => expect(b.result()).toBeTruthy());
      expect(b.document.querySelector('.kf-stats')?.firstElementChild?.textContent).toBe(`${copy.hit} 0`);
      expect(loadLedger().ledger).toMatchObject({ totalRounds: 2, firstRound: first, perfectStages: [1] });
    } finally {
      a.close();
      b.close();
    }
  });

  it.each(['准备态', '练习中', '暂停态'] as const)('另一窗口极速第 10 级不改变本窗口%s与完局配置', async (phase) => {
    const a = openProductionTab();
    const b = openProductionTab();
    const title = roundTitle('stages', 1);
    const selectedStage = () => b.document.querySelector('header [role="radio"][aria-checked="true"][title^="第"]');
    const handLayer = () => b.document.querySelector('.kf-hand-layer');
    try {
      await vi.waitFor(() => {
        expect(a.posture()).toBeTruthy();
        expect(b.posture()).toBeTruthy();
      });
      a.press('Escape');
      b.press('Escape');
      await vi.waitFor(() => {
        expect(a.posture()).toBeNull();
        expect(b.posture()).toBeNull();
      });
      a.select(copy.mode, copy.speed);
      await vi.waitFor(() => a.select(copy.level, '10'));
      expect(loadLedger().ledger.preferences).toMatchObject({ lastMode: 'speed', lastSpeedLevel: 10 });

      if (phase === '准备态') {
        b.click(copy.fingerGuide);
        await vi.waitFor(() => expect(handLayer()?.getAttribute('data-enabled')).toBe('false'));
        expect(selectedStage()?.getAttribute('title')).toBe(title);
        expect(b.document.querySelector('.kf-ready[aria-hidden="false"] h2')?.textContent).toBe(title);
        expect(handLayer()?.getAttribute('data-blind-suppressed')).not.toBe('true');
      }
      b.home();
      await vi.waitFor(() => expect(b.status()).toContain(copy.phases.playing));
      if (phase === '暂停态') {
        b.press('Escape');
        await vi.waitFor(() => expect(b.status()).toContain(copy.phases.paused));
        b.click(copy.mute);
        await vi.waitFor(() => expect(within(b.document.body).getByRole('button', { name: copy.unmute })).toBeTruthy());
        expect(b.status()).toContain(copy.phases.paused);
        expect(selectedStage()?.getAttribute('title')).toBe(title);
        b.home();
        await vi.waitFor(() => expect(b.status()).toContain(copy.phases.playing));
        expect(b.document.querySelector('.kf-hud')?.textContent).toContain(title);
        expect(handLayer()?.getAttribute('data-blind-suppressed')).not.toBe('true');
      }
      if (phase === '练习中') {
        const note = stageOneNotes[0]!;
        const time = note.spawnTimeMs + 10;
        b.advanceTo(time);
        const slot = b.document.querySelector<HTMLElement>(`[data-note-id="${note.id}"]`)!;
        const transform = slot.style.transform;
        b.click(copy.mute);
        await vi.waitFor(() => expect(within(b.document.body).getByRole('button', { name: copy.unmute })).toBeTruthy());
        expect(loadLedger().ledger.preferences.muted).toBe(true);
        expect(b.status()).toContain(copy.phases.playing);
        expect(b.document.querySelector('.kf-hud')?.textContent).toContain(title);
        expect(handLayer()?.getAttribute('data-blind-suppressed')).not.toBe('true');
        b.advanceTo(time + 100);
        expect(slot.dataset.noteId).toBe(note.id);
        expect(slot.style.transform).not.toBe(transform);

        // Change the shared configuration again without a local preference write before record().
        a.select(copy.mode, copy.stages);
        await vi.waitFor(() => a.select(copy.stage, '4'));
        expect(loadLedger().ledger.preferences).toMatchObject({ lastMode: 'stages', lastStage: 4 });
      }
      await finishPerfectStageOne(b);
      const result = b.result()!.closest('article')!;
      expect(within(result).getByText(title)).toBeTruthy();
      expect(within(result).getByText('100%')).toBeTruthy();
      expect(within(result).getByRole('button', { name: copy.nextStage })).toBeTruthy();
      expect(selectedStage()?.getAttribute('title')).toBe(title);
      const saved = loadLedger().ledger;
      expect(saved.totalRounds).toBe(1);
      expect(saved.firstRound).toMatchObject({ mode: 'stages', stageOrLevel: 1, accuracy: 1 });
      const expectedPreferences = {
        准备态: { lastMode: 'speed', lastSpeedLevel: 10, showFingerGuide: false },
        练习中: { lastMode: 'stages', lastStage: 4, lastSpeedLevel: 10, muted: true },
        暂停态: { lastMode: 'speed', lastSpeedLevel: 10, muted: true },
      };
      expect(saved.preferences).toMatchObject(expectedPreferences[phase]);

      const restartAt = 150_000 + FINISHED_RESTART_COOLDOWN_MS + 1;
      b.advanceTo(restartAt);
      b.home();
      await vi.waitFor(() => expect(b.status()).toContain(copy.phases.playing));
      b.advanceTo(restartAt + 16);
      expect(b.document.querySelector('.kf-hud')?.textContent).toContain(title);
      expect(b.document.querySelector('.kf-hud-progress')?.textContent).toBe('0 / 60');
      expect(handLayer()?.getAttribute('data-blind-suppressed')).not.toBe('true');
    } finally {
      a.close();
      b.close();
    }
  });

  it('空账本跨过 522px 高度门时保留首次弹卡资格，主动关闭只写一次', () => {
    const writes = watchWrites();
    resize(768, 522);
    const view = mount();
    expect(posture()).toBeTruthy();
    expect(writes).not.toHaveBeenCalled();
    resize(768, 521);
    expect(screen.getByText(copy.heightGate)).toBeTruthy();
    expect(posture()).toBeNull();
    expect(writes).not.toHaveBeenCalled();
    resize(768, 522);
    expect(posture()).toBeTruthy();
    expect(writes).not.toHaveBeenCalled();

    click(copy.postureStart);
    expect(posture()).toBeNull();
    phase('ready');
    expect(writes).toHaveBeenCalledExactlyOnceWith(LEDGER_STORAGE_KEY, expect.any(String));
    expect(loadLedger().ledger.preferences.fingerGuideSeen).toBe(true);
    resize(768, 521);
    resize(768, 522);
    expect(posture()).toBeNull();
    view.unmount();
    mount();
    phase('ready');
    expect(posture()).toBeNull();
    expect(writes).toHaveBeenCalledTimes(1);
  });

  describe('关于 KeyFall', () => {
    const about = () => screen.queryByRole('dialog', { name: '关于 KeyFall' });
    const pressSignature = () => pressButton('Made by Mao');
    const escapeAbout = () => key('Escape', {}, about()!);

    it('首次自动弹出的姿势卡切到关于，关闭后回到准备态且只记一次已看', () => {
      const writes = watchWrites();
      mount();
      expect(posture()).toBeTruthy();
      expect(writes).not.toHaveBeenCalled();
      pressSignature();
      expect(about()).toBeTruthy();
      expect(posture()).toBeNull();
      expect(overlays()).toHaveLength(1);
      escapeAbout();
      phase('ready');
      expect(about()).toBeNull();
      expect(posture()).toBeNull();
      expect(writes).toHaveBeenCalledExactlyOnceWith(LEDGER_STORAGE_KEY, expect.any(String));
      expect(loadLedger().ledger.preferences.fingerGuideSeen).toBe(true);
    });

    it('暂停和结算打开关于期间阻断 F+J，关闭后恢复暂停提示与原结算数据', () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      mount();
      home();
      phase('playing');
      key('Escape');
      const pause = () => screen.queryByRole('region', { name: copy.paused });
      expect(pause()).toBeTruthy();
      pressSignature();
      expect(pause()).toBeNull();
      expect(about()).toBeTruthy();
      expect(overlays()).toHaveLength(1);
      home();
      phase('paused');
      expect(about()).toBeTruthy();
      escapeAbout();
      expect(about()).toBeNull();
      expect(pause()).toBeTruthy();
      expect(overlays()).toHaveLength(1);
      home();
      for (const note of stageOneNotes) {
        advance(note.hitTimeMs - 1 - now);
        key(note.code);
        release(note.code);
      }
      finish();
      phase('finished');
      const result = () => screen.queryByRole('region', { name: copy.finished });
      const readResult = () => {
        const sheet = within(result()!);
        return {
          accuracy: sheet.getByText(copy.accuracy, { exact: false }).querySelector('strong')?.textContent,
          score: sheet.getByText(copy.score, { exact: false }).querySelector('b')?.textContent,
          maxCombo: sheet.getByText(copy.maxCombo, { exact: false }).querySelector('b')?.textContent,
          badge: sheet.getByText(copy.badges.perfect).textContent,
        };
      };
      const original = readResult();
      expect(original).toEqual({
        accuracy: '100%', score: expect.stringMatching(/^[1-9][0-9]+$/),
        maxCombo: String(stageOneNotes.length), badge: copy.badges.perfect,
      });
      pressSignature();
      expect(result()).toBeNull();
      expect(about()).toBeTruthy();
      expect(overlays()).toHaveLength(1);
      advance(FINISHED_RESTART_COOLDOWN_MS + 1);
      home();
      phase('finished');
      expect(about()).toBeTruthy();
      expect(result()).toBeNull();
      escapeAbout();
      expect(about()).toBeNull();
      expect(overlays()).toHaveLength(1);
      expect(readResult()).toEqual(original);
      expect(loadLedger().ledger.totalRounds).toBe(1);
    });

    it('损坏账本确认恢复后从手动姿势卡切到关于，全程零写入', () => {
      const raw = JSON.stringify({
        ...oldLedger,
        preferences: { ...oldLedger.preferences, showFingerGuide: 1 },
      }, null, 2);
      localStorage.setItem(LEDGER_STORAGE_KEY, raw);
      const writes = watchWrites();
      mount();
      expect(posture()).toBeNull();
      pressButton(copy.ledger);
      expect(within(records()!).getByText(copy.recovered)).toBeTruthy();
      key('Escape');
      expect(records()).toBeNull();
      pressButton(copy.postureGuide);
      expect(posture()).toBeTruthy();
      pressSignature();
      expect(posture()).toBeNull();
      expect(about()).toBeTruthy();
      expect(overlays()).toHaveLength(1);
      escapeAbout();
      phase('ready');
      expect(about()).toBeNull();
      expect(posture()).toBeNull();
      expect(writes).not.toHaveBeenCalled();
      expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBe(raw);
    });

    it.each([[3, 'Space'], [5, 'Enter']] as const)(
      '第 %i 关 IME Escape 归焦署名，F+J 同步清焦点后命中 %s',
      (stage, code) => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        const chart = generateChart({ ...config, stage }, 0.5 * 2 ** 32);
        const note = chart.notes.find((n) => n.code === code && !n.isBlind)!;
        const view = mount();
        click(copy.postureStart);
        select(copy.stage, String(stage));
        home();
        advance(note.hitTimeMs - 1);
        const slot = () => view.container.querySelector(`[data-note-id="${note.id}"]`);
        expect(slot()).toBeTruthy();

        pressSignature();
        phase('paused');
        expect(about()).toBeTruthy();
        const escape = key('Escape', { key: 'Process', isComposing: true }, about()!);
        expect(escape.defaultPrevented).toBe(true);
        expect(about()).toBeNull();
        const signature = view.container.querySelector('[data-kf-about-trigger]');
        expect(signature).toBe(button('Made by Mao'));
        expect(document.activeElement).toBe(signature);
        expect(screen.getByText(copy.frozen)).toBeTruthy();

        key('KeyF', {}, document.activeElement!);
        let focusedDuringKeydown: Element | null | undefined;
        window.addEventListener('keydown', () => {
          focusedDuringKeydown = document.activeElement;
        }, { once: true });
        key('KeyJ', {}, document.activeElement!);
        expect(focusedDuringKeydown).toBe(document.body);
        release('KeyF');
        release('KeyJ');
        phase('playing');
        expect(slot()).toBeTruthy();

        const hit = key(code, { key: code === 'Space' ? ' ' : 'Enter' }, document.activeElement!);
        expect(hit.defaultPrevented).toBe(true);
        release(code);
        expect(slot()).toBeNull();
        expect(view.container.querySelector('[data-kf-feedback-layer] [data-active]')).toBeTruthy();
        expect(about()).toBeNull();
        phase('playing');
        finish();
        expect(view.container.querySelector('.kf-stats')?.firstElementChild?.textContent).toBe('命中 1');
      },
    );
  });

  it('首次自动弹卡时从实际焦点按 F+J，记为已看并直接发车', () => {
    const writes = watchWrites();
    mount();
    const dialog = screen.getByRole('dialog', { name: copy.postureTitle });
    expect(document.activeElement).toBe(dialog);
    expect(writes).not.toHaveBeenCalled();
    key('KeyF', {}, dialog);
    expect(within(dialog).getByText(copy.needJ)).toBeTruthy();
    key('KeyJ', {}, dialog);
    release('KeyF');
    release('KeyJ');
    expect(posture()).toBeNull();
    expect(document.activeElement).toBe(document.body);
    phase('playing');
    expect(writes).toHaveBeenCalledExactlyOnceWith(LEDGER_STORAGE_KEY, expect.any(String));
    expect(loadLedger().ledger.preferences.fingerGuideSeen).toBe(true);
  });

  it('三局损坏账本确认恢复后手动重看并关闭指法引导，直到完成新局才写盘', () => {
    const raw = JSON.stringify({
      ...oldLedger,
      preferences: { ...oldLedger.preferences, showFingerGuide: 1 },
    }, null, 2);
    localStorage.setItem(LEDGER_STORAGE_KEY, raw);
    const writes = watchWrites();
    mount();
    expect(posture()).toBeNull();
    expect(loadLedger().health.loadedFrom).toBe('recovered');
    click(copy.ledger);
    expect(within(records()!).getByText(copy.recovered)).toBeTruthy();
    key('Escape');
    expect(records()).toBeNull();
    expect(posture()).toBeNull();
    click(copy.ledger);
    expect(records()).toBeTruthy();
    expect(screen.queryByText(copy.recovered)).toBeNull();
    key('Escape');
    click(copy.postureGuide);
    expect(posture()).toBeTruthy();
    key('Escape', {}, posture()!);
    expect(posture()).toBeNull();
    phase('ready');
    expect(guideEnabled()).toBe('true');
    click(copy.fingerGuide);
    expect(guideEnabled()).toBe('false');
    expect(button(copy.fingerGuide).getAttribute('aria-pressed')).toBe('false');
    expect(writes).not.toHaveBeenCalled();
    expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBe(raw);
    home();
    finish();
    expect(writes).toHaveBeenCalledTimes(1);
    expect(loadLedger().ledger).toMatchObject({ totalRounds: 1, preferences: { showFingerGuide: false } });
  });

  it('清空损坏账本时保留本会话指法引导偏好，重开窗口后仍关闭', async () => {
    const raw = JSON.stringify({ ...oldLedger, preferences: { ...oldLedger.preferences, showFingerGuide: 1 } });
    localStorage.setItem(LEDGER_STORAGE_KEY, raw);
    const writes = watchWrites();
    mount();
    click(copy.fingerGuide);
    expect(button(copy.fingerGuide).getAttribute('aria-pressed')).toBe('false');
    expect(writes).not.toHaveBeenCalled();
    expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBe(raw);

    click(copy.ledger);
    click(copy.clear);
    click(copy.confirm);
    expect(writes).toHaveBeenCalledTimes(1);
    expect(button(copy.fingerGuide).getAttribute('aria-pressed')).toBe('false');
    expect(loadLedger().ledger).toMatchObject({ totalRounds: 0, preferences: { showFingerGuide: false } });

    const tab = openProductionTab();
    try {
      await vi.waitFor(() => expect(
        within(tab.document.body).getByRole('button', { name: copy.fingerGuide }).getAttribute('aria-pressed'),
      ).toBe('false'));
    } finally {
      tab.close();
    }
  });

  it('挂载后才发现存储被损坏时，偏好开关只更新内存，完局后保留偏好', () => {
    localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(oldLedger));
    mount();
    const raw = '{"preferences": {"showFingerGuide": 1}}';
    localStorage.setItem(LEDGER_STORAGE_KEY, raw);
    const writes = watchWrites();
    click(copy.fingerGuide);
    expect(guideEnabled()).toBe('false');
    expect(writes).not.toHaveBeenCalled();
    expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBe(raw);
    home();
    finish();
    expect(writes).toHaveBeenCalledTimes(1);
    expect(loadLedger().ledger).toMatchObject({ totalRounds: 4, preferences: { showFingerGuide: false } });
  });

  it('暂停重看时 Tab 双向循环，外部焦点被拉回，关闭后继续原局', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const note = generateChart(config, 0.5 * 2 ** 32).notes[0]!;
    const view = mount();
    home();
    advance(note.hitTimeMs - 1);
    click(copy.postureGuide);
    phase('paused');
    const dialog = posture()!;
    const close = within(dialog).getByRole('button', { name: copy.close });
    const start = within(dialog).getByRole('button', { name: copy.postureStart });
    expect(document.activeElement).toBe(dialog);
    const tab = (expected: HTMLElement, shiftKey = false) => {
      const event = key(shiftKey ? '' : 'Tab', { key: 'Tab', shiftKey }, document.activeElement!);
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(expected);
    };
    tab(close);
    tab(start);
    tab(close);
    tab(start, true);
    tab(close, true);
    act(() => dialog.focus());
    tab(start, true);

    const stage2 = within(screen.getByRole('radiogroup', { name: copy.stage })).getByRole('radio', { name: '2' });
    act(() => stage2.focus());
    expect(document.activeElement).toBe(close);
    expect(stage2.getAttribute('aria-checked')).toBe('false');
    phase('paused');
    key('Escape', {}, document.activeElement!);
    expect(posture()).toBeNull();
    expect(document.activeElement).toBe(button(copy.postureGuide));
    phase('paused');
    home();
    phase('playing');
    key(note.code);
    release(note.code);
    finish();
    expect(view.container.querySelector('.kf-stats')?.firstElementChild?.textContent).toBe('命中 1');
    expect(loadLedger().ledger.firstRound?.stageOrLevel).toBe(1);
  });

  it.each([[3, 'Space'], [5, 'Enter']] as const)(
    '第 %i 关经 IME Escape 关闭姿势卡，同步清焦点后继续命中 %s',
    (stage, code) => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const chart = generateChart({ ...config, stage }, 0.5 * 2 ** 32);
      const note = chart.notes.find((n) => n.code === code && !n.isBlind)!;
      const view = mount();
      click(copy.postureStart);
      select(copy.stage, String(stage));
      home();
      phase('playing');
      advance(note.hitTimeMs - 1);
      const slot = () => view.container.querySelector(`[data-note-id="${note.id}"]`);
      expect(slot()).toBeTruthy();

      const help = button(copy.postureGuide);
      fireEvent.click(help);
      phase('paused');
      expect(posture()).toBeTruthy();
      expect(overlays()).toHaveLength(1);
      expect(screen.queryByText(copy.frozen)).toBeNull();
      key('KeyF', {}, posture()!);
      key('KeyJ', {}, posture()!);
      release('KeyF');
      release('KeyJ');
      phase('paused');
      expect(posture()).toBeTruthy();
      expect(slot()).toBeTruthy();

      const escape = key('Escape', { key: 'Process', isComposing: true }, posture()!);
      expect(escape.defaultPrevented).toBe(true);
      expect(posture()).toBeNull();
      expect(document.activeElement).toBe(help);
      expect(overlays()).toHaveLength(1);
      expect(screen.getByText(copy.frozen)).toBeTruthy();
      key('KeyF', {}, document.activeElement!);
      let focusedDuringKeydown: Element | null | undefined;
      window.addEventListener('keydown', () => {
        focusedDuringKeydown = document.activeElement;
      }, { once: true });
      key('KeyJ', {}, document.activeElement!);
      expect(focusedDuringKeydown).toBe(document.body);
      release('KeyF');
      release('KeyJ');
      phase('playing');
      expect(slot()).toBeTruthy();

      const activated = vi.fn();
      help.addEventListener('click', activated);
      const noteKey = key(code, { key: code === 'Space' ? ' ' : 'Enter' }, document.activeElement!);
      expect(noteKey.defaultPrevented).toBe(true);
      release(code);
      expect(slot()).toBeNull();
      expect(view.container.querySelector('[data-kf-feedback-layer] [data-active]')).toBeTruthy();
      expect(activated).not.toHaveBeenCalled();
      expect(posture()).toBeNull();
      phase('playing');
      finish();
      expect(view.container.querySelector('.kf-stats')?.firstElementChild?.textContent).toBe('命中 1');
    },
  );

  it('结算重看跨过冷却期仍阻断 F+J，关闭后还原成绩并可重新开局', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const note = generateChart(config, 0.5 * 2 ** 32).notes[0]!;
    mount();
    home();
    advance(note.spawnTimeMs + 247);
    key(note.code);
    release(note.code);
    finish();
    const result = () => screen.getByRole('region', { name: copy.finished });
    const readResult = () => ({
      stats: result().querySelector('.kf-stats')?.textContent,
      metrics: result().querySelector('.kf-metrics')?.textContent,
      heatmap: Array.from(result().querySelectorAll('[data-level][role="img"]'), (cell) => cell.getAttribute('aria-label')),
      days: Array.from(result().querySelectorAll('[data-today]'), (cell) => cell.getAttribute('aria-label')),
    });
    const original = readResult();
    expect(original.stats).toContain('命中 1');
    expect(original.stats).toContain('平均反应 247ms');
    expect(original.stats).toContain('得分 100');
    expect(original.heatmap).toHaveLength(26);
    expect(original.days).toHaveLength(14);

    click(copy.postureGuide);
    expect(screen.queryByRole('region', { name: copy.finished })).toBeNull();
    expect(posture()).toBeTruthy();
    expect(overlays()).toHaveLength(1);
    advance(FINISHED_RESTART_COOLDOWN_MS + 1);
    key('KeyF', {}, posture()!);
    key('KeyJ', {}, posture()!);
    phase('finished');
    expect(posture()).toBeTruthy();
    key('Escape', {}, posture()!);
    expect(overlays()).toHaveLength(1);
    expect(readResult()).toEqual(original);
    release('KeyF');
    release('KeyJ');
    home();
    phase('playing');
    expect(screen.queryByRole('region', { name: copy.finished })).toBeNull();
    expect(loadLedger().ledger.totalRounds).toBe(1);
  });

  it('练习中切换指法引导，持续下落并记住开关状态', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const note = generateChart(config, 0.5 * 2 ** 32).notes[0]!;
    const view = mount();
    home();
    advance(note.spawnTimeMs + 10);
    const slot = view.container.querySelector<HTMLElement>(`[data-note-id="${note.id}"]`)!;
    expect(slot).toBeTruthy();
    const before = slot.style.transform;
    expect(guideEnabled()).toBe('true');
    click(copy.fingerGuide);
    phase('playing');
    expect(guideEnabled()).toBe('false');
    expect(button(copy.fingerGuide).getAttribute('aria-pressed')).toBe('false');
    expect(loadLedger().ledger.preferences.showFingerGuide).toBe(false);
    advance(100);
    expect(slot.dataset.noteId).toBe(note.id);
    expect(slot.style.transform).not.toBe(before);
    view.unmount();
    mount();
    expect(posture()).toBeNull();
    expect(guideEnabled()).toBe('false');
    expect(button(copy.fingerGuide).getAttribute('aria-pressed')).toBe('false');
  });

  it('固定 V1.1 三局账本只读迁移，默认开启引导且只按需展示姿势卡', () => {
    const raw = JSON.stringify(oldLedger);
    localStorage.setItem(LEDGER_STORAGE_KEY, raw);
    const writes = watchWrites();
    mount();
    expect(posture()).toBeNull();
    expect(guideEnabled()).toBe('true');
    click(copy.ledger);
    expect(within(records()!).getByText(copy.rounds(3))).toBeTruthy();
    expect(screen.queryByText(copy.recovered)).toBeNull();
    key('Escape');
    click(copy.postureGuide);
    expect(posture()).toBeTruthy();
    key('Escape', {}, posture()!);
    expect(posture()).toBeNull();
    expect(writes).not.toHaveBeenCalled();
    expect(localStorage.getItem(LEDGER_STORAGE_KEY)).toBe(raw);
  });

  it('顶栏真实指针切换保持姿势卡与战绩互斥', () => {
    mount();
    const press = (name: string) => {
      const control = button(name);
      fireEvent.pointerDown(control);
      fireEvent.click(control);
    };
    expect(posture()).toBeTruthy();
    expect(records()).toBeNull();
    press(copy.ledger);
    expect(posture()).toBeNull();
    expect(records()).toBeTruthy();
    press(copy.postureGuide);
    expect(records()).toBeNull();
    expect(posture()).toBeTruthy();
    press(copy.ledger);
    expect(posture()).toBeNull();
    expect(records()).toBeTruthy();
  });

  it.each(['禁用', '配额满'])('存储%s仍可自动弹卡、关闭、切换引导与完成对局', (failure) => {
    if (failure === '禁用') {
      vi.spyOn(Object.getPrototypeOf(localStorage), 'getItem').mockImplementation(() => {
        throw new DOMException('disabled', 'SecurityError');
      });
    }
    watchWrites().mockImplementation(() => {
      throw new DOMException(failure, failure === '禁用' ? 'SecurityError' : 'QuotaExceededError');
    });
    mount();
    expect(posture()).toBeTruthy();
    click(copy.postureStart);
    expect(posture()).toBeNull();
    click(copy.fingerGuide);
    expect(guideEnabled()).toBe('false');
    home();
    phase('playing');
    finish();
    expect(screen.getByText(copy.storage)).toBeTruthy();
    click(copy.allRecords);
    expect(within(records()!).getByText(copy.rounds(1))).toBeTruthy();
  });
});

describe('生产零网络门禁', () => {
  const repositoryUrl = 'https://github.com/mao13811364454/keyfall';
  const sourceRepositoryLiteral = `'${repositoryUrl}'`;
  const bundledRepositoryLiteral = JSON.stringify(repositoryUrl);
  const creatorFile = 'src/config/creator.ts';
  const repositoryLinkIssue = (source: string, issues: string[], literal: string) => {
    // 只豁免一个创作者链接 href，重复出现的同一 URL 仍会被报告。
    const links = source.matchAll(/\blabel:\s*(['"])[^'"\n]*\1,\s*href:\s*("[^"]*"|'[^']*')/g);
    return [...links].some(([, , href]) => href === literal) ? issues.indexOf(literal) : -1;
  };
  const sourceIssues = (file: string, source = readFileSync(file, 'utf8')) => {
    const issues = networkIssues(file, source);
    if (file !== creatorFile) return issues;
    const allowedIndex = repositoryLinkIssue(source, issues, sourceRepositoryLiteral);
    return issues.filter((_, index) => index !== allowedIndex);
  };

  it('扫描所有非测试源码与 HTML 入口', () => {
    const files = [...filesUnder('src').filter((f) => /\.(?:tsx?|css)$/.test(f)), 'index.html'];
    expect(files.flatMap((f) => sourceIssues(f).map((issue) => [f, issue]))).toEqual([]);
    const link = `const link = { label: 'GitHub 开源', href: ${sourceRepositoryLiteral} };`;
    expect(sourceIssues(creatorFile, link)).toEqual([]);
    expect(sourceIssues('src/other.ts', link)).toEqual([sourceRepositoryLiteral]);
    expect(sourceIssues(creatorFile, link.replace(repositoryUrl, `${repositoryUrl}/issues`)))
      .toEqual([`'${repositoryUrl}/issues'`]);
    expect(sourceIssues(creatorFile, `${link} const image = { src: ${sourceRepositoryLiteral} };`))
      .toEqual([sourceRepositoryLiteral]);
  });

  it('模式二勾选 Space 时才加载的远程图也必须拦截', () => {
    const source = readFileSync('src/App.tsx', 'utf8');
    const fixture = source.replace(
      '<StageLayout>',
      `{!stages && prefs.speedIncludeSpace &&
      <img src="https://example.com/a.png" />}<StageLayout>`,
    );
    expect(networkIssues('App.tsx', fixture)).toEqual(['"https://example.com/a.png"']);
    expect(
      networkIssues('fixture.ts', '// https://ignored.test\nconst ns = "http://www.w3.org/2000/svg"'),
    ).toEqual([]);
    expect(networkIssues('fixture.ts', 'window.fetch("/"); new WebSocket(path)')).toHaveLength(2);
    expect(
      networkIssues('fixture.css', '@import "//fonts.example/f"; a{background:url(https://img.example/a)}'),
    ).toHaveLength(2);
    expect(networkIssues('fixture.css', '.x { --remote: "//cdn.example/a" }')).toHaveLength(1);
    expect(networkIssues('fixture.html', '<source src="//cdn.example/a">', true)).toHaveLength(1);
  });

  it('重建并扫描真实 dist，仅放行既有例外与 GitHub 仓库链接', () => {
    const files = buildProduction();
    expect(files).toContain('dist/index.html');
    expect(files.some((f) => f.endsWith('/preview.html'))).toBe(false);
    expect(
      files
        .filter((f) => f.endsWith('.js'))
        .some((f) => readFileSync(f, 'utf8').includes('https://react.dev/errors/')),
    ).toBe(true);
    // 只剥离 Vite 的完整 modulepreload IIFE，允许压缩器重命名局部变量。
    const modulePreloadPolyfill = new RegExp([
      String.raw`\(function\(\)\{const (?<rel>[$\w]+)=document\.createElement\("link"\)\.relList;`,
      String.raw`if\(\k<rel>&&\k<rel>\.supports&&\k<rel>\.supports\("modulepreload"\)\)return;`,
      String.raw`for\(const (?<link>[$\w]+) of document\.querySelectorAll\('link\[rel="modulepreload"\]'\)\)(?<preload>[$\w]+)\(\k<link>\);`,
      String.raw`new MutationObserver\((?<records>[$\w]+)=>\{for\(const (?<record>[$\w]+) of \k<records>\)if\(\k<record>\.type==="childList"\)`,
      String.raw`for\(const (?<node>[$\w]+) of \k<record>\.addedNodes\)\k<node>\.tagName==="LINK"&&\k<node>\.rel==="modulepreload"&&\k<preload>\(\k<node>\)`,
      String.raw`\}\)\.observe\(document,\{childList:!0,subtree:!0\}\);`,
      String.raw`function (?<options>[$\w]+)\((?<el>[$\w]+)\)\{const (?<opts>[$\w]+)=\{\};return `,
      String.raw`\k<el>\.integrity&&\(\k<opts>\.integrity=\k<el>\.integrity\),\k<el>\.referrerPolicy&&\(\k<opts>\.referrerPolicy=\k<el>\.referrerPolicy\),`,
      String.raw`\k<el>\.crossOrigin==="use-credentials"\?\k<opts>\.credentials="include":\k<el>\.crossOrigin==="anonymous"\?\k<opts>\.credentials="omit":`,
      String.raw`\k<opts>\.credentials="same-origin",\k<opts>\}function \k<preload>\((?<target>[$\w]+)\)\{if\(\k<target>\.ep\)return;`,
      String.raw`\k<target>\.ep=!0;const (?<init>[$\w]+)=\k<options>\(\k<target>\);fetch\(\k<target>\.href,\k<init>\)\}\}\)\(\);`,
    ].join(''));
    const bundledAllowlist = new Set([
      '"https://react.dev/errors/"',
      '"http://www.w3.org/1999/xlink"',
      '"http://www.w3.org/XML/1998/namespace"',
      bundledRepositoryLiteral,
    ]);
    const bundledIssues = (file: string, source: string) => {
      if (!file.endsWith('.js')) return networkIssues(file, source, true);
      const issues = networkIssues(file, source.replace(modulePreloadPolyfill, ''), true);
      const allowedIndex = repositoryLinkIssue(source, issues, bundledRepositoryLiteral);
      return issues.filter((issue, index) => !bundledAllowlist.has(issue)
        || (issue === bundledRepositoryLiteral && index !== allowedIndex));
    };
    expect(
      files
        .filter((f) => /\.(html|css|js)$/.test(f))
        .flatMap((f) => bundledIssues(f, readFileSync(f, 'utf8')).map((issue) => [f, issue])),
    ).toEqual([]);
    const entry = files.find((file) => file.endsWith('.js') && modulePreloadPolyfill.test(readFileSync(file, 'utf8')))!;
    expect(entry).toBeDefined();
    expect(bundledIssues(entry, `${readFileSync(entry, 'utf8')}\nfetch('/metrics');`)).toEqual(['fetch']);
    expect(bundledIssues(entry, `const image = { src: ${bundledRepositoryLiteral} };`))
      .toEqual([bundledRepositoryLiteral]);
    expect(bundledIssues('dist/assets/index.css', `.x{background:url(${repositoryUrl})}`))
      .toEqual([repositoryUrl]);
  });
});
