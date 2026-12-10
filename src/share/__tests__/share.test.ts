import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoundResult } from '../../contracts';
import {
  CARD_FONT, CARD_LAYOUT, buildResultCardData, copyCurrentUrl, exportResultCardPng,
  formatShareFilename, readResultCardPalette, renderResultCard, resolveShareOrigin,
} from '../index';

const url = 'https://keyfall.example.com/?mode=speed#s1';
const day = '2026-12-10';
const round: RoundResult = {
  mode: 'stages', stageOrLevel: 1, stageSpeed: 'medium', score: 800, maxCombo: 8,
  notesTotal: 60, hits: 8, misses: 52, wrongKeyPresses: 1, avgReactionMs: 0,
  accuracy: 8 / 60, kpm: 8, badge: null, isFirstRound: true, firstRound: null, saveOk: true,
};
const card = buildFixture();

function buildFixture() {
  return {
    brand: 'KeyFall', mode: round.mode, stageOrLevel: round.stageOrLevel, modeLabel: '分指闯关',
    roundTitle: '第 1 关 · 基准大本营', kpm: round.kpm, accuracy: round.accuracy,
    maxCombo: round.maxCombo, avgReactionMs: round.avgReactionMs, score: round.score,
    hits: round.hits, notesTotal: round.notesTotal, badge: round.badge,
    isFirstRound: round.isFirstRound, firstRoundKpmDelta: null, checkInDays: 1,
    achievements: ['首局纪录'], dateStr: day, shareOrigin: 'KeyFall', authorSignature: 'Made by Mao',
    shareTagline: '十指盲打音游 · 免费纯本地 · 电脑浏览器打开即练',
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
});

function clipboard(writeText?: (value: string) => Promise<void>) {
  vi.stubGlobal('navigator', { clipboard: writeText ? { writeText } : undefined });
}

function focusedButton() {
  const button = document.createElement('button');
  document.body.append(button);
  button.focus();
  return button;
}

function execCopy(copy: (command: string) => boolean) {
  const previous = Object.getOwnPropertyDescriptor(document, 'execCommand');
  const spy = vi.fn(copy);
  Object.defineProperty(document, 'execCommand', { value: spy, configurable: true });
  const restore = vi.fn(() => {
    if (previous) Object.defineProperty(document, 'execCommand', previous);
    else Reflect.deleteProperty(document, 'execCommand');
  });
  return { spy, restore };
}

