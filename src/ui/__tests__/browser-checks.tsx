import { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import {
  FINGER_HOME_ANCHORS,
  getKeyboardLayout,
  getKeyDef,
  getRowTopYU,
  type HandGuideController,
  type HudSnapshot,
  type LiveInputState,
  type RenderNote,
  type ResolvedOsMode,
} from '../../contracts';
import {
  Hud,
  type HudController,
  copy,
  StageLayout,
  Runway,
  RunwayRenderer,
  KeyboardView,
  type KeyboardController,
  HandGuideOverlay,
  PostureGuideModal,
} from '../index';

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
const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const emptyInput: LiveInputState = { pressedCodes: new Set(), heldHoming: new Set() };

function parseRgb(cssColor: string): [number, number, number] {
  const nums = cssColor.match(/[\d.]+/g)?.map(Number) ?? [];
  check(nums.length >= 3, 'invalid rgb: ' + cssColor);
  return [nums[0]!, nums[1]!, nums[2]!];
}

function parseHex(hex: string): [number, number, number] {
  const clean = hex.trim();
  check(clean.startsWith('#') && clean.length === 7, 'invalid hex: ' + hex);
  return [
    parseInt(clean.slice(1, 3), 16),
    parseInt(clean.slice(3, 5), 16),
    parseInt(clean.slice(5, 7), 16),
  ];
}

function intersectArea(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
) {
  const w = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const h = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return w * h;
}

function expandRect(rect: DOMRect, pad: number) {
  return {
    left: rect.left - pad,
    top: rect.top - pad,
    right: rect.right + pad,
    bottom: rect.bottom + pad,
  };
}

async function countHaloPixelsOnKeyF(stageEl: HTMLElement, expectedHaloRgb: [number, number, number]) {
  const keyF = stageEl.querySelector<HTMLElement>('[data-code="KeyF"]')!;
  const finger = stageEl.querySelector<SVGGElement>('.kf-hand-finger[data-slot-id="L_INDEX"]')!;
  const halo = finger.querySelector<SVGPathElement>('.kf-hand-finger-halo')!;
  const body = finger.querySelector<SVGPathElement>('.kf-hand-finger-body')!;
  const tip = finger.querySelector<SVGPathElement>('.kf-hand-finger-tip')!;

  const stageRect = stageEl.getBoundingClientRect();
  const keyRect = keyF.getBoundingClientRect();
  const keyCss = getComputedStyle(keyF);
  const rootCss = getComputedStyle(document.documentElement);
  const haloCss = getComputedStyle(halo);
  const bodyCss = getComputedStyle(body);
  const tipCss = getComputedStyle(tip);

  const scaleX = stageRect.width / 1550;
  const scaleY = stageRect.height / 1180;
  const ringPx = Math.max(2, parseFloat(getComputedStyle(stageEl).getPropertyValue('--u')) * 0.05);

  // Local crop around KeyF bottom edge where L_INDEX crosses the target ring
  const cropX = Math.floor(keyRect.left - stageRect.left);
  const cropY = Math.floor(keyRect.bottom - stageRect.top - 10);
  const cropW = Math.ceil(keyRect.width);
  const cropH = 22;

  const haloStrokeW = parseFloat(haloCss.strokeWidth);
  const haloAlpha = parseFloat(haloCss.opacity) * parseFloat(haloCss.strokeOpacity);
  const bodyStrokeW = parseFloat(bodyCss.strokeWidth);
  const bodyAlpha = parseFloat(bodyCss.strokeOpacity);
  const ringColor = rootCss.getPropertyValue('--kf-target-ring').trim();
  const plateColor = rootCss.getPropertyValue('--kf-plate').trim();

  const dpr = 2;
  const svgMarkup = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${cropW * dpr}" height="${cropH * dpr}" viewBox="${cropX} ${cropY} ${cropW} ${cropH}">
      <rect x="${cropX}" y="${cropY}" width="${cropW}" height="${cropH}" fill="${plateColor}" />
      <rect x="${keyRect.left - stageRect.left}" y="${keyRect.top - stageRect.top}" width="${keyRect.width}" height="${keyRect.height}" rx="${parseFloat(keyCss.borderRadius)}" fill="${keyCss.backgroundColor}" stroke="${ringColor}" stroke-width="${ringPx * 2}" />
      <g transform="scale(${scaleX} ${scaleY})">
        <path d="${halo.getAttribute('d')!}" fill="none" stroke="${haloCss.stroke}" stroke-width="${haloStrokeW * dpr}" stroke-opacity="${haloAlpha}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
        <path d="${body.getAttribute('d')!}" fill="${bodyCss.fill}" fill-opacity="${bodyCss.fillOpacity}" stroke="${bodyCss.stroke}" stroke-width="${bodyStrokeW * dpr}" stroke-opacity="${bodyAlpha}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
        <path d="${tip.getAttribute('d')!}" fill="none" stroke="${tipCss.stroke}" stroke-width="${parseFloat(tipCss.strokeWidth) * dpr}" stroke-opacity="${tipCss.strokeOpacity}" stroke-linecap="round" vector-effect="non-scaling-stroke" />
      </g>
    </svg>
  `;
  const img = new Image();
  const loaded = new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('SVG rasterize failed'));
  });
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgMarkup);
  await loaded;

  const canvas = document.createElement('canvas');
  canvas.width = cropW * dpr;
  canvas.height = cropH * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let matches = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (
      Math.abs(data[i]! - expectedHaloRgb[0]) <= 6 &&
      Math.abs(data[i + 1]! - expectedHaloRgb[1]) <= 6 &&
      Math.abs(data[i + 2]! - expectedHaloRgb[2]) <= 6
    ) {
      matches++;
    }
  }
  return matches;
}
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

  // V1.2 reduced motion: hand layer & hint transitions 0ms, posture modal zero displacement
  const handRef = createRef<HandGuideController>();
  flushSync(() =>
    root.render(
      <StageLayout unitPx={40}>
        <HandGuideOverlay ref={handRef} enabled />
        <PostureGuideModal open phase="ready" heldHoming={new Set()} onClose={() => {}} />
      </StageLayout>,
    ),
  );
  const handLayer = document.querySelector<HTMLElement>('#fixture .kf-hand-layer')!;
  const hintItem = document.querySelector<HTMLElement>('#fixture .kf-hand-hint-item')!;
  const postureCard = document.querySelector<HTMLElement>('#fixture .kf-posture')!;
  check(parseFloat(getComputedStyle(handLayer).transitionDuration) === 0, 'reduced hand fade duration');
  check(parseFloat(getComputedStyle(hintItem).transitionDuration) === 0, 'reduced hand switch duration');
  check(getComputedStyle(postureCard).animationName === 'kf-enter', 'reduced posture zero displacement');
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
async function checkHandGuide() {
  const handRef = createRef<HandGuideController>();
  const kbRef = createRef<KeyboardController>();
  const rwRef = createRef<RunwayRenderer>();
  const hudRef = createRef<HudController>();

  const renderHandScene = (
    u: number,
    os: ResolvedOsMode,
    enabled: boolean,
    input: LiveInputState = emptyInput,
    withHud = false,
  ) => {
    flushSync(() =>
      root.render(
        <StageLayout unitPx={u}>
          <KeyboardView ref={kbRef} resolvedOs={os} phase="playing" pool={['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Space', 'Enter']} input={input} />
          <HandGuideOverlay ref={handRef} enabled={enabled} />
          <Runway ref={rwRef} resolvedOs={os} />
          {withHud && <Hud ref={hudRef} title="测试" />}
        </StageLayout>,
      ),
    );
  };

  // 1. Full-size anti-shrink, 10-finger homing, active halo (computed + KeyF pixel + sensitivity), and 3-state zero-intersection
  const homePressed: LiveInputState = {
    pressedCodes: new Set(['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Space']),
    heldHoming: new Set(['KeyF', 'KeyJ']),
  };
  for (const theme of ['light', 'dark'] as const) {
    document.documentElement.dataset.theme = theme;
    const expectedHaloRgb = parseHex(
      getComputedStyle(document.documentElement).getPropertyValue('--kf-hand-active-halo'),
    );
    for (const os of ['mac', 'win'] as const) {
      const row234Codes = getKeyboardLayout(os)
        .filter((k) => k.row >= 2)
        .map((k) => k.code);

      for (const u of [34, 50, 60] as const) {
        renderHandScene(u, os, true);
        await tick();
        const stageEl = document.querySelector<HTMLElement>('#fixture [data-kf-stage]')!;
        const stageRect = stageEl.getBoundingClientRect();
        const svgEl = stageEl.querySelector<SVGSVGElement>('.kf-hand-svg')!;
        const svgRect = svgEl.getBoundingClientRect();

        // Full-size anti-shrink assertion (<= 0.5px on all 4 edges)
        near(svgRect.left, stageRect.left, 0.5);
        near(svgRect.top, stageRect.top, 0.5);
        near(svgRect.right, stageRect.right, 0.5);
        near(svgRect.bottom, stageRect.bottom, 0.5);

        // 10-finger homing assertion
        for (const anchor of FINGER_HOME_ANCHORS) {
          const bodyEl = stageEl.querySelector<SVGPathElement>(
            `.kf-hand-finger[data-slot-id="${anchor.slotId}"] .kf-hand-finger-body`,
          )!;
          const homeEl = stageEl.querySelector<HTMLElement>(`[data-code="${anchor.homeCode}"]`)!;
          const bodyRect = bodyEl.getBoundingClientRect();
          const keyRect = homeEl.getBoundingClientRect();
          if (anchor.fingerId === 'THUMB') {
            check(
              bodyRect.left >= keyRect.left &&
                bodyRect.right <= keyRect.right &&
                bodyRect.top >= keyRect.top &&
                bodyRect.bottom <= keyRect.bottom,
              `thumb homing ${anchor.slotId} u=${u} ${os} ${theme}`,
            );
          } else {
            const midX = bodyRect.left + bodyRect.width / 2;
            check(
              midX >= keyRect.left &&
                midX <= keyRect.right &&
                bodyRect.top >= keyRect.top &&
                bodyRect.top <= keyRect.bottom,
              `finger homing ${anchor.slotId} u=${u} ${os} ${theme}`,
            );
          }
        }

        // Helper for 3-state zero-intersection check against Row 2/3/4 legends, small sublabels, and bumps
        const assertZeroIntersection = (stateLabel: string) => {
          const obstacles = row234Codes.flatMap((code) => {
            const el = stageEl.querySelector<HTMLElement>(`[data-code="${code}"]`)!;
            return [...el.querySelectorAll<HTMLElement>('.kf-legend, small, .kf-bump')].map((node) => ({
              code,
              cls: node.className || node.tagName,
              rect: node.getBoundingClientRect(),
            }));
          });
          const fingerParts = [
            ...stageEl.querySelectorAll<SVGPathElement>('.kf-hand-finger-body, .kf-hand-finger-tip'),
          ].map((el) => ({
            label: el.closest('[data-slot-id]')?.getAttribute('data-slot-id') + '.' + el.getAttribute('class'),
            rect: expandRect(el.getBoundingClientRect(), 2),
          }));
          const palmParts = [...stageEl.querySelectorAll<SVGPathElement>('.kf-hand-palm')].map((el, i) => ({
            label: 'palm-' + i,
            rect: expandRect(el.getBoundingClientRect(), parseFloat(getComputedStyle(el).strokeWidth) / 2),
          }));
          for (const part of [...fingerParts, ...palmParts]) {
            for (const obs of obstacles) {
              const area = intersectArea(part.rect, obs.rect);
              check(
                area === 0,
                `overlap ${stateLabel} ${theme} ${os} u=${u}: ${part.label} vs ${obs.code}.${obs.cls} area=${area.toFixed(2)}`,
              );
            }
          }
        };

        // State 1: Rest
        handRef.current!.setPhase('ready');
        await tick();
        assertZeroIntersection('rest');

        // State 2: Pressed (including F+J held simultaneously + all home keys)
        renderHandScene(u, os, true, homePressed);
        await sleep(100);
        await tick();
        assertZeroIntersection('pressed');

        // State 3: Active (home keys KeyF, KeyJ, KeyA, Space)
        renderHandScene(u, os, true, emptyInput);
        handRef.current!.setPhase('playing');
        for (const targetCode of ['KeyF', 'KeyJ', 'KeyA', 'Space'] as const) {
          const activeFrame = {
            nowMs: 1000,
            hud,
            notes: [
              {
                id: 't-' + targetCode,
                code: targetCode,
                yU: 3,
                opacity: 1,
                isBlind: false,
                status: 'pending' as const,
              },
            ],
            primaryTargetNoteId: 't-' + targetCode,
          };
          kbRef.current!.render(activeFrame);
          handRef.current!.render(activeFrame);
          await sleep(150);
          await tick();
          const activeGroups = [...stageEl.querySelectorAll<SVGGElement>('.kf-hand-finger[data-active="true"]')];
          check(activeGroups.length === (targetCode === 'Space' ? 2 : 1), 'active finger count ' + targetCode);
          for (const group of activeGroups) {
            const halo = group.querySelector<SVGPathElement>('.kf-hand-finger-halo')!;
            const body = group.querySelector<SVGPathElement>('.kf-hand-finger-body')!;
            check(halo.nextElementSibling === body, 'halo beneath body');
            const haloCss = getComputedStyle(halo);
            const actualRgb = parseRgb(haloCss.stroke);
            check(
              actualRgb[0] === expectedHaloRgb[0] &&
                actualRgb[1] === expectedHaloRgb[1] &&
                actualRgb[2] === expectedHaloRgb[2],
              `halo stroke ${theme} ${targetCode}: ${haloCss.stroke}`,
            );
            check(haloCss.strokeWidth === '4px', 'halo strokeWidth ' + haloCss.strokeWidth);
            check(haloCss.opacity === '1' && haloCss.strokeOpacity === '1', 'halo opacity ' + haloCss.opacity + '/' + haloCss.strokeOpacity);
          }
          if (targetCode === 'KeyF' && os === 'mac' && u === 50) {
            const normalPixels = await countHaloPixelsOnKeyF(stageEl, expectedHaloRgb);
            check(normalPixels > 0, `KeyF halo pixel check failed in ${theme}: ${normalPixels}`);
            const keyFHalo = stageEl.querySelector<SVGPathElement>(
              '.kf-hand-finger[data-slot-id="L_INDEX"] .kf-hand-finger-halo',
            )!;
            keyFHalo.style.transition = 'none';
            keyFHalo.style.strokeOpacity = '0';
            await tick();
            const zeroedPixels = await countHaloPixelsOnKeyF(stageEl, expectedHaloRgb);
            keyFHalo.style.transition = '';
            keyFHalo.style.strokeOpacity = '';
            check(zeroedPixels === 0, `KeyF halo pixel sensitivity check failed in ${theme}: ${zeroedPixels}`);
          }
          if (targetCode === 'KeyF' || targetCode === 'KeyA' || targetCode === 'Space') {
            assertZeroIntersection('active-' + targetCode);
          }
        }
      }
    }
  }
  document.documentElement.dataset.theme = 'light';

  // 2. Hint pill clearance across u = 34..60
  for (const u of [34, 41, 50, 56, 60] as const) {
    renderHandScene(u, 'mac', true, emptyInput, true);
    hudRef.current!.render({ ...hud, combo: 20, comboTier: 'perfect' });
    handRef.current!.setPhase('playing');
    handRef.current!.render({
      nowMs: 1000,
      hud,
      notes: [{ id: 'h1', code: 'KeyD', yU: 2, opacity: 1, isBlind: false, status: 'pending' }],
      primaryTargetNoteId: 'h1',
    });
    await sleep(150);
    await tick();
    const stageEl = document.querySelector<HTMLElement>('#fixture [data-kf-stage]')!;
    const comboBottom = stageEl.querySelector<HTMLElement>('.kf-combo')!.getBoundingClientRect().bottom;
    const plate = stageEl.querySelector<HTMLElement>('.kf-plate')!;
    const plateTop = plate.getBoundingClientRect().top - parseFloat(getComputedStyle(plate).outlineWidth);
    const hintRect = stageEl.querySelector<HTMLElement>('.kf-hand-hint-item[data-active="true"]')!.getBoundingClientRect();
    check(
      hintRect.top > comboBottom && hintRect.bottom < plateTop,
      `hint clearance u=${u}: top=${hintRect.top.toFixed(1)} combo=${comboBottom.toFixed(1)} bottom=${hintRect.bottom.toFixed(1)} plate=${plateTop.toFixed(1)}`,
    );
  }

  // 3. Zero runway/keyboard layout displacement when toggling enabled and cycling all 9 FingerIds
  renderHandScene(50, 'mac', true);
  handRef.current!.setPhase('playing');
  await tick();
  const stageEl = document.querySelector<HTMLElement>('#fixture [data-kf-stage]')!;
  const snapshotLayout = () =>
    JSON.stringify(
      ['.kf-plate', '[data-kf-note-pool]', '[data-code="KeyA"]', '[data-code="KeyF"]', '[data-code="KeyJ"]', '[data-code="Space"]', '[data-code="Enter"]'].map(
        (sel) => stageEl.querySelector<HTMLElement>(sel)!.getBoundingClientRect().toJSON(),
      ),
    );
  const baselineLayout = snapshotLayout();
  renderHandScene(50, 'mac', false);
  check(snapshotLayout() === baselineLayout, 'layout shifted on hand disable');
  renderHandScene(50, 'mac', true);
  handRef.current!.setPhase('playing');
  for (const code of ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK', 'KeyL', 'Enter']) {
    handRef.current!.render({
      nowMs: 1000,
      hud,
      notes: [{ id: code, code, yU: 2, opacity: 1, isBlind: false, status: 'pending' }],
      primaryTargetNoteId: code,
    });
    check(snapshotLayout() === baselineLayout, 'layout shifted on target ' + code);
  }

  // 4. Blind first-frame instant hide + mid-fade truncation + exit-blind restore
  const layer = stageEl.querySelector<HTMLElement>('.kf-hand-layer')!;
  const active44Frame = {
    nowMs: 44000,
    hud,
    notes: [{ id: '44', code: 'KeyF', yU: 2, opacity: 1, isBlind: false, status: 'pending' as const }],
    primaryTargetNoteId: '44',
  };
  const blind45Frame = {
    nowMs: 45000,
    hud: { ...hud, blindPhase: 'tail' as const },
    notes: [
      { id: '44', code: 'KeyF', yU: 3, opacity: 1, isBlind: false, status: 'pending' as const },
      { id: '45', code: 'KeyJ', yU: 0, opacity: 1, isBlind: true, status: 'pending' as const },
    ],
    primaryTargetNoteId: '44',
  };
  handRef.current!.setFullBlind(false);
  handRef.current!.setPhase('playing');
  handRef.current!.render(active44Frame);
  await sleep(220);
  await tick();
  check(getComputedStyle(layer).visibility === 'visible' && getComputedStyle(layer).opacity === '1', 'pre-blind visible');

  // Enter blind #45 -> assert on VERY FIRST frame (no animation wait!)
  handRef.current!.render(blind45Frame);
  await nextFrame();
  const blindCss = getComputedStyle(layer);
  check(blindCss.visibility === 'hidden', 'blind first-frame visibility: ' + blindCss.visibility);
  check(blindCss.opacity === '0', 'blind first-frame opacity: ' + blindCss.opacity);
  check(blindCss.transitionProperty === 'none', 'blind transitionProperty: ' + blindCss.transitionProperty);
  check(layer.querySelectorAll('[data-active="true"]').length === 0, 'blind active cleared');

  // Mid-fade truncation: re-establish visible -> disable (starts 180ms fade) -> immediately enter #45 blind
  handRef.current!.setPhase('ready');
  handRef.current!.setPhase('playing');
  handRef.current!.render(active44Frame);
  await sleep(220);
  await tick();
  check(getComputedStyle(layer).opacity === '1', 'pre-fade opacity 1');
  renderHandScene(50, 'mac', false);
  await sleep(40);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const midOpacity = Number(getComputedStyle(layer).opacity);
    check(midOpacity > 0 && midOpacity < 1, 'mid-fade opacity expected in (0,1), got ' + midOpacity);
  }
  handRef.current!.render(blind45Frame);
  await nextFrame();
  const truncCss = getComputedStyle(layer);
  check(truncCss.opacity === '0' && truncCss.visibility === 'hidden' && truncCss.transitionProperty === 'none', 'mid-fade blind truncation');

  // Exit blind restore (Mode 1 finished)
  renderHandScene(50, 'mac', true);
  handRef.current!.setPhase('finished');
  await nextFrame();
  const restoreCss = getComputedStyle(layer);
  check(layer.getAttribute('data-blind-suppressed') === 'false', 'exit blind attribute');
  check(restoreCss.transitionProperty !== 'none', 'exit blind transition restored');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    check(parseFloat(restoreCss.transitionDuration) === 0, 'reduced exit blind 0s');
  } else {
    near(parseFloat(restoreCss.transitionDuration), 0.18, 0.01);
  }
  await sleep(220);
  await tick();
  check(getComputedStyle(layer).opacity === '1' && getComputedStyle(layer).visibility === 'visible', 'exit blind settled visible');
  log('V1.2 HandGuide geometry / halo / pixel / blind first-frame PASS');
}

async function viewports() {
  for (let i = 0; i < 120 && !viewport.contentDocument?.querySelector('[data-kf-stage]'); i++) await tick();
  const doc = viewport.contentDocument!;
  await doc.fonts.ready;

  async function setOs(targetOs: 'mac' | 'win') {
    const label = targetOs === 'mac' ? copy.mac : copy.win;
    const osGroup = doc.querySelector<HTMLElement>(`[role="radiogroup"][aria-label="${copy.os}"]`);
    if (osGroup) {
      const radio = [...osGroup.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === label,
      )!;
      if (radio.getAttribute('aria-checked') !== 'true') radio.click();
    } else {
      const compactBtn = doc.querySelector<HTMLButtonElement>(`header button[title="${copy.os}"]`)!;
      if (compactBtn.textContent?.trim() !== label) compactBtn.click();
    }
    await tick();
  }

  for (const [w, h] of [
    [768, 522],
    [768, 700],
    [900, 700],
    [1024, 700],
    [1280, 720],
    [1366, 768],
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
  ] as const) {
    viewport.width = String(w);
    viewport.height = String(h);
    await tick();
    for (const theme of ['light', 'dark'] as const) {
      if (doc.documentElement.dataset.theme !== theme)
        doc.querySelector<HTMLButtonElement>('[aria-label="' + copy.theme + '"]')!.click();
      await tick();
      check(doc.documentElement.dataset.theme === theme, 'theme');
      for (const os of ['mac', 'win'] as const) {
        await setOs(os);
        for (const b of doc.querySelectorAll<HTMLButtonElement>(
          '[role="radiogroup"][aria-label="' + copy.mode + '"] button',
        )) {
          b.click();
          await tick();
          const html = doc.documentElement;
          check(html.scrollHeight <= h && html.scrollWidth <= w, `scroll ${w}×${h} ${theme} ${os}`);
          const topbarRect = doc.querySelector<HTMLElement>('.kf-topbar')!.getBoundingClientRect();
          const groups = [...doc.querySelectorAll('.kf-topbar > div')].map((el) => el.getBoundingClientRect());
          check(
            groups[0]!.left >= topbarRect.left - 0.5 &&
              groups[2]!.right <= topbarRect.right + 0.5 &&
              groups[0]!.left >= 0 &&
              groups[2]!.right <= w &&
              groups.slice(1).every((rect, i) => rect.left >= groups[i]!.right - 0.5),
            `topbar ${w}×${h} ${theme} ${os}`,
          );
          for (const btn of doc.querySelectorAll<HTMLButtonElement>('.kf-topbar button')) {
            check(
              btn.scrollWidth <= btn.clientWidth + 1,
              `topbar button clip ${w}×${h} ${theme} ${os}: ${btn.textContent || btn.getAttribute('aria-label')}`,
            );
          }
          const stage = doc.querySelector('[data-kf-stage]')!.getBoundingClientRect();
          near(stage.left + stage.width / 2, w / 2);
          check(stage.bottom <= h, 'stage bottom');
        }
      }

      // 768×522 PostureGuideModal full visibility, clientHeight SVG equality, and zero scroll
      if (w === 768 && h === 522) {
        const helpBtn = doc.querySelector<HTMLButtonElement>(`[aria-label="${copy.postureGuide}"]`)!;
        helpBtn.click();
        await tick();
        const stageEl = doc.querySelector<HTMLElement>('[data-kf-stage]')!;
        const stageRect = stageEl.getBoundingClientRect();
        const card = stageEl.querySelector<HTMLElement>('.kf-posture')!;
        const cardRect = card.getBoundingClientRect();
        check(stageEl.querySelectorAll('.kf-overlay').length === 1, 'posture single overlay');
        check(card.scrollHeight <= card.clientHeight, `posture scroll ${theme}: ${card.scrollHeight} > ${card.clientHeight}`);
        check(
          cardRect.left >= stageRect.left - 0.5 &&
            cardRect.right <= stageRect.right + 0.5 &&
            cardRect.top >= stageRect.top - 0.5 &&
            cardRect.bottom <= stageRect.bottom + 0.5,
          `posture bounds ${theme}`,
        );
        const diagramBox = card.querySelector<HTMLElement>('.kf-posture-diagram')!;
        const diagramSvg = diagramBox.querySelector<SVGSVGElement>('svg')!;
        const svgRect = diagramSvg.getBoundingClientRect();
        near(svgRect.width, diagramBox.clientWidth, 0.5);
        near(svgRect.height, diagramBox.clientHeight, 0.5);
        check(svgRect.height >= 100, `posture diagram collapsed: ${svgRect.height}`);
        for (const el of [
          card.querySelector<HTMLElement>(`[aria-label="${copy.close}"]`)!,
          diagramBox,
          ...card.querySelectorAll<HTMLElement>('.kf-posture-rule'),
          card.querySelector<HTMLElement>('.kf-posture-parent')!,
          card.querySelector<HTMLElement>('.kf-primary')!,
          card.querySelector<HTMLElement>('.kf-posture-hint')!,
        ]) {
          const r = el.getBoundingClientRect();
          check(r.width > 0 && r.height > 0 && r.bottom <= cardRect.bottom + 0.5, `posture item clipped ${theme}`);
        }
        card.querySelector<HTMLButtonElement>(`[aria-label="${copy.close}"]`)!.click();
        await tick();
        check(!doc.querySelector('.kf-posture'), 'posture closed');
      }
    }
    log(w + '×' + h + ' PASS');
  }

  // Three-overlay mutual exclusion in paused and finished states
  const settings = doc.querySelector('details')!;
  settings.open = true;
  const phaseSelect = settings.querySelector('select')!;
  const helpBtn = doc.querySelector<HTMLButtonElement>(`[aria-label="${copy.postureGuide}"]`)!;
  for (const testPhase of ['paused', 'finished'] as const) {
    phaseSelect.value = testPhase;
    phaseSelect.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    const stageEl = doc.querySelector<HTMLElement>('[data-kf-stage]')!;
    check(stageEl.querySelectorAll('.kf-overlay').length === 1, `before guide ${testPhase}`);
    helpBtn.click();
    await tick();
    check(stageEl.querySelectorAll('.kf-overlay').length === 1 && !!stageEl.querySelector('[role="dialog"]'), `during guide ${testPhase}`);
    stageEl.querySelector<HTMLButtonElement>(`[aria-label="${copy.close}"]`)!.click();
    await tick();
    check(stageEl.querySelectorAll('.kf-overlay').length === 1 && !stageEl.querySelector('[role="dialog"]'), `after guide ${testPhase}`);
  }
  phaseSelect.value = 'ready';
  phaseSelect.dispatchEvent(new Event('change', { bubbles: true }));
  settings.open = false;
  await tick();
  log('V1.2 PostureGuideModal 768×522 & 3-overlay mutex PASS');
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
  await checkHandGuide();
  root.unmount();
  await viewports();
  await checkPreviewAnimation();
  log('PASS');
}
void run().catch((error) => log('FAIL ' + String(error)));
