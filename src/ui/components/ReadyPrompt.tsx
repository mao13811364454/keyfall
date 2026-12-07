import { useLayoutEffect, useState } from 'react';
import { getKeyDef, type ResolvedOsMode } from '../../contracts';
import { copy } from '../copy';
import { HomingPrompt, type HeldHoming } from './HomingPrompt';

export interface ReadyPromptProps {
  visible?: boolean;
  title: string;
  summary: string;
  pool: readonly string[];
  resolvedOs: ResolvedOsMode;
  heldHoming: HeldHoming;
}
export function ReadyPrompt({
  title,
  summary,
  pool,
  resolvedOs,
  heldHoming,
  visible = true,
}: ReadyPromptProps) {
  const [mounted, setMounted] = useState(visible);
  useLayoutEffect(() => {
    if (visible) setMounted(true);
  }, [visible]);
  if (!visible && !mounted) return null;
  return (
    <section
      className="kf-ready"
      aria-hidden={!visible}
      data-leaving={!visible}
      onAnimationEnd={(event) => {
        if (!visible && event.target === event.currentTarget) setMounted(false);
      }}
    >
      <h2>{title}</h2>
      <p>{summary}</p>
      <p>{copy.instructions}</p>
      <div className="kf-pool-preview">
        {pool.map((code) => {
          const key = getKeyDef(code);
          return (
            key && (
              <span
                key={code}
                data-finger={key.colorToken}
                data-wide={key.wU > 1}
                title={key.label[resolvedOs]}
              >
                {key.label[resolvedOs]}
              </span>
            )
          );
        })}
      </div>
      <HomingPrompt heldHoming={heldHoming} />
    </section>
  );
}