describe('copyCurrentUrl', () => {
  it('copies the explicit and current URLs with query and fragment intact, and skips empty URLs', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    clipboard(writeText);
    const original = location.href;
    window.history.replaceState(null, '', '/?mode=speed#s1');
    try {
      const current = window.location.href;
      await expect(copyCurrentUrl(url)).resolves.toEqual({ status: 'copied', url });
      await expect(copyCurrentUrl()).resolves.toEqual({ status: 'copied', url: current });
      await expect(copyCurrentUrl('')).resolves.toEqual({ status: 'fallback_manual', url: '' });
      expect(writeText.mock.calls).toEqual([[url], [current]]);
      expect(document.querySelector('textarea')).toBeNull();
    } finally {
      window.history.replaceState(null, '', original);
    }
  });

  it.each(['rejected', 'unavailable', 'throwing'])('uses a selected readonly textarea and restores focus when writeText is %s', async (kind) => {
    clipboard(kind === 'unavailable' ? undefined : () => {
      if (kind === 'throwing') throw new Error('clipboard unavailable');
      return Promise.reject(new Error('clipboard denied'));
    });
    const button = focusedButton();
    const { spy, restore } = execCopy(() => {
      const field = document.activeElement as HTMLTextAreaElement;
      expect(field.tagName).toBe('TEXTAREA');
      expect(field.readOnly).toBe(true);
      expect(field.value).toBe(url);
      expect([field.selectionStart, field.selectionEnd]).toEqual([0, url.length]);
      return true;
    });
    try {
      await expect(copyCurrentUrl(url)).resolves.toEqual({ status: 'copied', url });
      expect(spy).toHaveBeenCalledExactlyOnceWith('copy');
      expect(document.querySelector('textarea')).toBeNull();
      expect(document.activeElement).toBe(button);
    } finally {
      restore();
    }
  });

  it.each(['returns false', 'throws'])('cleans up and returns manual fallback when execCommand %s', async (kind) => {
    clipboard(vi.fn().mockRejectedValue(new Error('clipboard denied')));
    const button = focusedButton();
    const { spy, restore } = execCopy(() => {
      if (kind === 'throws') throw new Error('copy denied');
      return false;
    });
    try {
      await expect(copyCurrentUrl(url)).resolves.toEqual({ status: 'fallback_manual', url });
      expect(spy).toHaveBeenCalledExactlyOnceWith('copy');
      expect(document.querySelector('textarea')).toBeNull();
      expect(document.activeElement).toBe(button);
    } finally {
      restore();
    }
  });

  it.each([true, false])('has no textarea, execCommand or focus side effects (aborted before call: %s)', async (abortedBeforeCall) => {
    const controller = new AbortController();
    const button = focusedButton();
    const create = vi.spyOn(document, 'createElement');
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    const { spy, restore } = execCopy(() => true);
    let rejectWrite!: (error: Error) => void;
    const writeText = vi.fn(() => new Promise<void>((_, reject) => { rejectWrite = reject; }));
    clipboard(writeText);
    try {
      if (abortedBeforeCall) controller.abort();
      const result = copyCurrentUrl(url, { signal: controller.signal });
      if (!abortedBeforeCall) {
        expect(writeText).toHaveBeenCalledExactlyOnceWith(url);
        controller.abort();
        rejectWrite(new Error('clipboard denied after abort'));
      } else expect(writeText).not.toHaveBeenCalled();
      await expect(result).resolves.toEqual({ status: 'fallback_manual', url });
      expect(create.mock.calls.filter(([tag]) => tag === 'textarea')).toHaveLength(0);
      expect(spy).not.toHaveBeenCalled();
      expect(focus).not.toHaveBeenCalled();
      expect(document.querySelector('textarea')).toBeNull();
      expect(document.activeElement).toBe(button);
    } finally {
      restore();
    }
  });
});

describe('share metadata', () => {
  it.each([
    ['', ''], ['localhost:5173', 'localhost'], ['dev.LOCALHOST', 'dev.LOCALHOST'],
    ['127.0.0.1:4173', '127.0.0.1'], ['127.0.0.2:4173', '127.0.0.2'],
    ['127.255.64.9', '127.255.64.9'], ['0.0.0.0', '0.0.0.0'], ['[::1]:5173', '[::1]'],
    ['keyfall.test', 'keyfall.test'], ['keyfall.local:8000', 'keyfall.local'],
    ['10.4.5.6', '10.4.5.6'], ['172.16.0.1', '172.16.0.1'], ['172.31.255.255', '172.31.255.255'],
    ['192.168.1.5:5173', '192.168.1.5'],
  ])('uses the brand for local origin %s', (host, hostname) => {
    expect(resolveShareOrigin({ host, hostname })).toBe('KeyFall');
  });

  it.each([
    ['keyfall.example.com', 'keyfall.example.com'],
    ['keyfall.example.com:8443', 'keyfall.example.com'],
    ['172.15.0.1', '172.15.0.1'], ['172.32.0.1', '172.32.0.1'],
    ['[2001:db8::1]:8443', '[2001:db8::1]'],
  ])('preserves the entire public host %s', (host, hostname) => {
    expect(resolveShareOrigin({ host, hostname })).toBe(host);
  });

  it.each(['  https://keyfall.pages.dev/  ', 'http://keyfall.pages.dev//', 'keyfall.pages.dev'])(
    'prefers the normalized configured domain %j over the current host', (publicUrl) => {
      const hostname = 'current.example.com';
      expect(resolveShareOrigin({ host: hostname, hostname }, publicUrl)).toBe('keyfall.pages.dev');
    },
  );

  it.each(['', '   ', ' https:/// '])('falls back to the current host or brand for empty configuration %j', (publicUrl) => {
    expect(resolveShareOrigin({ host: 'current.example.com:8443', hostname: 'current.example.com' }, publicUrl))
      .toBe('current.example.com:8443');
    expect(resolveShareOrigin({ host: 'localhost:5173', hostname: 'localhost' }, publicUrl)).toBe('KeyFall');
  });

  it('uses the mode, round number and cleaned date in a deterministic filename', () => {
    expect(formatShareFilename(round, day)).toBe('keyfall-stage-1-2026-12-10.png');
    expect(formatShareFilename({ mode: 'speed', stageOrLevel: 10 }, ' 2026-12-10!')).toBe('keyfall-speed-10-2026-12-10.png');
    for (const invalid of ['', '///']) {
      expect(formatShareFilename(round, invalid)).toBe('keyfall-stage-1-unknown.png');
    }
  });

  it('maps measured results, check-ins, comparison and sharing overrides', () => {
    const input = {
      roundResult: round,
      checkIns: [{ date: day, done: true, isToday: true }, { date: '2026-12-09', done: false, isToday: false }],
      dateStr: day, modeLabel: card.modeLabel, roundTitle: card.roundTitle, achievements: card.achievements,
    };
    expect(buildResultCardData({ ...input, shareOrigin: 'KeyFall' })).toEqual(card);
    expect(buildResultCardData({
      ...input,
      roundResult: {
        ...round, badge: 'mastered', isFirstRound: false, avgReactionMs: null,
        firstRound: { mode: 'speed', stageOrLevel: 3, kpm: 11, accuracy: 0.5, recordedAt: day },
      },
      shareOrigin: 'keyfall.example.com:8443', authorSignature: 'Mao', shareTagline: '自定义推广文案',
    })).toMatchObject({ firstRoundKpmDelta: -3, avgReactionMs: null, badge: 'mastered',
      shareOrigin: 'keyfall.example.com:8443', authorSignature: 'Mao', shareTagline: '自定义推广文案' });
    expect(buildResultCardData({ ...input, shareTagline: '' }).shareTagline).toBe('');
  });
});

