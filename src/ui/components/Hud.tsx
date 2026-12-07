import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';
import type { GamePhase, HudSnapshot, RoundResult } from '../../contracts';
import { copy, percent } from '../copy';
import { Icon } from '../icons';

export interface HudController {
  render(hud: HudSnapshot): void;
}
export function Hud({
  title,
  snapshot,
  ref,
}: {
  title: string;
  snapshot?: HudSnapshot;
  ref?: Ref<HudController>;
}) {
  const nodes = useRef<Record<string, HTMLElement | null>>({});
  const pulseDuration = useRef(140);
  useLayoutEffect(() => {
    pulseDuration.current =
      parseFloat(getComputedStyle(nodes.current.multiplier!).getPropertyValue('--kf-dur-fast')) || 140;
  }, []);
  const cache = useRef(new Map<string, string>());
  const bind = (name: string) => (el: HTMLElement | null) => {
    nodes.current[name] = el;
  };
  function render(hud: HudSnapshot) {
    function write(name: string, value: string) {
      if (cache.current.get(name) === value) return;
      nodes.current[name]!.textContent = value;
      cache.current.set(name, value);
    }
    const seconds = Math.ceil((hud.remainingMs ?? 0) / 1000);
    write(
      'progress',
      hud.remainingMs === null
        ? hud.notesJudged + ' / ' + hud.notesTotal
        : Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'),
    );
    write('score', String(hud.score));
    write('combo', hud.combo >= 5 ? String(hud.combo) : '');
    const multiplier = '×' + hud.multiplier;
    if (cache.current.has('multiplier') && cache.current.get('multiplier') !== multiplier) {
      nodes.current.multiplier!.animate?.(
        [{ transform: 'scale(var(--kf-multiplier-pulse-scale))' }, { transform: 'none' }],
        { duration: pulseDuration.current },
      );
    }
    write('multiplier', multiplier);
    write('blind', hud.blindPhase === 'none' ? '' : copy[hud.blindPhase]);
    const bar = 'scaleX(' + hud.progress + ')';
    if (cache.current.get('bar') !== bar) {
      nodes.current.bar!.style.transform = bar;
      cache.current.set('bar', bar);
    }
  }
  useImperativeHandle(ref, () => ({ render }), []);
  useLayoutEffect(() => {
    if (snapshot) render(snapshot);
  }, [snapshot]);
  return (
    <div className="kf-hud">
      <div className="kf-progress">
        <i ref={bind('bar')} />
      </div>
      <div className="kf-hud-row">
        <div>
          {title} <b className="kf-hud-progress" ref={bind('progress')} />
        </div>
        <span className="kf-blind">
          <Icon name="blind" />
          <span ref={bind('blind')} />
        </span>
        <div>
          {copy.score} <b className="kf-hud-score" ref={bind('score')} />{' '}
          <span className="kf-factor" ref={bind('multiplier')} />
        </div>
      </div>
      <div className="kf-combo" aria-label={copy.combo} ref={bind('combo')} />
    </div>
  );
}
export function LiveStatus({ phase, result }: { phase: GamePhase; result?: RoundResult | null }) {
  const message =
    phase === 'finished' && result ? copy.resultStatus(percent(result.accuracy)) : copy.phases[phase];
  return (
    <span className="kf-sr" role="status" aria-live="polite" aria-atomic="true">
      {message}
    </span>
  );
}
