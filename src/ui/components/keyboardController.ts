import {
  WRONG_KEY_FLASH_MS,
  type RunwayFrame,
  type FeedbackEvent,
  type LiveInputState,
  type GamePhase,
} from '../../contracts';
export function primaryNote(frame: RunwayFrame) {
  return frame.notes.find((n) => n.id === frame.primaryTargetNoteId && !n.isBlind && n.status === 'pending');
}
export function createKeyboardController(root: HTMLElement) {
  const keys = new Map(
    Array.from(root.querySelectorAll<HTMLElement>('[data-code]'), (el) => [el.dataset.code!, el]),
  );
  let target = root.querySelector<HTMLElement>('[data-target="true"]')?.dataset.code;
  let targetId: string | undefined;
  let pressed = new Set(
    Array.from(root.querySelectorAll<HTMLElement>('[data-pressed]'), (k) => k.dataset.code!),
  );
  function setTarget(code?: string) {
    if (target === code) return;
    keys.get(target ?? '')?.removeAttribute('data-target');
    target = code;
    const key = keys.get(code ?? '');
    if (code && !key && import.meta.env.DEV) console.warn('Unknown target', code);
    if (key) key.dataset.target = 'true';
  }
  return {
    setTarget,
    refreshLayout() {
      keys.clear();
      for (const el of root.querySelectorAll<HTMLElement>('[data-code]')) {
        const code = el.dataset.code!;
        keys.set(code, el);
        if (pressed.has(code)) el.dataset.pressed = 'true';
        if (target === code) el.dataset.target = 'true';
      }
    },
    render(frame: RunwayFrame) {
      const note = primaryNote(frame);
      targetId = note?.id;
      setTarget(note?.code);
    },
    setInput(input: LiveInputState) {
      for (const code of pressed)
        if (!input.pressedCodes.has(code)) keys.get(code)?.removeAttribute('data-pressed');
      for (const code of input.pressedCodes)
        if (!pressed.has(code)) keys.get(code)?.setAttribute('data-pressed', 'true');
      pressed = new Set(input.pressedCodes);
    },
    setPhase(phase: GamePhase) {
      for (const code of ['KeyF', 'KeyJ'])
        keys.get(code)?.toggleAttribute('data-homing-cue', phase === 'ready' || phase === 'paused');
      if (phase !== 'playing') setTarget();
    },
    onFeedback(event: FeedbackEvent) {
      const key = keys.get(event.code);
      const flash = event.type === 'wrongKey' || event.kind === 'miss';
      const el = key?.querySelector<HTMLElement>(flash ? '.flash' : '.burst');
      if (!el) return;
      el.getAnimations?.().forEach((animation) => animation.cancel());
      el.dataset.kind = event.type === 'wrongKey' ? 'wrong' : event.kind;
      if (event.type === 'judgment' && event.noteId === targetId) setTarget();
      if (flash) el.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: WRONG_KEY_FLASH_MS });
      else {
        const css = getComputedStyle(el);
        const scale = Number(css.getPropertyValue('--kf-burst-scale')) || 1;
        el.animate?.(
          [
            { opacity: 1, transform: 'scale(1)' },
            { opacity: 0, transform: 'scale(' + (event.kind === 'perfect' ? scale : (1 + scale) / 2) + ')' },
          ],
          { duration: parseFloat(css.getPropertyValue('--kf-dur-base')) || 220 },
        );
      }
    },
  };
}
export type KeyboardController = ReturnType<typeof createKeyboardController>;
