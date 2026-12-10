import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';
import {
  FINGER_COLOR_BY_ID,
  FINGER_HOME_ANCHORS,
  type FingerId,
  type FingerSlotId,
  type GamePhase,
  type HandGuideController,
} from '../../contracts';
import { copy } from '../copy';
import { createHandGuideController } from './handGuideController';

export interface HandGuideOverlayProps {
  enabled: boolean;
  isFullBlind?: boolean;
  phase?: GamePhase;
  ref?: Ref<HandGuideController>;
}

interface FingerGeometry {
  readonly body: string;
  readonly tip: string;
}

/**
 * Exact 1u = 100 SVG coordinate geometry from .ai/ui-spec.md §2.2.
 * All 10 fingers + 6 segmented palm lines maintain 0px² intersection with
 * .kf-legend, small sub-labels (incl. Mac ShiftLeft ⇧), and F/J .kf-bump
 * across u = 34..60 in rest, pressed, and active (+2px halo) states.
 */
const FINGER_GEOMETRY: Readonly<Record<FingerSlotId, FingerGeometry>> = {
  L_PINKY: {
    body: 'M 242 916 A 16 16 0 0 1 274 916 L 274 1002 A 16 16 0 0 1 242 1002 Z',
    tip: 'M 250 920 Q 258 914 266 920',
  },
  L_RING: {
    body: 'M 331 915 A 19 19 0 0 1 369 915 L 369 995 A 19 19 0 0 1 331 995 Z',
    tip: 'M 342 916 Q 350 910 358 916',
  },
  L_MIDDLE: {
    body: 'M 431 913 A 19 19 0 0 1 469 913 L 469 993 A 19 19 0 0 1 431 993 Z',
    tip: 'M 442 914 Q 450 908 458 914',
  },
  L_INDEX: {
    body: 'M 531 921 A 19 19 0 0 1 569 921 L 569 997 A 19 19 0 0 1 531 997 Z',
    tip: 'M 542 922 Q 550 916 558 922',
  },
  L_THUMB: {
    body: 'M 568.6 1062.4 L 660.6 1042.4 A 16 16 0 0 1 667.4 1073.6 L 575.4 1093.6 A 16 16 0 0 1 568.6 1062.4 Z',
    tip: 'M 664 1051 Q 670 1058 666 1065',
  },
  R_THUMB: {
    body: 'M 759.4 1042.4 L 851.4 1062.4 A 16 16 0 0 1 844.6 1093.6 L 752.6 1073.6 A 16 16 0 0 1 759.4 1042.4 Z',
    tip: 'M 756 1051 Q 750 1058 754 1065',
  },
  R_INDEX: {
    body: 'M 831 921 A 19 19 0 0 1 869 921 L 869 997 A 19 19 0 0 1 831 997 Z',
    tip: 'M 842 922 Q 850 916 858 922',
  },
  R_MIDDLE: {
    body: 'M 931 913 A 19 19 0 0 1 969 913 L 969 993 A 19 19 0 0 1 931 993 Z',
    tip: 'M 942 914 Q 950 908 958 914',
  },
  R_RING: {
    body: 'M 1031 915 A 19 19 0 0 1 1069 915 L 1069 995 A 19 19 0 0 1 1031 995 Z',
    tip: 'M 1042 916 Q 1050 910 1058 916',
  },
  R_PINKY: {
    body: 'M 1134 916 A 16 16 0 0 1 1166 916 L 1166 1002 A 16 16 0 0 1 1134 1002 Z',
    tip: 'M 1142 920 Q 1150 914 1158 920',
  },
};

const PALM_PATHS: readonly string[] = [
  // Left hand: outer wrist (AltLeft/MetaLeft gap), dorsal arch (Row 3-4 gap), inner thenar (Space blank)
  'M 275 1022 L 275 1136',
  'M 275 1024 Q 412 1020 550 1024',
  'M 560 1094 Q 551 1114 546 1136',
  // Right hand: outer wrist (MetaRight/AltRight gap), dorsal arch (Row 3-4 gap), inner thenar (Space blank)
  'M 1150 1022 L 1150 1136',
  'M 850 1024 Q 1000 1020 1150 1024',
  'M 860 1094 Q 869 1114 874 1136',
];

const FINGER_HINT_IDS: readonly FingerId[] = [
  'L_PINKY',
  'L_RING',
  'L_MIDDLE',
  'L_INDEX',
  'THUMB',
  'R_INDEX',
  'R_MIDDLE',
  'R_RING',
  'R_PINKY',
];

export function HandGuideOverlay({ enabled, isFullBlind = false, phase, ref }: HandGuideOverlayProps) {
  const root = useRef<HTMLDivElement>(null);
  const controller = useRef<HandGuideController | null>(null);

  useLayoutEffect(() => {
    const ctrl = createHandGuideController(root.current!);
    controller.current = ctrl;
    return () => {
      controller.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    controller.current?.setFullBlind(isFullBlind);
  }, [isFullBlind]);

  useLayoutEffect(() => {
    if (phase !== undefined) controller.current?.setPhase(phase);
  }, [phase]);

  useImperativeHandle(ref, () => controller.current!, []);

  return (
    <div
      ref={root}
      className="kf-hand-layer"
      data-enabled={enabled ? 'true' : 'false'}
      aria-hidden="true"
    >
      <svg
        className="kf-hand-svg"
        viewBox="0 0 1550 1180"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {PALM_PATHS.map((d, i) => (
          <path key={i} className="kf-hand-palm" d={d} />
        ))}
        {FINGER_HOME_ANCHORS.map((anchor) => {
          const geom = FINGER_GEOMETRY[anchor.slotId];
          return (
            <g
              key={anchor.slotId}
              className="kf-hand-finger"
              data-slot-id={anchor.slotId}
              data-finger-id={anchor.fingerId}
              data-finger={anchor.colorToken}
            >
              <path className="kf-hand-finger-halo" d={geom.body} />
              <path className="kf-hand-finger-body" d={geom.body} />
              <path className="kf-hand-finger-tip" d={geom.tip} />
            </g>
          );
        })}
      </svg>
      <div className="kf-hand-hint">
        {FINGER_HINT_IDS.map((fingerId) => (
          <span
            key={fingerId}
            className="kf-hand-hint-item"
            data-finger-hint-id={fingerId}
            data-finger={FINGER_COLOR_BY_ID[fingerId]}
          >
            <i className="kf-hand-hint-dot" />
            <span>{copy.fingerNames[fingerId]}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
