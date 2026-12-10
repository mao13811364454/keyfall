import { readdirSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { numericToken } from '../../styles/numericToken';
import { describe, it, expect } from 'vitest';
import { VIEWPORT_PAD_X_PX, VIEWPORT_PAD_Y_PX } from '../../contracts';

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
    f.name.startsWith('.')
      ? []
      : f.isDirectory()
        ? cssFiles(join(dir, f.name))
        : f.name.endsWith('.css')
          ? [join(dir, f.name)]
          : [],
  );
}
const tokenFile = resolve('src/styles/tokens.css');
const clean = (file: string) => readFileSync(file, 'utf8').replace(/[/][*][\s\S]*?[*][/]/g, '');
const blocks = (source: string) =>
  [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1]!.trim(), body: m[2]! }));
const tokenBlocks = blocks(clean(tokenFile));
const values = (selector: string) =>
  Object.fromEntries(
    tokenBlocks
      .filter((b) => b.selector === selector)
      .flatMap((b) =>
        [...b.body.matchAll(/--kf-([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]),
      ),
  );
const light = values(':root');
const dark = { ...light, ...values(':root[data-theme="dark"]') };
describe('A design tokens', () => {
  it('A1 rejects raw numeric declarations by property, colors, and text-group dimming', () => {
    for (const file of [...cssFiles('src/styles'), ...cssFiles('src/ui')]) {
      if (resolve(file) === tokenFile) continue;
      for (const { selector, body } of blocks(clean(file)))
        for (const declaration of body.split(';')) {
          const [, prop = '', value = ''] = declaration.trim().match(/^([\w-]+):\s*([\s\S]+)$/) ?? [];
          const raw = value.replace(/var\(--kf-[\w-]+\)/g, '');
          expect(raw, file + declaration).not.toMatch(/#[\da-f]{3,8}\b|(?:rgba?|hsla?)\(/i);
          if (prop === 'opacity' && /data-tone|data-quiet/.test(selector)) throw Error(selector);
          if (prop === 'z-index') expect(raw.trim()).toBe('');
          if (/^(animation|transition)/.test(prop)) expect(raw).not.toMatch(/[\d.]m?s\b/);
          for (const m of raw.matchAll(/-?(?:\d*\.\d+|\d+)(?:[a-z]+|%)?/gi)) {
            expect(
              ['0', '1px', '50%', '100%', '100vh', ...(prop === 'opacity' ? ['1'] : [])],
              file + ' ' + declaration,
            ).toContain(m[0]);
          }
        }
    }
  });
  it('reads equivalent development and minified CSS units, rejecting invalid tokens', () => {
    const style = document.documentElement.style;
    for (const [raw, unit, expected] of [['360ms','ms',360], ['.36s','ms',360], ['.3','',0.3]] as const) {
      style.setProperty('--test', raw);
      expect(numericToken(style, '--test', unit)).toBe(expected);
    }
    for (const raw of ['', 'calc(1px)', '12px', 'NaN', 'Infinity', '12']) {
      style.setProperty('--test', raw);
      expect(() => numericToken(style, '--test', 'ms')).toThrow('--test');
    }
    style.removeProperty('--test');
  });
  it('defines the two firework palettes, six reduced-motion gradients and stage-relative sizes', () => {
    const names = ['combo-good', 'combo-perfect', ...['rose', 'coral', 'gold', 'jade', 'blue', 'violet'].map(c => 'firework-' + c)];
    for (const [palette, expected] of [
      [light, ['#14705B', '#875814', '#A64760', '#97512E', '#87630C', '#317256', '#235F9D', '#6C5496']],
      [values(':root[data-theme="dark"]'), ['#67D8B3', '#F1C779', '#EFA6B8', '#E7AA89', '#E7C775', '#8ACCAF', '#95BBE7', '#B9A8DE']],
    ] as const) {
      expect(names.map(name => palette[name])).toEqual(expected);
      const surface = palette['firework-reduced-bg']!;
      expect(surface.match(/radial-gradient/g)).toHaveLength(6);
      for (const name of names.slice(2)) expect(surface).toContain('var(--kf-' + name + ')');
    }
    expect(light).toMatchObject({
      'firework-short-radius': '0.75', 'firework-end-scale': '0.35', 'firework-flash-alpha': '0.30',
      'combo-spark-size': 'var(--kf-space-1)', 'combo-spark-gap': 'var(--kf-space-1)',
      'combo-spark-radius': 'var(--kf-radius-pill)',
    });
    expect(values('[data-kf-stage]')).toMatchObject({
      'firework-dot-size': 'calc(var(--u) * var(--kf-firework-dot-scale))',
      'combo-num-h': 'calc(var(--kf-combo-size) * var(--kf-line-tight))',
      'hand-hint-top': 'calc(var(--u) * var(--kf-hand-hint-top-scale))',
    });
    expect(light).toMatchObject({
      'z-hand': '3',
      'seg-item-min-w-compact': '23px',
      'icon-btn-compact': '28px',
      'control-pad-x-compact': '6px',
      'hand-active-halo-w': '4px',
      'hand-active-stroke-w': '2px',
      'hand-active-stroke-opacity': '0.94',
    });
  });
  it('removes unused runway guide tokens from every theme and stage', () => {
    expect(clean(tokenFile)).not.toMatch(/--kf-(?:guide-|z-guide\b)/);
  });
  it('A2 shell and HUD budgets', () => {
    expect(parseFloat(light['page-pad-x']!) * 2).toBe(VIEWPORT_PAD_X_PX);
    expect(
      ['page-pad-top', 'topbar-h', 'topbar-gap', 'page-pad-bottom'].reduce(
        (a, k) => a + parseFloat(light[k]!),
        0,
      ),
    ).toBe(VIEWPORT_PAD_Y_PX);
    expect(light['panel-max-height']).toBe(
      'calc(100vh - var(--kf-page-pad-top) - var(--kf-topbar-h) - var(--kf-page-pad-bottom))',
    );
    expect([light['hud-score-min-w'], light['hud-progress-min-w']]).toEqual(['6ch', '5ch']);
  });
  it('A4 derives dimensions on the stage at both fixture sizes', () => {
    for (const b of tokenBlocks) if (b.body.includes('var(--u)')) expect(b.selector).toBe('[data-kf-stage]');
    const stage = values('[data-kf-stage]');
    for (const [u, normal, wide, sub, radius, offset, blur] of [
      [36, 12.96, 10, 9, 5.04, 5.76, 11.52],
      [56, 20.16, 12.32, 10.08, 7.84, 8.96, 17.92],
    ] as const) {
      for (const [name, expected] of [
        ['legend', normal],
        ['legend-wide', wide],
        ['legend-sub', sub],
      ] as const) {
        expect(stage[name + '-size']).toBe(
          'max(var(--kf-' + name + '-min), calc(var(--u) * var(--kf-' + name + '-scale)))',
        );
        expect(Math.max(parseFloat(light[name + '-min']!), u * Number(light[name + '-scale']))).toBeCloseTo(
          expected,
          6,
        );
      }
      expect(stage['key-radius']).toBe('calc(var(--u) * var(--kf-key-radius-scale))');
      expect(u * Number(light['key-radius-scale'])).toBeCloseTo(radius, 6);
      const shadow = [...stage['note-shadow']!.matchAll(/calc\(var\(--u\) \* ([\d.]+)\)/g)].map(
        (m) => Number(m[1]) * u,
      );
      expect(shadow[0]).toBeCloseTo(offset, 6);
      expect(shadow[1]).toBeCloseTo(blur, 6);
    }
  });
});
type RGB = [number, number, number];
function color(token: string, base: RGB): RGB {
  if (token.startsWith('#'))
    return [0, 1, 2].map((i) => parseInt(token.slice(1 + i * 2, 3 + i * 2), 16)) as RGB;
  const channels = token.match(/[\d.]+/g)!.map(Number);
  const alpha = channels[3]!;
  return base.map((v, i) => alpha * channels[i]! + (1 - alpha) * v) as RGB;
}
function luminance(rgb: RGB) {
  const linear = rgb
    .map((c) => c / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}
describe.each([
  ['light', light],
  ['dark', dark],
] as const)('A3 composited contrast %s', (theme, t) => {
  it('covers every surface, overlay and WCAG threshold in the locked table', () => {
    function contrastOf(fgRgb: RGB, bgRgb: RGB, threshold: number, label: string) {
      const a = luminance(fgRgb) + 0.05;
      const b = luminance(bgRgb) + 0.05;
      expect(Math.max(a, b) / Math.min(a, b), label).toBeGreaterThanOrEqual(threshold);
    }
    function pair(fg: string, bg: string, threshold = 4.5, overlay?: string) {
      const bottom = color(t[bg]!, [0, 0, 0]);
      const back = overlay ? color(t[overlay]!, bottom) : bottom;
      contrastOf(color(t[fg]!, back), back, threshold, [theme, fg, bg, overlay].join(' '));
    }
    function pairWithAlpha(fg: string, alpha: number, bgRgb: RGB, threshold: number, label: string) {
      const fgOpaque = color(t[fg]!, bgRgb);
      const composited = bgRgb.map((v, i) => alpha * fgOpaque[i]! + (1 - alpha) * v) as RGB;
      contrastOf(composited, bgRgb, threshold, label);
    }
    const fingers = ['pinky', 'ring', 'middle', 'leftIndex', 'rightIndex', 'thumb'] as const;
    for (const finger of fingers) {
      const bg = 'finger-' + finger + '-fill';
      for (const overlay of [undefined, 'target-fill-boost', 'key-pressed-overlay'])
        pair('text-primary', bg, 7, overlay);
      pair('accent', bg, 3);
      pair('feedback-wrong-edge', bg, 3);
    }
    for (const bg of ['finger-neutral-fill', 'key-out-of-pool-fill']) {
      pair('text-tertiary', bg);
      pair('text-tertiary', bg, 4.5, 'key-pressed-overlay');
    }
    pair('text-secondary', 'control-thumb-quiet');
    pair('text-tertiary', 'bg-canvas', 4.5, 'control-track-quiet');
    pair('text-tertiary', 'bg-canvas');
    pair('text-primary', 'control-thumb');
    for (const bg of ['bg-canvas', 'bg-surface', 'control-track', 'notice-bg']) pair('text-secondary', bg);
    pair('text-secondary', 'control-track', 4.5, 'control-hover');
    for (const tier of ['good', 'perfect']) pair('combo-' + tier, 'bg-canvas');
    pair('on-accent', 'accent');
    pair('badge-mastered-text', 'bg-surface', 4.5, 'badge-mastered-bg');
    pair('badge-perfect-text', 'badge-perfect-bg');
    pair('on-danger', 'danger');
    for (const fg of ['danger', 'accent']) {
      pair(fg, 'bg-surface');
      pair(fg, 'bg-surface', 4.5, fg + '-soft');
    }
    pair('checkin-done', 'checkin-empty', 3);
    for (const level of ['weak', 'mastered']) pair('heat-' + level + '-marker', 'heat-' + level + '-fill', 3);
    for (const level of ['weak', 'mastered', 'unseen', 'learning'])
      pair('text-primary', 'heat-' + level + '-fill');
    pair('text-faint-large', 'bg-canvas', 3);
    pair('text-primary', 'bg-canvas', 7);

    // V1.2 hand guide & posture card composited contrast gates
    pair('text-primary', 'bg-canvas', 4.5, 'hand-hint-bg');
    for (const bg of ['posture-surface-muted', 'posture-diagram-bg']) {
      pair('text-primary', bg, 4.5);
      pair('text-secondary', bg, 4.5);
    }
    pair('hand-active-halo', 'target-ring', 3);

    const strokeAlpha = Number(t['hand-active-stroke-opacity']);
    const haloRgb = color(t['hand-active-halo']!, [0, 0, 0]);
    const plateRgb = color(t['plate']!, [0, 0, 0]);
    const hintBgRgb = color(t['hand-hint-bg']!, color(t['bg-canvas']!, [0, 0, 0]));

    for (const finger of fingers) {
      const accentKey = 'hand-accent-' + finger;
      const fillRgb = color(t['finger-' + finger + '-fill']!, [0, 0, 0]);
      const fillBoostRgb = color(t['target-fill-boost']!, fillRgb);
      const fillPressRgb = color(t['key-pressed-overlay']!, fillRgb);

      // Hint color dot on hint pill background >= 3:1
      contrastOf(color(t[accentKey]!, hintBgRgb), hintBgRgb, 3, `${theme} dot ${accentKey}`);

      // Active stroke composited at 0.94 over halo, own key fill (+target/+pressed), and plate >= 3:1
      pairWithAlpha(accentKey, strokeAlpha, haloRgb, 3, `${theme} ${accentKey} on halo`);
      pairWithAlpha(accentKey, strokeAlpha, fillRgb, 3, `${theme} ${accentKey} on fill`);
      pairWithAlpha(accentKey, strokeAlpha, fillBoostRgb, 3, `${theme} ${accentKey} on fill+target`);
      pairWithAlpha(accentKey, strokeAlpha, fillPressRgb, 3, `${theme} ${accentKey} on fill+pressed`);
      pairWithAlpha(accentKey, strokeAlpha, plateRgb, 3, `${theme} ${accentKey} on plate`);

      if (theme === 'light') {
        // Light theme: all 6 accents over all 6 edges (including cross-color edges) >= 3:1
        for (const edgeFinger of fingers) {
          const edgeRgb = color(t['finger-' + edgeFinger + '-edge']!, [0, 0, 0]);
          pairWithAlpha(
            accentKey,
            strokeAlpha,
            edgeRgb,
            3,
            `${theme} ${accentKey} on edge ${edgeFinger}`,
          );
        }
      } else {
        // Dark theme: dark halo vs all 6 edges >= 3:1
        const edgeRgb = color(t['finger-' + finger + '-edge']!, [0, 0, 0]);
        contrastOf(haloRgb, edgeRgb, 3, `${theme} halo vs edge ${finger}`);
      }
    }
  });
});
