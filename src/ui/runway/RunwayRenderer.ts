import {
  getKeyVisualLeftU,
  getKeyVisualWidthU,
  type KeyDef,
  type RunwayFrame,
  type FeedbackEvent,
  type ResolvedOsMode,
} from '../../contracts';
import { numericToken } from '../../styles/numericToken';
import { FireworkPool } from './FireworkPool';
import styles from './runway.module.css';

const SLOTS_PER_KEY = 3;
function makeSlot(pool: HTMLElement, key: KeyDef, os: ResolvedOsMode) {
  const cap = document.createElement('div');
  cap.className = styles.note!;
  cap.dataset.span = String(key.wU);
  cap.dataset.finger = key.colorToken;
  const legend = document.createTextNode(key.label[os]);
  cap.append(legend);
  cap.style.visibility = 'hidden';
  cap.style.opacity = '0';
  pool.append(cap);
  return {
    cap,
    legend,
    id: '',
    code: key.code,
    yU: 0,
    visible: false,
    opacity: 0,
    fadeAt: null as number | null,
    fadeOpacity: 0,
  };
}
type Slot = ReturnType<typeof makeSlot>;
function paint(slot: Slot, op: number) {
  if (slot.opacity !== op) slot.cap.style.opacity = String(op);
  if (slot.visible !== op > 0) {
    slot.visible = op > 0;
    slot.cap.style.visibility = slot.visible ? 'visible' : 'hidden';
  }
  slot.opacity = op;
}
export class RunwayRenderer {
  private pool?: HTMLElement;
  private feedback?: HTMLElement;
  private slotsByCode = new Map<string, Slot[]>();
  private activeById = new Map<string, Slot>();
  private keys = new Map<string, KeyDef>();
  private warned = new Set<string>();
  private flowers?: FireworkPool;
  private unit = 0;
  private os: ResolvedOsMode = 'win';
  private missMs!: number;
  mount(container: HTMLElement) {
    this.destroy();
    this.pool = document.createElement('div');
    this.pool.dataset.kfNotePool = '';
    this.feedback = document.createElement('div');
    this.feedback.dataset.kfFeedbackLayer = '';
    this.feedback.className = styles.feedback!;
    container.append(this.pool, this.feedback);
    const css = getComputedStyle(document.documentElement);
    this.missMs = numericToken(css, '--kf-dur-miss-fade', 'ms');
    this.flowers = new FireworkPool(this.feedback, css);
  }
  setLayout(keys: readonly KeyDef[], unitPx: number, _dpr?: number, os?: ResolvedOsMode) {
    if (!this.pool || !this.feedback) return;
    this.os = os ?? (keys.some((k) => k.code === 'Fn') ? 'mac' : 'win');
    this.keys = new Map(keys.filter((k) => !k.isDecor).map((k) => [k.code, k]));
    this.unit = unitPx;
    this.flowers!.setLayout(unitPx);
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
    paint(slot, 0);
    this.activeById.delete(slot.id);
    slot.id = '';
    slot.fadeAt = null;
    delete slot.cap.dataset.noteId;
  }
  private acquire(key: KeyDef, id: string) {
    const slots = this.slotsByCode.get(key.code)!;
    let slot = slots.find((s) => !s.id);
    if (!slot) {
      slot = slots.find((s) => s.fadeAt !== null) ?? slots[0]!;
      this.release(slot);
    }
    slot.id = id;
    slot.cap.dataset.noteId = id;
    this.activeById.set(id, slot);
    return slot;
  }
  private position(slot: Slot, key: KeyDef, yU: number) {
    slot.yU = yU;
    const u = this.unit;
    slot.cap.style.transform = `translate3d(${getKeyVisualLeftU(key.xU) * u}px, ${yU * u}px, 0)`;
  }
  render(frame: RunwayFrame) {
    if (!this.unit || !this.pool) return;
    try {
      const live = new Set(frame.notes.map((n) => n.id));
      for (const slot of this.activeById.values()) {
        if (slot.fadeAt !== null) {
          const elapsed = frame.nowMs - slot.fadeAt;
          if (frame.nowMs < slot.fadeAt || elapsed >= this.missMs) {
            this.release(slot);
            continue;
          }
          const fraction = Math.min(1, Math.max(0, 1 - elapsed / this.missMs));
          paint(slot, slot.fadeOpacity * fraction);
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
        paint(slot, op);
      }
    } catch (error) {
      console.warn('Runway frame', error);
    }
  }
  private fade(slot: Slot, time: number) {
    if (slot.fadeAt === null) {
      slot.fadeAt = time;
      slot.fadeOpacity = slot.opacity;
    }
  }
  onFeedback(event: FeedbackEvent) {
    if (event.type !== 'judgment') return;
    const key = this.keys.get(event.code);
    if (!key) return;
    const slot = this.activeById.get(event.noteId);
    if (slot) {
      if (event.kind === 'miss' && event.opacityAtHit > 0 && slot.visible) this.fade(slot, event.atMs);
      else this.release(slot);
    }
    if (event.kind === 'hit')
      this.flowers?.play(key.wU, getKeyVisualLeftU(key.xU) * this.unit, event.yU * this.unit);
  }
  destroy() {
    this.flowers?.destroy();
    this.flowers = undefined;
    this.pool?.remove();
    this.feedback?.remove();
    this.pool = this.feedback = undefined;
    this.slotsByCode.clear();
    this.activeById.clear();
    this.unit = 0;
    this.keys.clear();
  }
}
