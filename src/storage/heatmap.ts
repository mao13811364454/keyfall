import { HEATMAP_REACTION_FAST_MS, HEATMAP_REACTION_RANGE_MS, LEGACY_REACTION_BASELINE_MS,
  HEATMAP_MIN_ATTEMPTS, SPEED_CORE_CODES, type HeatmapLevel, type KeyStatRecord } from '../contracts';

export function computeKeyHeatmapLevel(stat?: KeyStatRecord): HeatmapLevel {
  if (!stat || stat.attempts < HEATMAP_MIN_ATTEMPTS) return 'unseen';
  const reaction = stat.ewmaReactionMs ?? LEGACY_REACTION_BASELINE_MS;
  const speedScore = stat.hits === 0 ? 0 : Math.max(0, Math.min(1, 1 - (reaction - HEATMAP_REACTION_FAST_MS) / HEATMAP_REACTION_RANGE_MS));
  const score = 0.75 * (stat.hits / stat.attempts) + 0.25 * speedScore;
  if (score >= 0.88) return 'mastered';
  return score >= 0.70 ? 'learning' : 'weak';
}

export function compute26KeyHeatmap(keyStats: Readonly<Record<string, KeyStatRecord>>): Record<string, HeatmapLevel> {
  return Object.fromEntries(SPEED_CORE_CODES.map(code => [code, computeKeyHeatmapLevel(keyStats[code])]));
}
