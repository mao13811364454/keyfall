import { useLayoutEffect, useRef, useImperativeHandle, type Ref } from 'react';
import { getKeyboardLayout, type ResolvedOsMode } from '../../contracts';
import { useStageUnit } from '../layout/StageLayout';
import { RunwayRenderer } from './RunwayRenderer';
import styles from './runway.module.css';
export function Runway({ resolvedOs, ref }: { resolvedOs: ResolvedOsMode; ref?: Ref<RunwayRenderer> }) {
  const u = useStageUnit();
  const root = useRef<HTMLDivElement>(null);
  const renderer = useRef<RunwayRenderer>(null);
  if (!renderer.current) renderer.current = new RunwayRenderer();
  useLayoutEffect(() => {
    const instance = renderer.current!;
    instance.mount(root.current!);
    return () => instance.destroy();
  }, []);
  useLayoutEffect(
    () => renderer.current!.setLayout(getKeyboardLayout(resolvedOs), u, window.devicePixelRatio, resolvedOs),
    [u, resolvedOs],
  );
  useImperativeHandle(ref, () => renderer.current!, []);
  return <div className={styles.runway} ref={root} aria-hidden="true" />;
}
