import { getKeyVisualWidthU, KEY_HEIGHT_U } from '../../contracts';
import { numericToken } from '../../styles/numericToken';
import styles from './runway.module.css';

const capacities = [[1, 8], [2, 2], [2.25, 2], [6.25, 2]] as const;
const colors = ['rose', 'coral', 'gold', 'jade', 'blue', 'violet'];

function makeFlower(layer: HTMLElement, span: number, count: number) {
  const box = document.createElement('div');
  box.className = styles.flower!;
  box.dataset.span = String(span);
  box.setAttribute('aria-hidden', 'true');
  const dots = Array.from({ length: count }, (_, i) => {
    const dot = document.createElement('i');
    dot.className = styles.dot!;
    dot.style.backgroundColor = 'var(--kf-firework-' + colors[i % colors.length] + ')';
    box.append(dot);
    return dot;
  });
  const flash = document.createElement('i');
  flash.className = styles.glow!;
  box.append(flash);
  layer.append(box);
  return {
    box, dots, flash, generation: 0,
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
    animations: [] as Animation[],
  };
}
type Flower = ReturnType<typeof makeFlower>;

function release(flower: Flower) {
  flower.generation = 0;
  clearTimeout(flower.timer);
  flower.timer = undefined;
  for (const animation of flower.animations) animation.cancel();
  flower.animations.length = 0;
  flower.box.removeAttribute('data-active');
}

export class FireworkPool {
  private readonly groups = new Map<number, { flowers: Flower[]; cursor: number; paths: Keyframe[][] }>();
  private readonly motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  private readonly count: number;
  private readonly dotScale: number;
  private readonly shortRadius: number;
  private readonly endScale: number;
  private readonly flashAlpha: number;
  private readonly duration: number;
  private readonly releaseMs: number;
  private readonly ease: string;
  private sequence = 0;
  private unit = 0;

  constructor(private readonly layer: HTMLElement, css: CSSStyleDeclaration) {
    this.count = numericToken(css, '--kf-firework-count');
    this.dotScale = numericToken(css, '--kf-firework-dot-scale');
    this.shortRadius = numericToken(css, '--kf-firework-short-radius');
    this.endScale = numericToken(css, '--kf-firework-end-scale');
    this.flashAlpha = numericToken(css, '--kf-firework-flash-alpha');
    this.duration = numericToken(css, '--kf-dur-firework', 'ms');
    this.releaseMs = numericToken(css, '--kf-dur-release', 'ms');
    this.ease = css.getPropertyValue('--kf-ease-out').trim();
    this.motion?.addEventListener('change', this.clear);
  }

  setLayout(unit: number) {
    if (this.unit === unit) return;
    this.clear();
    this.unit = unit;
    for (const [span, length] of capacities) {
      const radius = Math.max(0, (Math.min(getKeyVisualWidthU(span), KEY_HEIGHT_U) - this.dotScale) * unit / 2);
      const paths = Array.from({ length: this.count }, (_, i) => {
        const r = i % 2 ? radius * this.shortRadius : radius;
        const angle = i * 2 * Math.PI / this.count;
        const x = r * Math.cos(angle);
        const y = r * Math.sin(angle);
        return [
          { transform: 'none', opacity: 1 },
          { transform: `translate(${x}px, ${y}px) scale(${this.endScale})`, opacity: 0 },
        ];
      });
      const group = this.groups.get(span);
      if (group) group.paths = paths;
      else this.groups.set(span, {
        flowers: Array.from({ length }, () => makeFlower(this.layer, span, this.count)), cursor: 0, paths,
      });
    }
  }

  play(span: number, x: number, y: number) {
    const group = this.groups.get(span);
    if (!group) return;
    const { flowers } = group;
    let index = group.cursor;
    for (let i = 0; i < flowers.length; i++) {
      const candidate = (group.cursor + i) % flowers.length;
      if (!flowers[candidate]!.generation) {
        index = candidate;
        break;
      }
      if (flowers[candidate]!.generation < flowers[index]!.generation) index = candidate;
    }
    group.cursor = (index + 1) % flowers.length;
    const flower = flowers[index]!;
    if (flower.generation) release(flower);
    const generation = ++this.sequence;
    flower.generation = generation;
    flower.box.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    flower.box.dataset.active = 'true';
    const reduced = this.motion?.matches;
    const duration = reduced ? this.releaseMs : this.duration;
    const options = { duration, easing: this.ease };
    const animate = (el: HTMLElement, path: Keyframe[]) => {
      const animation = el.animate?.(path, options);
      if (animation) flower.animations.push(animation);
    };
    if (reduced) animate(flower.flash, [{ opacity: this.flashAlpha }, { opacity: 0 }]);
    else flower.dots.forEach((dot, i) => animate(dot, group.paths[i]!));
    // One deadline owns the whole flower. A particle never releases its siblings.
    flower.timer = setTimeout(() => {
      if (flower.generation === generation) release(flower);
    }, duration);
  }

  private readonly clear = () => {
    for (const { flowers } of this.groups.values())
      for (const flower of flowers) if (flower.generation) release(flower);
  };

  destroy() {
    this.clear();
    this.motion?.removeEventListener('change', this.clear);
    this.groups.clear();
  }
}
