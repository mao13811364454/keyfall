import { afterEach, it, expect, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { createRef } from 'react';
import {
  getKeyboardLayout,
  getKeyDef,
  getKeyCenterXU,
  getKeyVisualLeftU,
  getKeyVisualWidthU,
  getRowTopYU,
  KEY_HEIGHT_U,
  SPAWN_Y_U,
  SPEED_CORE_CODES,
  SPEED_LEVEL_PARAMS,
  type FeedbackEvent,
  type ResolvedOsMode,
} from '../../contracts';
import {
  StageLayout,
  KeyboardView,
  Runway,
  RunwayRenderer,
  Hud,
  type HudController,
  type KeyboardController,
} from '../index';
import { frame, note, hud, waapiStub } from './fixtures';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
});
function setup(u = 50, os: ResolvedOsMode = 'mac') {
  const keys = createRef<KeyboardController>();
  const renderer = createRef<RunwayRenderer>();
  const hudRef = createRef<HudController>();
  const { container } = render(
    <StageLayout unitPx={u}>
      <Runway ref={renderer} resolvedOs={os} />
      <KeyboardView ref={keys} resolvedOs={os} phase="playing" pool={SPEED_CORE_CODES} />
      <Hud ref={hudRef} snapshot={hud} title="" />
    </StageLayout>,
  );
  const pool = container.querySelector<HTMLElement>('[data-kf-stage] [data-kf-note-pool]')!;
  const feedback = container.querySelector<HTMLElement>('[data-kf-feedback-layer]')!;
  expect(pool.parentElement).toBe(feedback.parentElement);
  expect(
    container.querySelector('[aria-hidden="true"] [data-code]')!.closest('[data-kf-stage]'),
  ).toBeTruthy();
  return {
    keys: keys.current!,
    renderer: renderer.current!,
    hudRef: hudRef.current!,
    pool,
    feedback,
    container,
  };
}
const judgment = (
  kind: 'perfect' | 'good' | 'miss',
  isBlind = false,
  noteId = 'n',
): Extract<FeedbackEvent, { type: 'judgment' }> => ({
  type: 'judgment',
  kind,
  noteId,
  code: 'KeyF',
  isBlind,
  atMs: 0,
  deltaMs: null,
});
it.each(['mac', 'win'] as const)('B6 renders each frozen code and legend on %s', (os) => {
  const { container } = setup(50, os);
  const elements = [...container.querySelectorAll<HTMLElement>('[data-code]')];
  expect(elements).toHaveLength(61);
  const actual = elements.map((el) => [el.dataset.code, el.querySelector('.kf-legend')!.textContent]);
  expect(actual).toEqual(getKeyboardLayout(os).map((k) => [k.code, k.label[os]]));
  expect(
    actual.filter(([code]) => code?.startsWith('Key')).every(([code, label]) => code!.slice(-1) === label),
  ).toBe(true);
  expect(actual.slice(-8).map(([code]) => code)).toEqual(
    os === 'mac'
      ? ['ControlLeft', 'AltLeft', 'MetaLeft', 'Space', 'MetaRight', 'AltRight', 'Fn', 'ControlRight']
      : [
          'ControlLeft',
          'MetaLeft',
          'AltLeft',
          'Space',
          'AltRight',
          'MetaRight',
          'ContextMenu',
          'ControlRight',
        ],
  );
  expect(elements.filter((el) => el.querySelector('.kf-bump')).map((el) => el.dataset.code)).toEqual([
    'KeyF',
    'KeyJ',
  ]);
});
it.each([
  [50, 1],
  [50, 2],
  [50.85, 1],
])('B6 continuous key / cap / guide geometry at %f × %i', (u, dpr) => {
  vi.stubGlobal('devicePixelRatio', dpr);
  const { renderer, pool, container } = setup(u);
  for (const code of ['KeyF', 'Enter', 'Space']) {
    const key = getKeyDef(code)!;
    renderer.render(frame([note('n', code)]));
    const cap = pool.querySelector<HTMLElement>('[data-note-id="n"]')!;
    const guide = cap.previousElementSibling as HTMLElement;
    const bottom = container.querySelector<HTMLElement>('[data-code="' + code + '"]')!;
    const x = getKeyVisualLeftU(key.xU) * u,
      w = getKeyVisualWidthU(key.wU) * u,
      center = getKeyCenterXU(key.xU, key.wU) * u;
    expect(parseFloat(bottom.style.left)).toBeCloseTo(x, 8);
    expect(parseFloat(bottom.style.width)).toBeCloseTo(w, 8);
    expect(cap.style.transform).toBe('translate3d(' + x + 'px, ' + u + 'px, 0)');
    expect(
      parseFloat(pool.style.getPropertyValue('--kf-span-' + cap.dataset.span!.replace('.', '-'))),
    ).toBeCloseTo(w, 8);
    const maxHeight = parseFloat(pool.style.getPropertyValue('--kf-guide-max-h'));
    expect(maxHeight).toBeCloseTo((getRowTopYU(4) + KEY_HEIGHT_U / 2) * u, 8);
    const bottomY = (1 + KEY_HEIGHT_U) * u;
    const targetY = (getRowTopYU(key.row) + KEY_HEIGHT_U / 2) * u;
    expect(guide.style.transform).toContain(`translate3d(${center}px, ${bottomY}px, 0) translateX(-50%)`);
    const scale = Number(guide.style.transform.match(/scaleY\(([^)]+)\)/)?.[1]);
    expect(bottomY + scale * maxHeight).toBeCloseTo(targetY, 8);
    renderer.render(frame([note('n', code, { yU: getRowTopYU(key.row) })]));
    expect(guide.style.transform).toBe(`translate3d(${center}px, ${targetY}px, 0) translateX(-50%) scaleY(0)`);
    if (code === 'Space' && u === 50) {
      expect(x).toBeCloseTo(203, 12);
      expect([w, center]).toEqual([306.5, 356.25]);
    }
  }
});
it('C9/C10 keeps 15 notes in the same DOM pool across 1000 moving and recycling frames', () => {
  vi.useFakeTimers();
  const { renderer, pool, feedback } = setup();
  const notes = SPEED_CORE_CODES.slice(0, 15).map((c, i) => note(String(i), c));
  renderer.render(frame(notes));
  expect(pool.querySelectorAll('[data-note-id]')).toHaveLength(15);
  const before = new Set(pool.children);
  const observer = new MutationObserver(() => {});
  observer.observe(pool, { subtree: true, childList: true });
  const forbidden: string[] = [];
  let flips = 0;
  for (const el of before as Set<HTMLElement>) {
    const style = el.style;
    Object.defineProperty(el, 'style', {
      value: new Proxy(style, {
        set(target, prop, value) {
          if (!['opacity', 'visibility', 'transform'].includes(String(prop))) forbidden.push(String(prop));
          if (prop === 'visibility') {
            expect(target.visibility).not.toBe(value);
            flips++;
          }
          return Reflect.set(target, prop, value);
        },
      }),
    });
  }
  const reads = [
    vi.spyOn(Element.prototype, 'getBoundingClientRect'),
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get'),
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get'),
    vi.spyOn(window, 'getComputedStyle'),
    vi.spyOn(window, 'requestAnimationFrame'),
  ];
  for (let i = 0; i < 1000; i++) {
    if (i === 500) {
      renderer.onFeedback(judgment('good', false, notes[0]!.id));
      notes[0] = note('replacement', 'Enter');
      expect(feedback.children).toHaveLength(2);
    }
    renderer.render(frame(notes.map((n) => ({ ...n, yU: i / 100 }))));
  }
  for (const spy of reads) expect(spy).not.toHaveBeenCalled();
  expect(forbidden).toEqual([]);
  expect(flips).toBe(4);
  expect(observer.takeRecords()).toHaveLength(0);
  const after = new Set(pool.children);
  expect(after.size).toBe(before.size);
  for (const el of before) expect(after.has(el)).toBe(true);
  observer.disconnect();
  vi.advanceTimersByTime(159);
  expect(feedback.children).toHaveLength(2);
  vi.advanceTimersByTime(1);
  expect(feedback.children).toHaveLength(1);
  expect(feedback.textContent).toBe('不错');
  vi.advanceTimersByTime(259);
  expect(feedback.children).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(feedback.children).toHaveLength(0);
});
it('C9/C10 keeps text, layout attributes and children fixed as 25 level-9 letters enter and leave', () => {
  const { renderer, pool } = setup();
  const observer = new MutationObserver(() => {});
  observer.observe(pool, {
    subtree: true,
    characterData: true,
    attributes: true,
    childList: true,
    attributeFilter: ['data-span', 'data-row', 'data-finger'],
  });
  const { beatMs, fallSpeedU } = SPEED_LEVEL_PARAMS[9];
  const letters = SPEED_CORE_CODES.slice(0, 25);
  const seen = new Set<string>();
  const endMs = letters.length * beatMs + (getRowTopYU(4) - SPAWN_Y_U) / fallSpeedU * 1000;
  for (let tick = 0; tick / 60 * 1000 <= endMs; tick++) {
    const nowMs = tick / 60 * 1000;
    const notes = letters.flatMap((code, i) => {
      const yU = SPAWN_Y_U + (nowMs - i * beatMs) / 1000 * fallSpeedU;
      if (yU < SPAWN_Y_U || yU > getRowTopYU(getKeyDef(code)!.row)) return [];
      return [note(code, code, { yU })];
    });
    renderer.render(frame(notes, notes[0]?.id ?? null, nowMs));
    for (const n of notes) {
      if (seen.has(n.code)) continue;
      const cap = pool.querySelector<HTMLElement>(`[data-note-id="${n.id}"]`);
      expect(cap?.textContent).toBe(n.code.slice(-1));
      seen.add(n.code);
    }
  }
  expect(seen.size).toBe(25);
  expect(pool.querySelector('[data-note-id]')).toBeNull();
  const records = observer.takeRecords();
  observer.disconnect();
  for (const type of ['characterData', 'attributes', 'childList'])
    expect(records.filter((r) => r.type === type).length, type).toBe(0);
});
it('C9 writes only changed HUD text', () => {
  const { hudRef } = setup();
  const setter = vi.spyOn(Node.prototype, 'textContent', 'set');
  for (let i = 0; i < 100; i++) hudRef.render({ ...hud });
  expect(setter).not.toHaveBeenCalled();
  hudRef.render({ ...hud, score: 1 });
  expect(setter).toHaveBeenCalledTimes(1);
});
it('D12–D14 handles illegal blind targets, passing rows and hidden missed slots without flashing', () => {
  const { pool, container, renderer, keys, feedback } = setup();
  const targets = () =>
    [...container.querySelectorAll<HTMLElement>('[data-target="true"]')].map((el) => el.dataset.code);
  const normal = frame([note()]);
  const top = container.querySelector('[data-code="KeyR"]')!.outerHTML;
  for (const primary of ['n', null, 'unknown', 'n']) {
    const f = { ...normal, primaryTargetNoteId: primary };
    renderer.render(f);
    keys.render(f);
    expect(targets()).toEqual(primary === 'n' ? ['KeyF'] : []);
  }
  const cap = pool.querySelector<HTMLElement>('[data-note-id="n"]')!;
  const guide = cap.previousElementSibling as HTMLElement;
  expect(guide.style.opacity).toBe('0.3');
  renderer.onFeedback(judgment('perfect'));
  keys.onFeedback(judgment('perfect'));
  expect(cap.style.visibility).toBe('hidden');
  expect(targets()).toEqual([]);
  for (const opacity of [1, 0.5, 0]) {
    const f = frame([note('blind', 'KeyF', { opacity, isBlind: true, yU: 5.8 })], 'blind');
    renderer.render(f);
    keys.render(f);
    expect(pool.querySelector('[data-note-id="blind"]')).toBe(cap);
    expect(targets()).toEqual([]);
    expect([cap.style.opacity, guide.style.opacity]).toEqual([String(opacity), String(opacity * 0.1)]);
    for (const el of [cap, guide]) expect(el.style.visibility).toBe(opacity ? 'visible' : 'hidden');
    expect(container.querySelector('[data-code="KeyR"]')!.outerHTML).toBe(top);
  }
  const observed = new MutationObserver(() => {});
  observed.observe(cap, { attributes: true, attributeFilter: ['style'], attributeOldValue: true });
  renderer.render(frame([note('blind', 'KeyF', { status: 'missed', opacity: 0, isBlind: true })]));
  expect(observed.takeRecords()).toHaveLength(0);
  observed.disconnect();
  expect(guide.style.visibility).toBe('hidden');
  const count = feedback.children.length;
  renderer.onFeedback(judgment('miss', true, 'blind'));
  expect(feedback.children.length).toBe(count + 1);
  renderer.onFeedback(judgment('good', true, 'blind'));
  expect(feedback.children.length).toBe(count + 2);
  expect(feedback.lastElementChild?.textContent).toBe('不错');
});
it('E15 flashes the pressed key for 180ms and leaves notes untouched', () => {
  const { renderer, keys, pool, container, feedback } = setup();
  const animate = waapiStub();
  renderer.render(frame([note()]));
  const event = { type: 'wrongKey', code: 'KeyJ', attributedTargetCode: 'KeyF', atMs: 0 } as const;
  keys.onFeedback(event);
  renderer.onFeedback(event);
  expect(animate.mock.contexts[0]).toBe(container.querySelector('[data-code="KeyJ"] .flash'));
  expect(animate).toHaveBeenCalledWith([{ opacity: 1 }, { opacity: 0 }], { duration: 180 });
  expect(pool.querySelector('[data-note-id="n"]')).toBeTruthy();
  expect(feedback.children.length).toBe(0);
  for (const [kind, text] of [
    ['perfect', '完美'],
    ['good', '不错'],
    ['miss', '错过'],
  ] as const) {
    renderer.onFeedback(judgment(kind));
    expect(feedback.lastElementChild?.textContent).toBe(text);
  }
});

