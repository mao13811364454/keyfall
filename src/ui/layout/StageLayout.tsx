import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { RUNWAY_HEIGHT_U, STAGE_HEIGHT_U, STAGE_WIDTH_U } from '../../contracts';
import { COMPACT_STAGE_HEIGHT_PX, computeUnitPx } from './unit';

const UnitContext = createContext<number | undefined>(undefined);
export function useStageUnit() {
  const unit = useContext(UnitContext);
  if (unit === undefined) throw new Error('StageLayout required');
  return unit;
}
const viewportUnit = () => computeUnitPx(window.innerWidth, window.innerHeight);
export function StageLayout({ unitPx, children }: { unitPx?: number; children: ReactNode }) {
  const [measured, setMeasured] = useState(viewportUnit);
  useLayoutEffect(() => {
    if (unitPx !== undefined) return;
    let frame = 0;
    const resize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setMeasured(viewportUnit()));
    };
    setMeasured(viewportUnit());
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(frame);
    };
  }, [unitPx]);
  const u = unitPx ?? measured;
  return (
    <UnitContext.Provider value={u}>
      <main
        data-kf-stage=""
        data-compact={u * STAGE_HEIGHT_U < COMPACT_STAGE_HEIGHT_PX}
        style={
          {
            '--u': u + 'px',
            '--kf-ready-height': RUNWAY_HEIGHT_U * u + 'px',
            width: u * STAGE_WIDTH_U,
            height: u * STAGE_HEIGHT_U,
          } as CSSProperties
        }
      >
        {children}
      </main>
    </UnitContext.Provider>
  );
}
