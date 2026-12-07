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
import { getKeyDef, LEDGER_STORAGE_KEY, SPEED_CORE_CODES, SPEED_PUNCTUATION_CODES, STAGE_KEY_POOLS } from '../contracts';
import { GameEngine, generateChart } from '../engine';
import { config } from '../engine/__tests__/fixtures';
import { loadLedger } from '../storage';
import { copy } from '../ui';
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
function phase(expected: keyof typeof copy.phases) {
  expect(screen.getByRole('status').textContent).toContain(copy.phases[expected]);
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

describe('生产零网络门禁', () => {
  it('扫描所有非测试源码与 HTML 入口', () => {
    const files = [...filesUnder('src').filter((f) => /\.(?:tsx?|css)$/.test(f)), 'index.html'];
    expect(files.flatMap((f) => networkIssues(f).map((issue) => [f, issue]))).toEqual([]);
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

  it('重建并扫描真实 dist 入口、HTML 和 CSS 资源引用，放行 React 诊断文本', () => {
    const require = createRequire(import.meta.url);
    const vite = join(dirname(require.resolve('vite/package.json')), 'bin/vite.js');
    execFileSync(process.execPath, [vite, 'build'], {
      stdio: 'pipe',
      env: { ...process.env, NODE_ENV: 'production' },
    });
    const files = filesUnder('dist', true);
    expect(files).toContain('dist/index.html');
    expect(files.some((f) => f.endsWith('/preview.html'))).toBe(false);
    expect(
      files
        .filter((f) => f.endsWith('.js'))
        .some((f) => readFileSync(f, 'utf8').includes('https://react.dev/errors/')),
    ).toBe(true);
    expect(
      files
        .filter((f) => /\.(html|css)$/.test(f))
        .flatMap((f) => networkIssues(f, readFileSync(f, 'utf8'), true).map((issue) => [f, issue])),
    ).toEqual([]);
  });
});
