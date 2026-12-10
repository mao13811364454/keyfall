import {
  PLAYABLE_KEY_MAP,
  type FeedbackEvent,
  type FingerId,
  type GamePhase,
  type HandGuideController,
  type RunwayFrame,
} from '../../contracts';
import { primaryNote } from './keyboardController';

export function isHandGuideBlindSuppressed(frame: RunwayFrame): boolean {
  return (
    frame.hud.blindPhase !== 'none' ||
    frame.notes.some((n) => n.isBlind && n.status === 'pending')
  );
}

export function createHandGuideController(root: HTMLElement): HandGuideController {
  const fingersById = new Map<FingerId, Element[]>();
  for (const el of root.querySelectorAll('[data-finger-id]')) {
    const id = el.getAttribute('data-finger-id') as FingerId | null;
    if (!id) continue;
    const list = fingersById.get(id);
    if (list) list.push(el);
    else fingersById.set(id, [el]);
  }
  const hintsById = new Map<FingerId, Element>();
  for (const el of root.querySelectorAll('[data-finger-hint-id]')) {
    const id = el.getAttribute('data-finger-hint-id') as FingerId | null;
    if (id) hintsById.set(id, el);
  }

  let phase: GamePhase = 'ready';
  let isFullBlind = false;
  let pausedBlindSuppressed = false;
  let blindSuppressed = root.getAttribute('data-blind-suppressed') === 'true';
  if (!root.hasAttribute('data-blind-suppressed')) {
    root.setAttribute('data-blind-suppressed', 'false');
  }
  let activeFinger: FingerId | null = null;
  let targetNoteId: string | null = null;

  function applyBlind(next: boolean) {
    if (blindSuppressed === next) return;
    blindSuppressed = next;
    root.setAttribute('data-blind-suppressed', next ? 'true' : 'false');
  }

  function applyActive(next: FingerId | null) {
    if (activeFinger === next) return;
    if (activeFinger) {
      const prevFingers = fingersById.get(activeFinger);
      if (prevFingers) {
        for (const el of prevFingers) el.removeAttribute('data-active');
      }
      hintsById.get(activeFinger)?.removeAttribute('data-active');
    }
    activeFinger = next;
    if (next) {
      const nextFingers = fingersById.get(next);
      if (nextFingers) {
        for (const el of nextFingers) el.setAttribute('data-active', 'true');
      }
      hintsById.get(next)?.setAttribute('data-active', 'true');
    }
  }

  return {
    setFullBlind(next: boolean) {
      isFullBlind = next;
      if (phase === 'ready' || phase === 'finished') {
        pausedBlindSuppressed = false;
        targetNoteId = null;
        applyActive(null);
        applyBlind(isFullBlind);
      } else if (phase === 'paused') {
        targetNoteId = null;
        applyActive(null);
        applyBlind(isFullBlind || pausedBlindSuppressed);
      } else if (isFullBlind) {
        pausedBlindSuppressed = true;
        targetNoteId = null;
        applyActive(null);
        applyBlind(true);
      }
    },

    setPhase(next: GamePhase) {
      phase = next;
      if (next === 'ready' || next === 'finished') {
        pausedBlindSuppressed = false;
        targetNoteId = null;
        applyActive(null);
        applyBlind(isFullBlind);
      } else if (next === 'paused') {
        targetNoteId = null;
        applyActive(null);
        applyBlind(isFullBlind || pausedBlindSuppressed);
      } else if (isFullBlind) {
        pausedBlindSuppressed = true;
        targetNoteId = null;
        applyActive(null);
        applyBlind(true);
      }
    },

    render(frame: RunwayFrame) {
      if (phase === 'ready' || phase === 'finished') {
        pausedBlindSuppressed = false;
        targetNoteId = null;
        applyActive(null);
        applyBlind(isFullBlind);
        return;
      }
      const suppressed = isFullBlind || isHandGuideBlindSuppressed(frame);
      pausedBlindSuppressed = suppressed;
      if (phase === 'paused') {
        targetNoteId = null;
        applyActive(null);
        applyBlind(suppressed);
        return;
      }
      if (suppressed) {
        targetNoteId = null;
        applyActive(null);
        applyBlind(true);
        return;
      }
      applyBlind(false);
      const note = primaryNote(frame);
      if (!note) {
        targetNoteId = null;
        applyActive(null);
        return;
      }
      targetNoteId = note.id;
      const finger = PLAYABLE_KEY_MAP.get(note.code)?.fingerId ?? null;
      applyActive(finger);
    },

    onFeedback(event: FeedbackEvent) {
      if (event.type === 'judgment' && event.noteId === targetNoteId) {
        targetNoteId = null;
        applyActive(null);
      }
    },
  };
}