it('updates a frozen note on platform or size changes without allocating a slot or advancing time', () => {
  const { renderer, pool } = setup(50, 'mac');
  renderer.render(frame([note('enter', 'Enter')]));
  const cap = pool.querySelector<HTMLElement>('[data-note-id]')!;
  const guide = cap.previousElementSibling as HTMLElement;
  expect(cap.textContent).toBe('return');
  renderer.setLayout(getKeyboardLayout('win'), 36);
  const key = getKeyDef('Enter')!;
  expect(pool.querySelector('[data-note-id]')).toBe(cap);
  expect(cap.textContent).toBe('Enter');
  expect(cap.style.transform).toBe('translate3d(' + getKeyVisualLeftU(key.xU) * 36 + 'px, 36px, 0)');
  expect(guide.style.transform).toContain('translate3d(' + getKeyCenterXU(key.xU, key.wU) * 36 + 'px');
  renderer.onFeedback({ ...judgment('perfect'), code: 'Enter', noteId: 'enter' });
  renderer.setLayout(getKeyboardLayout('mac'), 50);
  expect(cap.style.visibility).toBe('hidden');
});

it('freezes a visible miss in place and recycles it after the fade', () => {
  const { renderer, pool } = setup();
  renderer.render(frame([note()]));
  const cap = pool.querySelector<HTMLElement>('[data-note-id]')!;
  const pose = cap.style.transform;
  renderer.onFeedback(judgment('miss'));
  renderer.render(frame([], null, 80));
  expect(cap.style.opacity).toBe('0.5');
  expect(cap.style.transform).toBe(pose);
  renderer.render(frame([], null, 160));
  expect(cap.style.visibility).toBe('hidden');
  expect(cap.dataset.noteId).toBeUndefined();
});

