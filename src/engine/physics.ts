import {
  BLIND_FADE_START_PROGRESS, BLIND_FADE_END_PROGRESS, SPAWN_Y_U,
  getRowDropDistanceU, getRowTopYU, type ChartNote,
} from '../contracts';

export function computeNoteVisual(note: ChartNote, nowMs: number) {
  const { row, spawnTimeMs, hitTimeMs, travelDurationMs } = note;
  const yU = nowMs === spawnTimeMs ? SPAWN_Y_U :
    getRowTopYU(row) - (hitTimeMs - nowMs) / travelDurationMs * getRowDropDistanceU(row);
  if (!note.isBlind) return { yU, opacity: 1 };
  const fadeStartMs = spawnTimeMs + travelDurationMs * BLIND_FADE_START_PROGRESS;
  const fadeEndMs = spawnTimeMs + travelDurationMs * BLIND_FADE_END_PROGRESS;
  if (nowMs <= fadeStartMs) return { yU, opacity: 1 };
  if (nowMs >= fadeEndMs) return { yU, opacity: 0 };
  return { yU, opacity: (fadeEndMs - nowMs) / (fadeEndMs - fadeStartMs) };
}
