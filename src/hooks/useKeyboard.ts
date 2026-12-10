import { useEffect, type RefObject } from 'react';
import { DECOR_KEY_CODES, PLAYABLE_KEY_MAP, type ActivePanel } from '../contracts';
import type { GameEngine } from '../engine';

const controls =
  'button,a[href],input,select,textarea,summary,[contenteditable="true"],[role="button"],[role="radio"],[role="switch"],[tabindex]:not([tabindex="-1"])';
const nativeKeys = new Set(['Space', 'Enter', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const stageKeys = new Set(['Space', 'Slash', 'Quote', 'Backspace', 'Enter']);

export function useKeyboard(
  engine: GameEngine,
  active: RefObject<boolean>,
  panel: RefObject<ActivePanel>,
  syncInput: () => void,
  pause: () => void,
) {
  useEffect(() => {
    function down(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const { code } = event;
      const activePanel = panel.current;
      const focused =
        document.activeElement?.closest(controls) ||
        (event.target instanceof Element && event.target.closest(controls));
      if (focused && nativeKeys.has(code)) return;
      if (focused && code === 'Escape') {
        if (activePanel === 'none' && engine.phase === 'playing') pause();
        return;
      }
      if (!active.current || document.hidden || activePanel === 'ledger' || activePanel === 'about') return;
      if (activePanel === 'guide') {
        if (engine.phase === 'ready' && !event.repeat && (code === 'KeyF' || code === 'KeyJ')) {
          engine.handleKeyDown(code);
          syncInput();
        }
        return;
      }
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
  }, [engine, active, panel, syncInput, pause]);
}
