import { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { getKeyDef, getRowTopYU, type HudSnapshot, type RenderNote } from '../../contracts';
import { copy, StageLayout, Runway, RunwayRenderer, KeyboardView, type KeyboardController } from '../index';

const report = document.getElementById('report')!;
const viewport = document.querySelector('iframe')!;
const root = createRoot(document.getElementById('fixture')!);
const renderer = createRef<RunwayRenderer>();
const keyboard = createRef<KeyboardController>();
const hud: HudSnapshot = {
  score: 0,
  combo: 0,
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
    const centers = [key(code), cap(), cap().previousElementSibling!].map((el) => {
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
  const guide = slot.previousElementSibling!;
  check(key('KeyF').dataset.target === 'true', 'primary');
  const hit = {
    type: 'judgment',
    kind: 'perfect',
    noteId: 'KeyF',
    code: 'KeyF',
    isBlind: false,
    atMs: 0,
    deltaMs: null,
  } as const;
  renderer.current!.onFeedback(hit);
  keyboard.current!.onFeedback(hit);
  for (const opacity of [1, 0.5, 0]) {
    draw('KeyF', { id: 'blind', isBlind: true, opacity });
    check(cap() === slot && !key('KeyF').dataset.target, 'slot reuse');
    near(Number(getComputedStyle(slot).opacity), opacity, 0.00001);
    near(Number(getComputedStyle(guide).opacity), opacity / 10, 0.00001);
    for (const el of [slot, guide])
      check(getComputedStyle(el).visibility === (opacity ? 'visible' : 'hidden'), 'visibility');
  }
  const layer = document.querySelector('#fixture [data-kf-feedback-layer]')!;
  const ghosts = layer.querySelectorAll('[data-kind]').length;
  draw('KeyF', { id: 'blind', isBlind: true, opacity: 0, status: 'missed' });
  renderer.current!.onFeedback({ ...hit, kind: 'miss', noteId: 'blind', isBlind: true });
  check(
    layer.querySelectorAll('[data-kind]').length === ghosts && getComputedStyle(slot).visibility === 'hidden',
    'miss',
  );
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
    kind: 'perfect',
    noteId: 'KeyF',
    code: 'KeyF',
    isBlind: false,
    atMs: 0,
    deltaMs: null,
  });
  const layer = document.querySelector('#fixture [data-kf-feedback-layer]')!;
  for (const el of [
    layer.querySelector('[data-kind="perfect"]:last-of-type') ??
      layer.querySelector('[data-kind="perfect"]')!,
    layer.lastElementChild!,
  ]) {
    const animation = el.getAnimations()[0]!;
    animation.pause();
    animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
    const transform = getComputedStyle(el).transform;
    check(transform === 'none' || new DOMMatrix(transform).isIdentity, 'motion ' + transform);
  }
  log('H26 reduced motion PASS');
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
    [900, 700],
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
  const guide = slot.previousElementSibling as HTMLElement;
  await until(() => !!doc.querySelector('[data-judgment="perfect"]'), 'hit');
  check(slot.style.visibility === 'hidden' && !doc.querySelector('[data-target="true"]'), 'recycle');
  for (const opacity of [1, 0.5, 0]) {
    await until(
      () => slot.dataset.noteId === 'blind' && Number(slot.style.opacity) === opacity,
      'blind ' + opacity,
    );
    near(Number(guide.style.opacity), opacity / 10);
    check(!doc.querySelector('[data-target="true"]'), 'blind target');
  }
  await until(() => !!doc.querySelector('[data-judgment="miss"]'), 'miss');
  check(slot.style.visibility === 'hidden' && guide.style.visibility === 'hidden', 'miss flash');
  check(!doc.querySelector('[data-kf-feedback-layer] [data-kind]'), 'blind ghost');
  log('Preview 15 / C11 PASS');
}
async function run() {
  report.textContent = 'DPR ' + devicePixelRatio;
  checkGeometry();
  checkReuse();
  checkMotion();
  root.unmount();
  await viewports();
  await checkPreviewAnimation();
  log('PASS');
}
void run().catch((error) => log('FAIL ' + String(error)));
