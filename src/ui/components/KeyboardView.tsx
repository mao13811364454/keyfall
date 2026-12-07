import { useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref } from 'react';
import {
  getKeyboardLayout,
  getKeyVisualLeftU,
  getKeyVisualWidthU,
  getRowTopYU,
  KEY_HEIGHT_U,
  STAGE_INSET_X_U,
  KEYBOARD_WIDTH_U,
  KEYBOARD_TOP_U,
  type ResolvedOsMode,
  type GamePhase,
  type LiveInputState,
} from '../../contracts';
import { useStageUnit } from '../layout/StageLayout';
import { createKeyboardController, type KeyboardController } from './keyboardController';
export interface KeyboardViewProps {
  resolvedOs: ResolvedOsMode;
  pool: readonly string[];
  phase: GamePhase;
  input?: LiveInputState;
  ref?: Ref<KeyboardController>;
}
export function KeyboardView({ resolvedOs, pool, phase, input, ref }: KeyboardViewProps) {
  const u = useStageUnit();
  const root = useRef<HTMLDivElement>(null);
  const controller = useRef<KeyboardController>(null);
  const keys = getKeyboardLayout(resolvedOs);
  const tree = useMemo(
    () =>
      keys.map((k) => (
        <div
          key={k.code}
          className="kf-key"
          data-code={k.code}
          data-finger={k.colorToken}
          data-tone={k.isDecor ? 'decor' : pool.includes(k.code) ? 'active' : 'outside'}
          data-wide={k.wU > 1}
          style={{
            left: getKeyVisualLeftU(k.xU) * u,
            top: getRowTopYU(k.row) * u,
            width: getKeyVisualWidthU(k.wU) * u,
            height: KEY_HEIGHT_U * u,
          }}
        >
          <span className="kf-legend" title={k.label[resolvedOs] ?? k.label.win}>
            {k.label[resolvedOs] ?? k.label.win}
          </span>
          {k.subLabel?.[resolvedOs] && <small>{k.subLabel[resolvedOs]}</small>}
          {k.homingBump && <i className="kf-bump" />}
          <i className="flash" />
          <i className="burst" />
        </div>
      )),
    [keys, pool, resolvedOs, u],
  );
  useLayoutEffect(() => {
    controller.current = createKeyboardController(root.current!);
    return () => {
      controller.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    controller.current?.refreshLayout();
  }, [keys]);
  useImperativeHandle(ref, () => controller.current!, []);
  useLayoutEffect(() => controller.current?.setPhase(phase), [phase, keys]);
  useLayoutEffect(() => {
    if (input) controller.current?.setInput(input);
  }, [input, keys]);
  return (
    <div ref={root} aria-hidden="true" className="kf-keyboard">
      <div
        className="kf-plate"
        style={{
          left: STAGE_INSET_X_U * u,
          width: KEYBOARD_WIDTH_U * u,
          top: KEYBOARD_TOP_U * u,
          height: (getRowTopYU(4) + KEY_HEIGHT_U - KEYBOARD_TOP_U) * u,
        }}
      />
      {tree}
    </div>
  );
}