it('releases a miss on clock reset and renders the next round’s note with the same ID', () => {
  const { renderer, pool } = setup();
  renderer.render(frame([note('0')], '0', 62_000));
  const cap = pool.querySelector<HTMLElement>('[data-note-id="0"]')!;
  const guide = cap.previousElementSibling as HTMLElement;
  renderer.onFeedback({ ...judgment('miss', false, '0'), atMs: 62_000 });
  renderer.render(frame([], null, 0));
  for (const el of [cap, guide]) {
    expect(el.style.visibility).toBe('hidden');
    expect(el.style.opacity).toBe('0');
  }
  expect(cap.dataset.noteId).toBeUndefined();

  const next = note('0', 'KeyJ', { opacity: 0.5 });
  for (const nowMs of [100, 62_200]) {
    renderer.render(frame([next], '0', nowMs));
    const nextCap = pool.querySelector<HTMLElement>('[data-note-id="0"]')!;
    const nextGuide = nextCap.previousElementSibling as HTMLElement;
    expect([cap.style.visibility, guide.style.visibility]).toEqual(['hidden', 'hidden']);
    expect(nextCap.textContent).toBe('J');
    expect([nextCap.style.visibility, nextGuide.style.visibility]).toEqual(['visible', 'visible']);
    expect([nextCap.style.opacity, nextGuide.style.opacity]).toEqual(['0.5', '0.15']);
  }
});

