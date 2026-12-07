import { getRowDropDistanceU, PLAYABLE_KEY_MAP, type GeneratedChart, type RoundConfig } from '../../contracts';
import { GameEngine, type GameEngineOptions } from '../gameEngine';

export const config: RoundConfig = {
  mode: 'stages', stage: 1, stageSpeed: 'medium', speedLevel: 1,
  speedIncludePunctuation: false, speedIncludeSpace: false,
};

export function fixture(codes: string[], blind = false, interval = 1100): GeneratedChart {
  const leadInMs = 5000;
  return {
    leadInMs, roundEndMs: null,
    notes: codes.map((code, i) => {
      const { row, fingerId } = PLAYABLE_KEY_MAP.get(code)!;
      const travelDurationMs = getRowDropDistanceU(row) / 3.2 * 1000;
      const hitTimeMs = leadInMs + i * interval;
      return { id: String(i), code, row, fingerId, hitTimeMs, travelDurationMs,
        spawnTimeMs: hitTimeMs - travelDurationMs, isBlind: blind };
    }),
  };
}

export function start(engine: GameEngine, at = 0) {
  engine.handleKeyDown('KeyF', at);
  engine.handleKeyDown('KeyJ', at);
  engine.handleKeyUp('KeyF');
  engine.handleKeyUp('KeyJ');
}

export function tap(engine: GameEngine, code: string, at: number) {
  engine.handleKeyDown(code, at);
  engine.handleKeyUp(code);
}

export function running(chart: GeneratedChart, options: GameEngineOptions = {}, cfg = config) {
  const engine = new GameEngine(cfg, { ...options, chartFactory: () => chart });
  start(engine);
  return engine;
}
