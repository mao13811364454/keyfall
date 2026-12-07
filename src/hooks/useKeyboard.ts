import { useEffect, type RefObject } from 'react';
import { DECOR_KEY_CODES, PLAYABLE_KEY_MAP } from '../contracts';
import type { GameEngine } from '../engine';

const controls =
  'button,a[href],input,select,textarea,summary,[contenteditable="true"],[role="button"],[role="radio"],[role="switch"],[tabindex]:not([tabindex="-1"])';
const nativeKeys = new Set(['Space', 'Enter', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const stageKeys = new Set(['Space', 'Slash', 'Quote', 'Backspace', 'Enter']);

export function useKeyboard(
  engine: GameEngine,
  active: RefObject<boolean>,
  ledgerOpen: boolean,
  syncInput: () => void,
  pause: () => void,
) {
  useEffect(() => {
    function down(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const { code } = event;
      const focused =
        document.activeElement?.closest(controls) ||
        (event.target instanceof Element && event.target.closest(controls));
      if (focused && nativeKeys.has(code)) return;
      if (focused && code === 'Escape') {
        if (!ledgerOpen && engine.phase === 'playing') pause();
        return;
      }
      if (ledgerOpen || !active.current || document.hidden) return;
      if (engine.phase !== 'finished' && stageKeys.has(code)) event.preventDefault();
      if (event.repeat) return;
      if (code === 'Escape') {
        if (engine.phase === 'playing') pause();
      } else if (DECOR_KEY_CODES.has(code) || PLAYABLE_KEY_MAP.has(code)) {
        engine.handleKeyDown(code);
        syncInput();
      }
    }
    function up(event: KeyboardEvent) {
      engine.handleKeyUp(event.code);
      syncInput();
    }
    function visibility() {
      if (document.hidden) pause();
    }
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', pause);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', pause);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [engine, active, ledgerOpen, syncInput, pause]);
}