function mockCanvas() {
  const width = (value: string) => [...value].length * 8;
  const drawn: {
    value: string; x: number; y: number; align: CanvasTextAlign;
    baseline: CanvasTextBaseline; font: string; color: string;
  }[] = [];
  const ctx = {
    textAlign: 'left' as CanvasTextAlign, textBaseline: 'alphabetic' as CanvasTextBaseline, font: '', fillStyle: '',
    measureText: vi.fn((value: string) => ({ width: width(value) })),
    fillText: vi.fn((value: string, x: number, y: number) => {
      drawn.push({ value, x, y, align: ctx.textAlign, baseline: ctx.textBaseline, font: ctx.font, color: ctx.fillStyle });
    }),
    fillRect: vi.fn(), beginPath: vi.fn(), closePath: vi.fn(), moveTo: vi.fn(),
    arcTo: vi.fn(), fill: vi.fn(), stroke: vi.fn(), lineTo: vi.fn(), scale: vi.fn(),
  };
  const canvas = document.createElement('canvas');
  vi.spyOn(canvas, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  return { canvas, ctx, drawn, width };
}

describe('result card rendering', () => {
  it('uses the actual CSS display font stack and a 16px pair gap', () => {
    const css = readFileSync('src/styles/tokens.css', 'utf8');
    const font = css.match(/--kf-font-display:\s*([^;]+);/)?.[1]?.replace(/\s+/g, ' ');
    expect(font).toBeDefined();
    expect(CARD_FONT).toBe(font);
    expect(CARD_LAYOUT.pairGap).toBe(16);
  });

  it('reads theme tokens and uses theme-specific defaults for missing values', () => {
    const style = document.createElement('div').style;
    style.setProperty('--kf-accent', '#ABCDEF');
    expect(readResultCardPalette('light', style)).toMatchObject({
      theme: 'light', accent: '#ABCDEF', bg: '#F5F5F7', surface: '#FFFFFF',
    });
    expect(readResultCardPalette('dark', style)).toMatchObject({
      theme: 'dark', accent: '#ABCDEF', bg: '#0F0F11', surfaceMuted: '#26262A',
    });
  });

  it('renders paired rows right first with at least 16px clearance even when both sides are long', () => {
    const { canvas, ctx, drawn, width } = mockCanvas();
    const palette = readResultCardPalette('light');
    expect(renderResultCard(canvas, {
      ...card, shareOrigin: 'subdomain.'.repeat(30), authorSignature: 'signature '.repeat(30),
      kpm: 123456789012345, hits: 12345678901234, notesTotal: 123456789012345,
      isFirstRound: false, firstRoundKpmDelta: 1234567890123456,
    }, palette)).toBe(true);
    expect([canvas.width, canvas.height]).toEqual([1080, 1350]);
    expect(ctx.scale).toHaveBeenCalledExactlyOnceWith(2, 2);
    for (const [y, rightMax] of [[440, 160], [604, 180]] as const) {
      const pair = drawn.filter((entry) => entry.y === y);
      expect(pair).toHaveLength(2);
      const right = pair[0]!;
      const left = pair[1]!;
      expect(right).toMatchObject({ x: 480, align: 'right' });
      expect(left).toMatchObject({ x: 60, align: 'left' });
      expect(right.value).toMatch(/…$/);
      expect(left.value).toMatch(/…$/);
      expect(width(right.value)).toBeLessThanOrEqual(rightMax);
      expect(right.x - width(right.value) - left.x - width(left.value)).toBeGreaterThanOrEqual(16);
    }
    expect(drawn.find(({ y }) => y === 440)?.color).toBe(palette.gain);
    for (const entry of drawn.filter(({ y }) => y === 604)) {
      expect(entry).toMatchObject({ baseline: 'middle', font: `600 13px ${CARD_FONT}`, color: palette.textSecondary });
    }
  });

  it.each([card.shareTagline, '十指盲打音游'.repeat(30)])(
    'renders the tagline on the second line and fits it to the content width',
    (shareTagline) => {
      const { canvas, drawn, width } = mockCanvas();
      const palette = readResultCardPalette('dark');
      renderResultCard(canvas, { ...card, shareTagline }, palette);
      const tagline = drawn.find(({ y }) => y === 625);
      expect(tagline).toMatchObject({
        x: 60, align: 'left', baseline: 'middle', font: `400 12px ${CARD_FONT}`, color: palette.textTertiary,
      });
      const { value, x } = tagline!;
      expect(x + width(value)).toBeLessThanOrEqual(480);
      if (width(shareTagline) <= 420) {
        expect(value).toBe(shareTagline);
      } else {
        expect(value).toMatch(/…$/);
        const prefix = value.slice(0, -1);
        expect(shareTagline.startsWith(prefix)).toBe(true);
        expect(width(shareTagline.slice(0, prefix.length + 1) + '…')).toBeGreaterThan(420);
      }
    },
  );

  it('omits the second watermark line when the tagline is empty', () => {
    const { canvas, drawn } = mockCanvas();
    renderResultCard(canvas, { ...card, shareTagline: '' }, readResultCardPalette('light'));
    expect(drawn.some(({ y }) => y === 625)).toBe(false);
  });

  it.each([null, 0])('renders reaction %s distinctly and omits the empty achievement area', (avgReactionMs) => {
    const { canvas, drawn } = mockCanvas();
    renderResultCard(canvas, { ...card, avgReactionMs, achievements: [] }, readResultCardPalette('dark'));
    expect(drawn.find(({ x, y }) => x === 80 && y === 358)?.value).toBe(avgReactionMs === null ? '—' : '0');
    expect(drawn.some(({ value, x, y }) => value === 'ms' && x === 92 && y > 358)).toBe(avgReactionMs === 0);
    expect(drawn.some(({ y }) => y >= 478 && y < 584)).toBe(false);
  });

  it('counts the replaced chip in +N and rolls back additional chips when the counter needs more room', () => {
    const { canvas, drawn, width } = mockCanvas();
    const achievements = ['a'.repeat(80), 'b'.repeat(44), 'c', 'd'.repeat(80), ...Array<string>(100).fill('e')];
    const palette = readResultCardPalette('dark');
    renderResultCard(canvas, { ...card, achievements, badge: 'perfect' }, palette);
    expect(drawn).toContainEqual(expect.objectContaining({ y: 478, value: '本次成就' }));
    const chips = drawn.filter(({ y }) => y === 508.5 || y === 546.5);
    const overflow = chips.at(-1)!;
    expect(overflow.value).toMatch(/^\+\d+$/);
    expect(chips.length - 1 + Number(overflow.value)).toBe(achievements.length);
    expect(chips[0]).toMatchObject({ x: 74, value: expect.stringMatching(/…$/), color: palette.badgePerfectText });
    for (const { x, value } of chips) expect(x + width(value) + 14).toBeLessThanOrEqual(480);
  });
});

describe('PNG export', () => {
  const filename = 'keyfall-stage-1-2026-12-10.png';
  const dataUrl = 'data:image/png;base64,AAAA';
  const exported = () => exportResultCardPng(card, readResultCardPalette('light'));

  function download() {
    const clicked: { filename: string; href: string; attached: boolean }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ filename: this.download, href: this.href, attached: this.isConnected });
    });
    return clicked;
  }

  function encoding(blob: Blob | null) {
    const { canvas } = mockCanvas();
    const toBlob = vi.spyOn(canvas, 'toBlob').mockImplementation((callback) => {
      queueMicrotask(() => callback(blob));
    });
    const toDataURL = vi.spyOn(canvas, 'toDataURL').mockReturnValue(dataUrl);
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => tag === 'canvas' ? canvas : create(tag));
    return { canvas, toBlob, toDataURL };
  }

  it('downloads the Blob created by the callback and releases its object URL after clicking', async () => {
    vi.useFakeTimers();
    const blob = new Blob(['png'], { type: 'image/png' });
    const { toBlob, toDataURL } = encoding(blob);
    const createObjectURL = vi.fn().mockReturnValue('blob:https://keyfall.example.com/card');
    const revokeObjectURL = vi.fn();
    class DownloadURL extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    }
    vi.stubGlobal('URL', DownloadURL);
    const clicked = download();
    await expect(exported()).resolves.toEqual({ ok: true, filename });
    expect(toBlob).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 'image/png');
    expect(toDataURL).not.toHaveBeenCalled();
    expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(blob);
    expect(clicked).toEqual([{ filename, href: 'blob:https://keyfall.example.com/card', attached: true }]);
    expect(document.querySelector('a[download]')).toBeNull();
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:https://keyfall.example.com/card');
  });

  it.each(['null', 'missing', 'throws'])('downloads a PNG data URL when toBlob is %s', async (kind) => {
    const { canvas, toBlob, toDataURL } = encoding(null);
    if (kind === 'missing') Object.defineProperty(canvas, 'toBlob', { value: undefined });
    if (kind === 'throws') toBlob.mockImplementation(() => { throw new Error('no Blob encoding'); });
    const clicked = download();
    await expect(exported()).resolves.toEqual({ ok: true, filename });
    expect(toDataURL).toHaveBeenCalledExactlyOnceWith('image/png');
    expect(clicked).toEqual([{ filename, href: dataUrl, attached: true }]);
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it.each(['', 'data:image/png;base64,', 'data:image/jpeg;base64,AAAA', 'throws'])('reports encode_failed for invalid PNG fallback %j', async (value) => {
    const { toDataURL } = encoding(null);
    toDataURL.mockImplementation(() => {
      if (value === 'throws') throw new Error('no data URL encoding');
      return value;
    });
    const clicked = download();
    await expect(exported()).resolves.toEqual({ ok: false, filename, reason: 'encode_failed' });
    expect(clicked).toEqual([]);
  });

  it('reports canvas_unsupported when the canvas has no 2D context', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    await expect(exported()).resolves.toEqual({ ok: false, filename, reason: 'canvas_unsupported' });
  });

  it('reports download_failed and removes the anchor when the browser rejects the click', async () => {
    encoding(null);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => { throw new Error('download denied'); });
    await expect(exported()).resolves.toEqual({ ok: false, filename, reason: 'download_failed' });
    expect(document.querySelector('a[download]')).toBeNull();
  });
});
