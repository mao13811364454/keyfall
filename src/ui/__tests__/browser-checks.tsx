import { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { getKeyDef, getRowTopYU, type HudSnapshot, type RenderNote } from '../../contracts';
import { Hud, type HudController, copy, StageLayout, Runway, RunwayRenderer, KeyboardView, type KeyboardController } from '../index';

const report = document.getElementById('report')!;
const viewport = document.querySelector('iframe')!;
const root = createRoot(document.getElementById('fixture')!);
const renderer = createRef<RunwayRenderer>();
const keyboard = createRef<KeyboardController>();
const hud: HudSnapshot = {
  score: 0,
  combo: 0,
  comboTier: 'none',
  multiplier: 1,
  notesTotal: 60,
  notesJudged: 0,
  remainingMs: null,
  progress: 0,
  blindPhase: 'none',
};
function log(value: string) {
  report.textContent += '\n' + value;
}
function check(test: boolean, message: string) {
  if (!test) throw Error(message);
}
function near(actual: number, target: number, tolerance = 0.1) {
  check(Math.abs(actual - target) <= tolerance, actual + ' ≠ ' + target);
}
const tick = () =>
  new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
function scene(unit: number) {
  flushSync(() =>
    root.render(
      <StageLayout unitPx={unit}>
        <KeyboardView resolvedOs="mac" phase="playing" pool={['KeyF', 'Enter', 'Space']} ref={keyboard} />
        <Runway ref={renderer} resolvedOs="mac" />
      </StageLayout>,
    ),
  );
}
function draw(code: string, extra: Partial<RenderNote> = {}) {
  const note: RenderNote = {
    id: code,
    code,
    yU: getRowTopYU(getKeyDef(code)!.row),
    opacity: 1,
    isBlind: false,
    status: 'pending',
    ...extra,
  };
  const frame = { nowMs: 0, hud, notes: [note], primaryTargetNoteId: note.id };
  renderer.current!.render(frame);
  keyboard.current!.render(frame);
}
function cap() {
  return document.querySelector<HTMLElement>('#fixture [data-note-id]')!;
}
function key(code: string) {
  return document.querySelector<HTMLElement>('#fixture [data-code="' + code + '"]')!;
}
function checkGeometry() {
  for (const [u, width, radius, normal, wide, sub, offset, blur] of [
    [36, 31.68, 5.04, 12.96, 10, 9, 5.76, 11.52],
    [56, 49.28, 7.84, 20.16, 12.32, 10.08, 8.96, 17.92],
  ] as const) {
    scene(u);
    draw('KeyF');
    for (const el of [cap(), key('KeyF')]) {
      const css = getComputedStyle(el);
      near(parseFloat(css.width), width);
      near(parseFloat(css.height), u);
      near(parseFloat(css.borderRadius), radius);
      near(parseFloat(css.fontSize), normal);
    }
    const shadow = getComputedStyle(cap()).boxShadow;
    const lengths = [...shadow.matchAll(/(-?[\d.]+)px/g)].map((m) => Number(m[1]));
    near(lengths[1]!, offset);
    near(lengths[2]!, blur);
    near(parseFloat(getComputedStyle(key('Enter')).fontSize), wide);
    near(parseFloat(getComputedStyle(key('MetaLeft').querySelector('small')!).fontSize), sub);
    log(
      'u=' +
        u +
        ' ' +
        getComputedStyle(cap()).width +
        ' × ' +
        getComputedStyle(cap()).height +
        ' · ' +
        [radius, normal, wide, sub, offset, blur].join(' / '),
    );
  }
  scene(50);
  for (const code of ['KeyF', 'Enter', 'Space']) {
    draw(code);
    const centers = [key(code), cap()].map((el) => {
      const rect = el.getBoundingClientRect();
      return rect.left + rect.width / 2;
    });
    const deviation = Math.max(...centers) - Math.min(...centers);
    near(deviation, 0, 0.01);
    log(code + ' Δ=' + deviation + 'px');
  }
}
function checkReuse() {
  draw('KeyF');
  const slot = cap();
  const pool = slot.parentElement!;
  check([...pool.querySelectorAll('*')].every(el => el.matches('[data-span][data-finger]')), 'unexpected element in note pool');
  const changes = new MutationObserver(() => {});
  changes.observe(pool, { subtree: true, childList: true });
  check(key('KeyF').dataset.target === 'true', 'primary');
  const hit = {
    type: 'judgment',
    kind: 'hit',
    noteId: 'KeyF',
    code: 'KeyF',
    isBlind: false,
    atMs: 0,
    yU: 2, opacityAtHit: 1, travelDurationMs: 1000, reactionMs: 300,
    comboAfter: 1, comboTier: 'none', milestone: null,
  } as const;
  renderer.current!.onFeedback(hit);
  keyboard.current!.onFeedback(hit);
  for (const opacity of [1, 0.5, 0]) {
    draw('KeyF', { id: 'blind', isBlind: true, opacity });
    check(cap() === slot && !key('KeyF').dataset.target, 'slot reuse');
    near(Number(getComputedStyle(slot).opacity), opacity, 0.00001);
    check(getComputedStyle(slot).visibility === (opacity ? 'visible' : 'hidden'), 'visibility');
  }
  const layer = document.querySelector('#fixture [data-kf-feedback-layer]')!;
  const active = layer.querySelectorAll('[data-active]').length;
  draw('KeyF', { id: 'blind', isBlind: true, opacity: 0, status: 'missed' });
  renderer.current!.onFeedback({ ...hit, kind: 'miss', reactionMs: null, opacityAtHit: 0, comboAfter: 0, noteId: 'blind', isBlind: true });
  check(
    layer.querySelectorAll('[data-active]').length === active && getComputedStyle(slot).visibility === 'hidden',
    'miss',
  );
  check(changes.takeRecords().length === 0, 'note pool child list changed');
  changes.disconnect();
  log('C11/D14 PASS');
}
function checkMotion() {
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  keyboard.current!.setPhase('ready');
  check(getComputedStyle(key('KeyF'), '::after').animationName === 'none', 'breathing');
  draw('KeyF', { yU: 1 });
  const before = getComputedStyle(cap()).transform;
  draw('KeyF', { yU: 2 });
  check(getComputedStyle(cap()).transform !== before, 'falling');
  renderer.current!.onFeedback({
    type: 'judgment',
    kind: 'hit',
    noteId: 'KeyF',
    code: 'KeyF',
    isBlind: false,
    atMs: 0,
    yU: 2, opacityAtHit: 1, travelDurationMs: 1000, reactionMs: 300,
    comboAfter: 1, comboTier: 'none', milestone: null,
  });
  const layer = document.querySelector('#fixture [data-kf-feedback-layer]')!;
  const flower = layer.querySelector('[data-active]:last-of-type') ?? [...layer.querySelectorAll('[data-active]')].at(-1)!;
  const animations = flower.getAnimations({ subtree: true });
  check(animations.length === 1 && animations[0]!.effect!.getTiming().duration === 120, 'one reduced flash');
  for (const el of flower.children) check(getComputedStyle(el).transform === 'none', 'static surface');
  log('H26 reduced motion PASS');
}
function checkHud() {
  const controller = createRef<HudController>();
  function luminance(rgb: number[]) {
    const [r, g, b] = rgb.map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return r! * 0.2126 + g! * 0.7152 + b! * 0.0722;
  }
  // All HUD backgrounds are solid or transparent. Check the actual stack and visible text.
  function contrast(el: HTMLElement) {
    const layers: CSSStyleDeclaration[] = [];
    for (let ancestor: HTMLElement | null = el; ancestor; ancestor = ancestor.parentElement) {
      const css = getComputedStyle(ancestor);
      check(css.opacity === '1', 'HUD text opacity: ' + css.opacity);
      layers.unshift(css);
    }
    let bg = [255, 255, 255];
    for (const css of layers) {
      const rgba = css.backgroundColor.match(/[\d.]+/g)!.map(Number);
      const alpha = rgba[3] ?? 1;
      bg = bg.map((channel, i) => alpha * rgba[i]! + (1 - alpha) * channel);
    }
    const fg = getComputedStyle(el).color.match(/[\d.]+/g)!.map(Number);
    const a = luminance(fg) + 0.05, b = luminance(bg) + 0.05;
    return Math.max(a, b) / Math.min(a, b);
  }
  for (const theme of ['light', 'dark']) {
    document.documentElement.dataset.theme = theme;
    for (let u = 34; u <= 60; u++) {
      flushSync(() => root.render(
        <StageLayout unitPx={u}>
          <KeyboardView resolvedOs="mac" phase="playing" pool={['KeyF']} />
          <Hud title="测试" ref={controller} />
        </StageLayout>,
      ));
      const hudRoot = document.querySelector<HTMLElement>('#fixture .kf-hud')!;
      const number = hudRoot.querySelector<HTMLElement>('.kf-combo-number')!;
      const tier = hudRoot.querySelector<HTMLElement>('.kf-combo-tier')!;
      const fontSize = getComputedStyle(number).fontSize;
      check(getComputedStyle(tier).fontSize === fontSize, 'tier font size at u=' + u);
      const plate = document.querySelector<HTMLElement>('#fixture .kf-plate')!;
      const plateTop = plate.getBoundingClientRect().top - parseFloat(getComputedStyle(plate).outlineWidth);
      const topRow = hudRoot.querySelector('.kf-hud-row')!;
      let previous = '';
      let minContrast = Infinity;
      for (const combo of [4, 5, 9, 10, 19, 20, 35, 0, 10]) {
        controller.current!.render({ ...hud, combo, comboTier: combo >= 20 ? 'perfect' : combo >= 10 ? 'good' : 'none', blindPhase: 'full' });
        const rows = [number, tier].map(el => {
          const rect = el.getBoundingClientRect();
          check(rect.height > 0 && rect.width > 0, 'empty HUD row');
          return rect.toJSON();
        });
        near(rows[0]!.height, rows[1]!.height, 0);
        check(rows[0]!.top > topRow.getBoundingClientRect().bottom && rows[1]!.bottom < plateTop, 'HUD overlap at u=' + u);
        const bounds = JSON.stringify(rows);
        check(!previous || bounds === previous, 'HUD moved at combo ' + combo);
        previous = bounds;
        for (const el of hudRoot.querySelectorAll<HTMLElement>('*')) {
          if (!Array.from(el.childNodes).some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) continue;
          minContrast = Math.min(minContrast, contrast(el));
        }
      }
      check(minContrast >= 4.5, 'HUD contrast ' + minContrast);
      if (u === 36 || u === 56)
        log('HUD ' + theme + ' u=' + u + ' font=' + fontSize + ' displacement=0px min contrast=' + minContrast.toFixed(4));
    }
  }
}
async function viewports() {
  for (let i = 0; i < 120 && !viewport.contentDocument?.querySelector('[data-kf-stage]'); i++) await tick();
  const doc = viewport.contentDocument!;
  for (const [w, h] of [
    [1280, 720],
    [1366, 768],
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
    [1024, 700],
    [900, 700],
    [768, 700],
    [768, 522],
  ] as const) {
    viewport.width = String(w);
    viewport.height = String(h);
    await tick();
    for (const theme of ['light', 'dark']) {
      if (doc.documentElement.dataset.theme !== theme)
        doc.querySelector<HTMLButtonElement>('[aria-label="' + copy.theme + '"]')!.click();
      await tick();
      check(doc.documentElement.dataset.theme === theme, 'theme');
      for (const b of doc.querySelectorAll<HTMLButtonElement>(
        '[role="radiogroup"][aria-label="' + copy.mode + '"] button',
      )) {
        b.click();
        await tick();
        const html = doc.documentElement;
        check(html.scrollHeight <= h && html.scrollWidth <= w, 'scroll ' + w + '×' + h);
        const groups = [...doc.querySelectorAll('.kf-topbar > div')].map((el) => el.getBoundingClientRect());
        check(
          groups[0]!.left >= 0 &&
            groups[2]!.right <= w &&
            groups.slice(1).every((rect, i) => rect.left >= groups[i]!.right),
          'topbar ' + w,
        );
        const stage = doc.querySelector('[data-kf-stage]')!.getBoundingClientRect();
        near(stage.left + stage.width / 2, w / 2);
        check(stage.bottom <= h, 'stage bottom');
      }
    }
    log(w + '×' + h + ' PASS');
  }
}
async function checkPreviewAnimation() {
  const doc = viewport.contentDocument!;
  const settings = doc.querySelector('details')!;
  settings.open = true;
  const phase = settings.querySelector('select')!;
  phase.value = 'playing';
  phase.dispatchEvent(new Event('change', { bubbles: true }));
  async function until(test: () => boolean, label: string) {
    const timeout = performance.now() + 2200;
    while (!test()) {
      check(performance.now() < timeout, label);
      await tick();
    }
  }
  await until(() => doc.querySelectorAll('[data-note-id]').length === 15, 'preview crowd');
  const first = doc.querySelector<HTMLElement>('[data-note-id]')!;
  const before = first.style.transform;
  await tick();
  check(first.style.transform !== before, 'preview animation');
  settings.querySelector('button')!.click();
  await until(() => !!doc.querySelector('[data-note-id="normal"]'), 'normal');
  const slot = doc.querySelector<HTMLElement>('[data-note-id="normal"]')!;
  await until(() => !!doc.querySelector('[data-kf-feedback-layer] [data-active]'), 'hit');
  check(slot.style.visibility === 'hidden' && !doc.querySelector('[data-target="true"]'), 'recycle');
  for (const opacity of [1, 0.5, 0]) {
    await until(
      () => slot.dataset.noteId === 'blind' && Number(slot.style.opacity) === opacity,
      'blind ' + opacity,
    );
    check(!doc.querySelector('[data-target="true"]'), 'blind target');
  }
  await until(() => !slot.dataset.noteId, 'miss');
  check(slot.style.visibility === 'hidden', 'miss flash');
  check(!doc.querySelector('[data-kf-feedback-layer] [data-kind]'), 'blind ghost');
  log('Preview 15 / C11 PASS');
}
async function run() {
  report.textContent = 'DPR ' + devicePixelRatio;
  checkGeometry();
  checkReuse();
  checkMotion();
  checkHud();
  root.unmount();
  await viewports();
  await checkPreviewAnimation();
  log('PASS');
}
void run().catch((error) => log('FAIL ' + String(error)));
