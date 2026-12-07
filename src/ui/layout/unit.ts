import {
  STAGE_WIDTH_U,
  STAGE_HEIGHT_U,
  VIEWPORT_PAD_X_PX,
  VIEWPORT_PAD_Y_PX,
  UNIT_PX_MAX,
  UNIT_PX_MIN,
} from '../../contracts';
export const COMPACT_STAGE_HEIGHT_PX = 480;
export function computeUnitPx(width: number, height: number) {
  return Math.max(
    UNIT_PX_MIN,
    Math.min(
      UNIT_PX_MAX,
      (width - VIEWPORT_PAD_X_PX) / STAGE_WIDTH_U,
      (height - VIEWPORT_PAD_Y_PX) / STAGE_HEIGHT_U,
    ),
  );
}
