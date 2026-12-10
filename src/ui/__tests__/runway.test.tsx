import { afterEach, it, expect, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { createRef } from 'react';
import {
  FINGER_HOME_ANCHORS,
  getKeyboardLayout,
  getKeyDef,
  getKeyCenterXU,
  getKeyVisualLeftU,
  getKeyVisualWidthU,
  getRowTopYU,
  SPAWN_Y_U,
  SPEED_CORE_CODES,
  SPEED_LEVEL_PARAMS,
  type FeedbackEvent,
  type FingerId,
  type HandGuideController,
  type ResolvedOsMode,
  type RoundConfig,
} from '../../contracts';
import { GameEngine, generateChart } from '../../engine';
import {
  copy,
  StageLayout,
  KeyboardView,
  HandGuideOverlay,
  isHandGuideBlindSuppressed,
  Runway,
  RunwayRenderer,
  Hud,
  type HudController,
  type KeyboardController,
} from '../index';
import { frame, note, hud, mediaStub, waapiStub } from './fixtures';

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
  kind: 'hit' | 'miss',
  isBlind = false,
  noteId = 'n',
): Extract<FeedbackEvent, { type: 'judgment' }> => ({
  type: 'judgment',
  noteId,
  code: 'KeyF',
  isBlind,
  atMs: 0,
  ...kind === 'hit' ? { kind, reactionMs: 80, comboAfter: 1 } : { kind, reactionMs: null, comboAfter: 0 },
  yU: 2, opacityAtHit: isBlind ? 0 : 1, travelDurationMs: 1000, comboTier: 'none', milestone: null,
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
])('B6 continuous key / cap geometry at %f × %i', (u, dpr) => {
  vi.stubGlobal('devicePixelRatio', dpr);
  const { renderer, pool, container } = setup(u);
  for (const code of ['KeyF', 'Enter', 'Space']) {
    const key = getKeyDef(code)!;
    renderer.render(frame([note('n', code)]));
    const cap = pool.querySelector<HTMLElement>('[data-note-id="n"]')!;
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
    expect(x + w / 2).toBeCloseTo(center, 8);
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
  expect(pool.querySelectorAll('*')).toHaveLength(before.size);
  expect([...before].every(el => el.matches('[data-finger][data-span]'))).toBe(true);
  const observer = new MutationObserver(() => {});
  observer.observe(pool, { subtree: true, childList: true });
  observer.observe(feedback, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-span'] });
  const forbidden: string[] = [];
  let flips = 0;
  for (const el of [...before, ...feedback.querySelectorAll('*')] as HTMLElement[]) {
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
      renderer.onFeedback({ ...judgment('hit', false, notes[0]!.id), code: notes[0]!.code });
      notes[0] = note('replacement', 'Enter');
      expect(feedback.querySelectorAll('[data-active]')).toHaveLength(1);
    }
    renderer.render(frame(notes.map((n) => ({ ...n, yU: i / 100 }))));
  }
  for (const spy of reads) expect(spy).not.toHaveBeenCalled();
  expect(forbidden).toEqual([]);
  expect(flips).toBe(2);
  expect(observer.takeRecords()).toHaveLength(0);
  const after = new Set(pool.children);
  expect(after.size).toBe(before.size);
  for (const el of before) expect(after.has(el)).toBe(true);
  observer.disconnect();
  vi.advanceTimersByTime(359);
  expect(feedback.querySelectorAll('[data-active]')).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(feedback.querySelector('[data-active]')).toBeNull();
  expect(feedback.children).toHaveLength(14);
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
  renderer.onFeedback(judgment('hit'));
  keys.onFeedback(judgment('hit'));
  expect(cap.style.visibility).toBe('hidden');
  expect(targets()).toEqual([]);
  for (const opacity of [1, 0.5, 0]) {
    const f = frame([note('blind', 'KeyF', { opacity, isBlind: true, yU: 5.8 })], 'blind');
    renderer.render(f);
    keys.render(f);
    expect(pool.querySelector('[data-note-id="blind"]')).toBe(cap);
    expect(targets()).toEqual([]);
    expect(cap.style.opacity).toBe(String(opacity));
    expect(cap.style.visibility).toBe(opacity ? 'visible' : 'hidden');
    expect(container.querySelector('[data-code="KeyR"]')!.outerHTML).toBe(top);
  }
  const observed = new MutationObserver(() => {});
  observed.observe(cap, { attributes: true, attributeFilter: ['style'], attributeOldValue: true });
  renderer.render(frame([note('blind', 'KeyF', { status: 'missed', opacity: 0, isBlind: true })]));
  expect(observed.takeRecords()).toHaveLength(0);
  observed.disconnect();
  const active = () => feedback.querySelectorAll('[data-active]').length;
  const count = active();
  renderer.onFeedback(judgment('miss', true, 'blind'));
  expect(active()).toBe(count);
  renderer.onFeedback(judgment('hit', true, 'blind'));
  expect(active()).toBe(count + 1);
  expect(feedback.querySelector('[data-judgment]')).toBeNull();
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
  expect(feedback.querySelector('[data-active]')).toBeNull();
  for (const kind of ['hit', 'miss'] as const) {
    renderer.onFeedback(judgment(kind));
    keys.onFeedback(judgment(kind));
    expect(feedback.querySelectorAll('[data-active]')).toHaveLength(1);
    expect(feedback.querySelector('[data-judgment]')).toBeNull();
  }
  expect(animate.mock.contexts.at(-1)).toBe(container.querySelector('[data-code="KeyF"] .flash'));
});

it('updates a frozen note on platform or size changes without allocating a slot or advancing time', () => {
  const { renderer, pool } = setup(50, 'mac');
  renderer.render(frame([note('enter', 'Enter')]));
  const cap = pool.querySelector<HTMLElement>('[data-note-id]')!;
  expect(cap.textContent).toBe('return');
  renderer.setLayout(getKeyboardLayout('win'), 36);
  const key = getKeyDef('Enter')!;
  expect(pool.querySelector('[data-note-id]')).toBe(cap);
  expect(cap.textContent).toBe('Enter');
  expect(cap.style.transform).toBe('translate3d(' + getKeyVisualLeftU(key.xU) * 36 + 'px, 36px, 0)');
  renderer.onFeedback({ ...judgment('hit'), code: 'Enter', noteId: 'enter' });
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
  renderer.onFeedback({ ...judgment('miss', false, '0'), atMs: 62_000 });
  renderer.render(frame([], null, 0));
  expect(cap.style.visibility).toBe('hidden');
  expect(cap.style.opacity).toBe('0');
  expect(cap.dataset.noteId).toBeUndefined();

  const next = note('0', 'KeyJ', { opacity: 0.5 });
  for (const nowMs of [100, 62_200]) {
    renderer.render(frame([next], '0', nowMs));
    const nextCap = pool.querySelector<HTMLElement>('[data-note-id="0"]')!;
    expect(cap.style.visibility).toBe('hidden');
    expect(nextCap.textContent).toBe('J');
    expect(nextCap.style.visibility).toBe('visible');
    expect(nextCap.style.opacity).toBe('0.5');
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

it('prebinds slots for concurrent notes and a fading miss without growing the pool', () => {
  const { renderer, pool } = setup();
  const keys = getKeyboardLayout('mac').filter((k) => !k.isDecor);
  const caps = Array.from(pool.querySelectorAll<HTMLElement>('[data-span]'));
  expect(caps).toHaveLength(keys.length * 3);
  for (const key of keys) {
    const pair = caps.filter((cap) => cap.textContent === key.label.mac);
    expect(pair).toHaveLength(3);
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
  expect(Array.from(pool.children)).toEqual(caps);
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

it.each([['KeyF', 8], ['Backspace', 2], ['Enter', 2], ['Space', 2]] as const)(
  'recycles only the oldest %s flower, ignoring stale deadlines and child events', (code, capacity) => {
    vi.useFakeTimers();
    const { renderer, feedback } = setup();
    const nodes = [...feedback.querySelectorAll('*')];
    const observer = new MutationObserver(() => {});
    observer.observe(feedback, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-span'] });
    const timers = vi.spyOn(globalThis, 'setTimeout');
    const slots = [...feedback.querySelectorAll<HTMLElement>(`[data-span="${getKeyDef(code)!.wU}"]`)];
    expect(slots).toHaveLength(capacity);
    const other = code === 'KeyF' ? 'Space' : 'KeyF';
    renderer.onFeedback({ ...judgment('hit'), code: other });
    for (let i = 0; i < 50; i++) {
      renderer.onFeedback({ ...judgment('hit'), noteId: String(i), code, yU: i - 1 });
      const slot = slots[i % capacity]!;
      expect(slot.children).toHaveLength(11);
      expect(slot.style.transform).toContain(', ' + ((i - 1) * 50) + 'px, 0)');
      slot.firstElementChild!.dispatchEvent(new Event('animationend', { bubbles: true }));
      if (i >= capacity) (timers.mock.calls[i - capacity + 1]![0] as () => void)();
      expect(slot.dataset.active).toBe('true');
    }
    expect(feedback.querySelectorAll('[data-active]')).toHaveLength(capacity + 1);
    vi.advanceTimersByTime(360);
    expect(feedback.querySelector('[data-active]')).toBeNull();
    expect(observer.takeRecords()).toHaveLength(0);
    expect([...feedback.querySelectorAll('*')]).toEqual(nodes);
    observer.disconnect();
  },
);

it('releases moving particles on reduced motion and reuses the same surface for one flash', () => {
  vi.useFakeTimers();
  const media = mediaStub();
  const { renderer, feedback } = setup();
  const animate = waapiStub();
  renderer.onFeedback(judgment('hit'));
  expect(animate).toHaveBeenCalledTimes(10);
  media('(prefers-reduced-motion: reduce)', true);
  expect(feedback.querySelector('[data-active]')).toBeNull();
  for (const call of animate.mock.results) expect(call.value.cancel).toHaveBeenCalledOnce();
  renderer.onFeedback(judgment('hit'));
  expect(animate).toHaveBeenCalledTimes(11);
  expect(animate).toHaveBeenLastCalledWith([{ opacity: 0.30 }, { opacity: 0 }], expect.objectContaining({ duration: 120 }));
  vi.advanceTimersByTime(120);
  expect(feedback.querySelector('[data-active]')).toBeNull();
  renderer.onFeedback(judgment('hit'));
  renderer.destroy();
  renderer.destroy();
  expect(vi.getTimerCount()).toBe(0);
  expect(feedback.isConnected).toBe(false);
});

it('only animates a genuine tier promotion in uninterrupted play', () => {
  const media = mediaStub();
  const ref = createRef<HudController>();
  const tree = (phase: 'playing' | 'paused', key = 'hud') =>
    <Hud key={key} ref={ref} phase={phase} title="" />;
  const { container, rerender } = render(tree('playing'));
  function update(combo: number, label: string, entered: boolean) {
    ref.current!.render({ ...hud, combo, comboTier: combo >= 20 ? 'perfect' : combo >= 10 ? 'good' : 'none' });
    const tier = container.querySelector('.kf-combo-tier')!;
    expect(container.querySelector('.kf-combo-number')!.textContent).toBe(combo < 5 ? '' : String(combo));
    expect(tier.textContent).toBe(label);
    expect(tier.hasAttribute('data-enter')).toBe(entered);
  }
  update(20, 'PERFECT', false);
  for (const n of [4, 5, 9]) update(n, '', false);
  update(10, 'GOOD', true);
  const text = container.querySelector('.kf-combo-tier span')!.firstChild;
  update(19, 'GOOD', true);
  expect(container.querySelector('.kf-combo-tier span')!.firstChild).toBe(text);
  update(20, 'PERFECT', true);
  update(35, 'PERFECT', true);
  rerender(tree('paused'));
  update(35, 'PERFECT', false);
  rerender(tree('playing'));
  update(35, 'PERFECT', false);
  update(0, '', false);
  update(10, 'GOOD', true);
  rerender(tree('playing', 'remount'));
  update(10, 'GOOD', false);
  media('(prefers-reduced-motion: reduce)', true);
  update(20, 'PERFECT', false);
});

it.each([1, 0.5, 0])('releases blind glyph at opacity %s and bursts at the input pose', opacity => {
  const { renderer, pool, feedback, keys, container } = setup(36);
  const f = frame([note('blind', 'KeyF', { opacity, isBlind: true, yU: 0 })], 'blind');
  renderer.render(f);
  keys.render(f);
  const cap = pool.querySelector<HTMLElement>('[data-note-id]')!;
  expect(container.querySelector('[data-target]')).toBeNull();
  expect(Number(cap.style.opacity)).toBe(opacity);
  renderer.onFeedback({ ...judgment('hit', true, 'blind'), yU: 1.125, opacityAtHit: opacity });
  expect(pool.querySelector('[data-note-id]')).toBeNull();
  expect(cap.style.visibility).toBe('hidden');
  const active = feedback.querySelectorAll<HTMLElement>('[data-active]');
  expect(active).toHaveLength(1);
  expect(active[0]!.style.transform).toBe(`translate3d(${getKeyVisualLeftU(getKeyDef('KeyF')!.xU)*36}px, 40.5px, 0)`);
});

function setupHand(enabled = true, isFullBlind = false) {
  const handRef = createRef<HandGuideController>();
  const { container, rerender } = render(
    <StageLayout unitPx={50}>
      <HandGuideOverlay ref={handRef} enabled={enabled} isFullBlind={isFullBlind} />
    </StageLayout>,
  );
  const layer = container.querySelector<HTMLElement>('.kf-hand-layer')!;
  return {
    hand: handRef.current!,
    layer,
    container,
    rerender: (nextEnabled: boolean, nextFullBlind = isFullBlind) =>
      rerender(
        <StageLayout unitPx={50}>
          <HandGuideOverlay ref={handRef} enabled={nextEnabled} isFullBlind={nextFullBlind} />
        </StageLayout>,
      ),
  };
}

it('V1.2 HandGuideOverlay renders 10 fingers, 6 palm lines, 9 hint slots, and activates every FingerId including Space dual-thumb', () => {
  const { hand, layer } = setupHand(true, false);
  const fingers = [...layer.querySelectorAll<Element>('.kf-hand-finger')];
  expect(fingers).toHaveLength(10);
  expect(
    fingers.map((el) => [
      el.getAttribute('data-slot-id'),
      el.getAttribute('data-finger-id'),
      el.getAttribute('data-finger'),
    ]),
  ).toEqual(FINGER_HOME_ANCHORS.map((a) => [a.slotId, a.fingerId, a.colorToken]));
  expect(layer.querySelectorAll('.kf-hand-finger-halo')).toHaveLength(10);
  expect(layer.querySelectorAll('.kf-hand-finger-body')).toHaveLength(10);
  expect(layer.querySelectorAll('.kf-hand-finger-tip')).toHaveLength(10);
  expect(layer.querySelectorAll('.kf-hand-palm')).toHaveLength(6);
  expect(layer.querySelectorAll('.kf-hand-hint-item')).toHaveLength(9);

  hand.setPhase('playing');
  const cases: readonly [string, FingerId, readonly string[]][] = [
    ['KeyA', 'L_PINKY', ['L_PINKY']],
    ['KeyS', 'L_RING', ['L_RING']],
    ['KeyD', 'L_MIDDLE', ['L_MIDDLE']],
    ['KeyG', 'L_INDEX', ['L_INDEX']],
    ['Space', 'THUMB', ['L_THUMB', 'R_THUMB']],
    ['KeyH', 'R_INDEX', ['R_INDEX']],
    ['KeyK', 'R_MIDDLE', ['R_MIDDLE']],
    ['KeyL', 'R_RING', ['R_RING']],
    ['Backspace', 'R_PINKY', ['R_PINKY']],
    ['Enter', 'R_PINKY', ['R_PINKY']],
  ];
  for (const [code, expectedFinger, expectedSlots] of cases) {
    hand.render(frame([note('n-' + code, code)]));
    const activeFingers = [...layer.querySelectorAll('.kf-hand-finger[data-active="true"]')];
    expect(activeFingers.map((el) => el.getAttribute('data-slot-id'))).toEqual(expectedSlots);
    expect(activeFingers.every((el) => el.getAttribute('data-finger-id') === expectedFinger)).toBe(true);
    const activeHints = [...layer.querySelectorAll('.kf-hand-hint-item[data-active="true"]')];
    expect(activeHints).toHaveLength(1);
    expect(activeHints[0]!.getAttribute('data-finger-hint-id')).toBe(expectedFinger);
    expect(activeHints[0]!.textContent).toBe(copy.fingerNames[expectedFinger]);
  }

  // Empty frame / invalid primary resets to rest; judgment clears target; wrongKey keeps active finger
  hand.render(frame([], null));
  expect(layer.querySelectorAll('[data-active="true"]')).toHaveLength(0);

  hand.render(frame([note('t1', 'KeyF')], 't1'));
  expect(layer.querySelectorAll('.kf-hand-finger[data-active="true"]')).toHaveLength(1);
  hand.onFeedback({ type: 'wrongKey', code: 'KeyJ', attributedTargetCode: 'KeyF', atMs: 10 });
  expect(layer.querySelectorAll('.kf-hand-finger[data-active="true"]')).toHaveLength(1);
  hand.onFeedback(judgment('hit', false, 't1'));
  expect(layer.querySelectorAll('[data-active="true"]')).toHaveLength(0);

  hand.render(frame([note('t2', 'KeyF')], 'unknown'));
  expect(layer.querySelectorAll('[data-active="true"]')).toHaveLength(0);
});

it('V1.2 suppresses hand guide on first blind frame (#45), between-frames pause, and enforces order-independent phase priority', () => {
  const { hand, layer, rerender } = setupHand(true, false);
  hand.setPhase('playing');

  // Visible active #44 before blind tail
  hand.render(frame([note('44', 'KeyF')], '44'));
  expect(layer.getAttribute('data-blind-suppressed')).toBe('false');
  expect(layer.querySelectorAll('.kf-hand-finger[data-active="true"]')).toHaveLength(1);
  expect(layer.querySelectorAll('.kf-hand-hint-item[data-active="true"]')).toHaveLength(1);

  // Transition frame: #44 still primary + #45 blind pending -> immediately suppressed
  const transitionFrame = {
    nowMs: 50000,
    primaryTargetNoteId: '44',
    notes: [note('44', 'KeyF'), note('45', 'KeyJ', { isBlind: true, status: 'pending' })],
    hud: { ...hud, blindPhase: 'tail' as const },
  };
  expect(isHandGuideBlindSuppressed(transitionFrame)).toBe(true);
  hand.render(transitionFrame);
  expect(layer.getAttribute('data-blind-suppressed')).toBe('true');
  expect(layer.querySelectorAll('[data-active="true"]')).toHaveLength(0);

  // Even when hud.blindPhase is 'none', a pending blind note suppresses immediately
  hand.setPhase('ready');
  hand.setPhase('playing');
  hand.render(frame([note('44', 'KeyF')], '44'));
  expect(layer.getAttribute('data-blind-suppressed')).toBe('false');
  hand.render({
    nowMs: 50000,
    primaryTargetNoteId: '44',
    notes: [note('44', 'KeyF'), note('45', 'KeyJ', { isBlind: true, status: 'pending' })],
    hud: { ...hud, blindPhase: 'none' },
  });
  expect(layer.getAttribute('data-blind-suppressed')).toBe('true');
  expect(layer.querySelectorAll('[data-active="true"]')).toHaveLength(0);

  // Real GameEngine Mode 1: between-frames pause right after #45 spawnTimeMs (both call orders)
  const stageConfig: RoundConfig = {
    mode: 'stages',
    stage: 1,
    stageSpeed: 'medium',
    speedLevel: 1,
    speedIncludePunctuation: false,
    speedIncludeSpace: false,
  };
  const stageChart = generateChart(stageConfig, 42);
  const firstBlind = stageChart.notes.find((n) => n.isBlind)!;
  expect(firstBlind).toBeDefined();

  for (const order of ['renderFirst', 'phaseFirst'] as const) {
    const engine = new GameEngine(stageConfig, { chartFactory: () => stageChart });
    engine.handleKeyDown('KeyF', 0);
    engine.handleKeyDown('KeyJ', 0);
    engine.handleKeyUp('KeyF');
    engine.handleKeyUp('KeyJ');
    expect(engine.phase).toBe('playing');

    hand.setFullBlind(false);
    hand.setPhase('playing');
    // Render last non-blind frame BEFORE #45 spawns
    const preBlindFrame = engine.frame(firstBlind.spawnTimeMs - 20);
    expect(isHandGuideBlindSuppressed(preBlindFrame)).toBe(false);
    hand.render(preBlindFrame);
    expect(layer.getAttribute('data-blind-suppressed')).toBe('false');

    // Skip rAF, advance directly past #45 spawnTimeMs and pause
    engine.pause(firstBlind.spawnTimeMs + 10);
    expect(engine.phase).toBe('paused');
    const frozen = engine.frame(firstBlind.spawnTimeMs + 10);
    expect(isHandGuideBlindSuppressed(frozen)).toBe(true);

    if (order === 'renderFirst') {
      hand.render(frozen);
      hand.setPhase('paused');
    } else {
      hand.setPhase('paused');
      hand.render(frozen);
    }
    expect(layer.getAttribute('data-blind-suppressed')).toBe('true');
    expect(layer.querySelectorAll('[data-active="true"]')).toHaveLength(0);

    // Toggling enabled=true during blind suppression keeps data-blind-suppressed="true"
    rerender(false, false);
    rerender(true, false);
    expect(layer.getAttribute('data-enabled')).toBe('true');
    expect(layer.getAttribute('data-blind-suppressed')).toBe('true');
  }

  // Real GameEngine Mode 1 finish: both call orders restore blindSuppressed=false
  const finishEngine = new GameEngine(stageConfig, { chartFactory: () => stageChart });
  finishEngine.handleKeyDown('KeyF', 0);
  finishEngine.handleKeyDown('KeyJ', 0);
  finishEngine.handleKeyUp('KeyF');
  finishEngine.handleKeyUp('KeyJ');
  const lastNote = stageChart.notes.at(-1)!;
  const lastFrame = finishEngine.frame(lastNote.hitTimeMs + 50);
  expect(finishEngine.phase).toBe('finished');
  expect(lastFrame.hud.blindPhase).toBe('tail');

  for (const order of ['renderFirst', 'phaseFirst'] as const) {
    hand.setFullBlind(false);
    hand.setPhase('playing');
    hand.render(transitionFrame);
    expect(layer.getAttribute('data-blind-suppressed')).toBe('true');
    if (order === 'renderFirst') {
      hand.render(lastFrame);
      hand.setPhase('finished');
    } else {
      hand.setPhase('finished');
      hand.render(lastFrame);
    }
    expect(layer.getAttribute('data-blind-suppressed')).toBe('false');
    expect(layer.querySelectorAll('[data-active="true"]')).toHaveLength(0);
  }

  // Real GameEngine Mode 2 Level 10: stays suppressed across ready/playing/paused/finished regardless of call order
  const speed10Config: RoundConfig = {
    mode: 'speed',
    stage: 1,
    stageSpeed: 'medium',
    speedLevel: 10,
    speedIncludePunctuation: false,
    speedIncludeSpace: false,
  };
  const speed10Chart = generateChart(speed10Config, 99);
  const s10 = new GameEngine(speed10Config, { chartFactory: () => speed10Chart });
  hand.setFullBlind(true);
  hand.setPhase('ready');
  expect(layer.getAttribute('data-blind-suppressed')).toBe('true');

  s10.handleKeyDown('KeyF', 0);
  s10.handleKeyDown('KeyJ', 0);
  s10.handleKeyUp('KeyF');
  s10.handleKeyUp('KeyJ');
  hand.setPhase('playing');
  hand.render(s10.frame(speed10Chart.leadInMs + 500));
  expect(layer.getAttribute('data-blind-suppressed')).toBe('true');
  expect(layer.querySelectorAll('[data-active="true"]')).toHaveLength(0);

  s10.pause(speed10Chart.leadInMs + 600);
  hand.render(s10.frame(speed10Chart.leadInMs + 600));
  hand.setPhase('paused');
  expect(layer.getAttribute('data-blind-suppressed')).toBe('true');

  s10.handleKeyDown('KeyF', speed10Chart.leadInMs + 700);
  s10.handleKeyDown('KeyJ', speed10Chart.leadInMs + 700);
  s10.handleKeyUp('KeyF');
  s10.handleKeyUp('KeyJ');
  hand.setPhase('playing');
  const s10End = s10.frame(speed10Chart.roundEndMs! + 200);
  expect(s10.phase).toBe('finished');
  for (const order of ['renderFirst', 'phaseFirst'] as const) {
    if (order === 'renderFirst') {
      hand.render(s10End);
      hand.setPhase('finished');
    } else {
      hand.setPhase('finished');
      hand.render(s10End);
    }
    expect(layer.getAttribute('data-blind-suppressed')).toBe('true');
    expect(layer.querySelectorAll('[data-active="true"]')).toHaveLength(0);
  }
});

it('V1.2 HandGuideController performs zero DOM mutations, zero layout reads across 1000 frames, and zero attribute writes on identical frames', () => {
  const { hand, layer } = setupHand(true, false);
  hand.setPhase('playing');
  const observer = new MutationObserver(() => {});
  observer.observe(layer, { subtree: true, childList: true, characterData: true });
  const reads = [
    vi.spyOn(Element.prototype, 'getBoundingClientRect'),
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get'),
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get'),
    vi.spyOn(window, 'getComputedStyle'),
  ];
  const codes = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'];
  for (let i = 0; i < 1000; i++) {
    const code = codes[i % codes.length]!;
    hand.render(frame([note('n' + i, code)], 'n' + i, i * 16));
  }
  for (const spy of reads) expect(spy).not.toHaveBeenCalled();
  expect(observer.takeRecords()).toHaveLength(0);
  observer.disconnect();

  // 100 identical frames -> 0 DOM attribute writes
  const sameFrame = frame([note('steady', 'KeyF')], 'steady', 16000);
  hand.render(sameFrame);
  const setAttr = vi.spyOn(Element.prototype, 'setAttribute');
  const removeAttr = vi.spyOn(Element.prototype, 'removeAttribute');
  for (let i = 0; i < 100; i++) hand.render(sameFrame);
  expect(setAttr).not.toHaveBeenCalled();
  expect(removeAttr).not.toHaveBeenCalled();
});