it.each(['KeyF', 'KeyJ'])('cancels a still-active fade when %s reuses its ID without an empty frame', (code) => {
  const { renderer, pool } = setup();
  renderer.render(frame([note('0')], '0', 62_000));
  const cap = pool.querySelector<HTMLElement>('[data-note-id="0"]')!;
  renderer.onFeedback({ ...judgment('miss', false, '0'), atMs: 62_000 });
  renderer.render(frame([note('0', code)], '0', 62_040));
  const next = pool.querySelector<HTMLElement>('[data-note-id="0"]')!;
  expect(next === cap).toBe(code === 'KeyF');
  expect(next.textContent).toBe(code.slice(-1));
  renderer.onFeedback({ ...judgment('miss', false, '0'), code, atMs: 62_080 });
  renderer.render(frame([], null, 62_160));
  expect(next.dataset.noteId).toBe('0');
  expect(next.style.opacity).toBe('0.5');
});

it('prebinds two slots per playable key and reuses the extra slot for a third concurrent F', () => {
  const { renderer, pool } = setup();
  const keys = getKeyboardLayout('mac').filter((k) => !k.isDecor);
  const caps = Array.from(pool.querySelectorAll<HTMLElement>('[data-span]'));
  expect(caps).toHaveLength(96);
  for (const key of keys) {
    const pair = caps.filter((cap) => cap.textContent === key.label.mac);
    expect(pair).toHaveLength(2);
    for (const cap of pair) {
      expect(cap.style.visibility).toBe('hidden');
      expect(cap.dataset.span).toBe(String(key.wU));
      expect(cap.dataset.finger).toBe(key.colorToken);
    }
  }
  renderer.render(frame([note('a'), note('b', 'KeyJ')]));
  renderer.onFeedback(judgment('miss', false, 'a'));
  renderer.onFeedback({ ...judgment('miss', false, 'b'), code: 'KeyJ' });
  const pending = [...SPEED_CORE_CODES.slice(0, 14), 'KeyF'].map((code, i) => note(String(i), code));
  renderer.render(frame(pending, null, 80));
  expect(pool.querySelectorAll('[data-note-id]')).toHaveLength(17);
  expect(pool.children).toHaveLength((96 + 1) * 2);
  for (const id of ['a', 'b']) {
    expect(pool.querySelector<HTMLElement>('[data-note-id="' + id + '"]')!.style.opacity).toBe('0.5');
  }
  const expanded = Array.from(pool.children);
  renderer.render(frame([], null, 160));
  renderer.render(frame([...pending, note('new1'), note('new2', 'KeyJ')], null, 200));
  expect(pool.querySelectorAll('[data-note-id]')).toHaveLength(17);
  expect(pool.children).toHaveLength(expanded.length);
  expanded.forEach((el, i) => expect(pool.children[i]).toBe(el));
});

it('uses a 220ms hit burst when the base duration is missing', () => {
  const { keys } = setup();
  const animate = waapiStub();
  keys.onFeedback(judgment('perfect'));
  expect(animate).toHaveBeenCalledWith(expect.any(Array), { duration: 220 });
});
