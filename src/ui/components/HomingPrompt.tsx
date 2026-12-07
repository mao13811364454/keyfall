import type { LiveInputState } from '../../contracts';
import { copy } from '../copy';
import { KfButton } from './Controls';
export type HeldHoming = LiveInputState['heldHoming'];
export function HomingPrompt({ heldHoming, paused = false }: { heldHoming: HeldHoming; paused?: boolean }) {
  const hint =
    heldHoming.size === 1
      ? heldHoming.has('KeyF')
        ? copy.needJ
        : copy.needF
      : paused
        ? copy.resume
        : copy.start;
  return (
    <div className="kf-homing">
      <div className="kf-home-keys">
        {(['KeyF', 'KeyJ'] as const).map((code) => (
          <span
            key={code}
            data-finger={code === 'KeyF' ? 'leftIndex' : 'rightIndex'}
            data-pressed={heldHoming.has(code)}
          >
            {code.slice(-1)}
            <i className="kf-bump" />
          </span>
        ))}
      </div>
      <p>{hint}</p>
    </div>
  );
}
export function overlayClass() {
  return typeof CSS !== 'undefined' && CSS.supports?.('backdrop-filter', 'blur(1px)')
    ? 'kf-overlay'
    : 'kf-overlay kf-scrim-fallback';
}
export function PauseOverlay({ heldHoming, onAbortRound }: { heldHoming: HeldHoming; onAbortRound(): void }) {
  return (
    <section className={overlayClass()} aria-label={copy.paused}>
      <div className="kf-pause">
        <h2>{copy.paused}</h2>
        <HomingPrompt heldHoming={heldHoming} paused />
        <p>{copy.frozen}</p>
        <KfButton onClick={onAbortRound}>{copy.abort}</KfButton>
      </div>
    </section>
  );
}
