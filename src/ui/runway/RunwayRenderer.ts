import {
  getKeyCenterXU,
  getKeyVisualLeftU,
  getKeyVisualWidthU,
  getRowTopYU,
  KEY_HEIGHT_U,
  type KeyDef,
  type RunwayFrame,
  type FeedbackEvent,
  type ResolvedOsMode,
} from '../../contracts';
import { copy } from '../copy';
import { primaryNote } from '../components/keyboardController';
import styles from './runway.module.css';

const SLOTS_PER_KEY = 2;
const MAX_GUIDE_HEIGHT_U = getRowTopYU(4) + KEY_HEIGHT_U / 2;
function makeSlot(pool: HTMLElement, key: KeyDef, os: ResolvedOsMode) {
  const cap = document.createElement('div');
  cap.className = styles.note!;
  cap.dataset.span = String(key.wU);
  cap.dataset.finger = key.colorToken;
  const legend = document.createTextNode(key.label[os]);
  cap.append(legend);
  const guide = document.createElement('div');
  guide.className = styles.guide!;
  cap.style.visibility = guide.style.visibility = 'hidden';
  cap.style.opacity = guide.style.opacity = '0';
  pool.append(guide, cap);
  return {
    cap,
    legend,
    guide,
    id: '',
    code: key.code,
    yU: 0,
    visible: false,
    opacity: 0,
    guideOpacity: 0,
    fadeAt: null as number | null,
    fadeOpacity: 0,
    fadeGuide: 0,
  };
}
type Slot = ReturnType<typeof makeSlot>;
function paint(slot: Slot, op: number, guide: number) {
  if (slot.opacity !== op) slot.cap.style.opacity = String(op);
  if (slot.guideOpacity !== guide) slot.guide.style.opacity = String(guide);
  if (slot.visible !== op > 0) {
    slot.visible = op > 0;
    slot.cap.style.visibility = slot.guide.style.visibility = slot.visible ? 'visible' : 'hidden';
  }
  slot.opacity = op;
  slot.guideOpacity = guide;
}
export class RunwayRenderer {
  private pool?: HTMLElement;
  private feedback?: HTMLElement;
  private slotsByCode = new Map<string, Slot[]>();
  private activeById = new Map<string, Slot>();
  private keys = new Map<string, KeyDef>();
  private warned = new Set<string>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private unit = 0;
  private os: ResolvedOsMode = 'win';
  private primary = 0.3;
  private secondary = 0.1;
  private missMs = 160;
  private ghostMs = 160;
  private judgeMs = 420;
  private reducedMotion?: MediaQueryList;
  private readonly readTokens = () => {
    if (!this.pool) return;
    const css = getComputedStyle(this.pool);
    this.primary = parseFloat(css.getPropertyValue('--kf-guide-alpha-primary')) || 0.3;
    this.secondary = parseFloat(css.getPropertyValue('--kf-guide-alpha-secondary')) || 0.1;
    this.missMs = parseFloat(css.getPropertyValue('--kf-dur-miss-fade')) || 160;
    this.ghostMs = parseFloat(css.getPropertyValue('--kf-dur-hit-ghost')) || 160;
    this.judgeMs = parseFloat(css.getPropertyValue('--kf-dur-judge')) || 420;
  };
  mount(container: HTMLElement) {
    this.destroy();
    this.pool = document.createElement('div');
    this.pool.dataset.kfNotePool = '';
    this.feedback = document.createElement('div');
    this.feedback.dataset.kfFeedbackLayer = '';
    this.feedback.className = styles.feedback!;
    container.append(this.pool, this.feedback);
    this.readTokens();
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.reducedMotion?.addEventListener('change', this.readTokens);
  }
  setLayout(keys: readonly KeyDef[], unitPx: number, _dpr?: number, os?: ResolvedOsMode) {
    if (!this.pool || !this.feedback) return;
    this.os = os ?? (keys.some((k) => k.code === 'Fn') ? 'mac' : 'win');
    this.keys = new Map(keys.filter((k) => !k.isDecor).map((k) => [k.code, k]));
    this.unit = unitPx;
    this.pool.style.setProperty('--kf-guide-max-h', MAX_GUIDE_HEIGHT_U * unitPx + 'px');
    for (const k of this.keys.values()) {
      const span = '--kf-span-' + String(k.wU).replace('.', '-');
      for (const layer of [this.pool, this.feedback])
        layer.style.setProperty(span, getKeyVisualWidthU(k.wU) * unitPx + 'px');
      const slots = this.slotsByCode.get(k.code);
      if (!slots) {
        const pair = Array.from({ length: SLOTS_PER_KEY }, () => makeSlot(this.pool!, k, this.os));
        this.slotsByCode.set(k.code, pair);
        continue;
      }
      for (const slot of slots) {
        if (slot.legend.data !== k.label[this.os]) slot.legend.data = k.label[this.os];
        if (slot.id) this.position(slot, k, slot.yU);
      }
    }
  }
  private release(slot: Slot) {
    paint(slot, 0, 0);
    this.activeById.delete(slot.id);
    slot.id = '';
    slot.fadeAt = null;
    delete slot.cap.dataset.noteId;
  }
  private acquire(key: KeyDef, id: string) {
    const slots = this.slotsByCode.get(key.code)!;
    let slot = slots.find((s) => !s.id);
    if (!slot) {
      slot = makeSlot(this.pool!, key, this.os);
      slots.push(slot);
    }
    slot.id = id;
    slot.cap.dataset.noteId = id;
    this.activeById.set(id, slot);
    return slot;
  }
  private position(slot: Slot, key: KeyDef, yU: number) {
    slot.yU = yU;
    const u = this.unit;
    const centerY = getRowTopYU(key.row) + KEY_HEIGHT_U / 2;
    const startY = Math.min(yU + KEY_HEIGHT_U, centerY);
    const scale = (centerY - startY) / MAX_GUIDE_HEIGHT_U;
    slot.cap.style.transform = `translate3d(${getKeyVisualLeftU(key.xU) * u}px, ${yU * u}px, 0)`;
    slot.guide.style.transform = `translate3d(${getKeyCenterXU(key.xU, key.wU) * u}px, ${startY * u}px, 0) translateX(-50%) scaleY(${scale})`;
  }
  render(frame: RunwayFrame) {
    if (!this.unit || !this.pool) return;
    try {
      const primary = primaryNote(frame);
      const live = new Set(frame.notes.map((n) => n.id));
      for (const slot of this.activeById.values()) {
        if (slot.fadeAt !== null) {
          const elapsed = frame.nowMs - slot.fadeAt;
          if (frame.nowMs < slot.fadeAt || elapsed >= this.missMs) {
            this.release(slot);
            continue;
          }
          const fraction = Math.min(1, Math.max(0, 1 - elapsed / this.missMs));
          paint(slot, slot.fadeOpacity * fraction, slot.fadeGuide * fraction);
        } else if (!live.has(slot.id)) this.release(slot);
      }
      for (const note of frame.notes) {
        const key = this.keys.get(note.code);
        if (!key) {
          if (!this.warned.has(note.code)) {
            this.warned.add(note.code);
            console.warn('Unknown note', note.code);
          }
          continue;
        }
        let slot = this.activeById.get(note.id);
        if (note.status !== 'pending') {
          if (slot && note.status === 'missed' && note.opacity > 0 && slot.visible)
            this.fade(slot, frame.nowMs);
          else if (slot) this.release(slot);
          continue;
        }
        if (slot && slot.code !== key.code) {
          this.release(slot);
          slot = undefined;
        }
        slot ??= this.acquire(key, note.id);
        slot.fadeAt = null;
        this.position(slot, key, note.yU);
        const op = Math.max(0, Math.min(1, note.opacity));
        paint(slot, op, (note === primary ? this.primary : this.secondary) * op);
      }
    } catch (error) {
      console.warn('Runway frame', error);
    }
  }
  private fade(slot: Slot, time: number) {
    if (slot.fadeAt === null) {
      slot.fadeAt = time;
      slot.fadeOpacity = slot.opacity;
      slot.fadeGuide = slot.guideOpacity;
    }
  }
  private transient(el: HTMLElement, duration: number) {
    const layer = this.feedback!;
    layer.append(el);
    const remove = () => {
      el.remove();
      clearTimeout(timer);
      this.timers.delete(timer);
    };
    const timer = setTimeout(remove, duration);
    this.timers.add(timer);
    el.addEventListener('animationend', remove, { once: true });
  }
  onFeedback(event: FeedbackEvent) {
    if (!this.feedback || event.type !== 'judgment') return;
    const key = this.keys.get(event.code);
    if (!key) return;
    const slot = this.activeById.get(event.noteId);
    const top = getRowTopYU(key.row) * this.unit;
    if (event.kind !== 'miss' && !event.isBlind) {
      const ghost = document.createElement('div');
      ghost.className = styles.ghost!;
      ghost.dataset.kind = event.kind;
      ghost.dataset.span = String(key.wU);
      ghost.dataset.finger = key.colorToken;
      ghost.textContent = key.label[this.os];
      ghost.style.left = getKeyVisualLeftU(key.xU) * this.unit + 'px';
      ghost.style.top = top + 'px';
      this.transient(ghost, this.ghostMs);
    }
    if (slot) {
      if (event.kind === 'miss' && slot.visible) this.fade(slot, event.atMs);
      else this.release(slot);
    }
    const pill = document.createElement('div');
    pill.className = styles.judge!;
    pill.dataset.judgment = event.kind;
    pill.textContent = copy[event.kind];
    pill.style.left = getKeyCenterXU(key.xU, key.wU) * this.unit + 'px';
    pill.style.top = top + 'px';
    this.transient(pill, this.judgeMs);
  }
  destroy() {
    this.reducedMotion?.removeEventListener('change', this.readTokens);
    this.reducedMotion = undefined;
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    this.pool?.remove();
    this.feedback?.remove();
    this.pool = this.feedback = undefined;
    this.slotsByCode.clear();
    this.activeById.clear();
    this.unit = 0;
    this.keys.clear();
  }
}
