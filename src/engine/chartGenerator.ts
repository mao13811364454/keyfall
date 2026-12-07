import {
  getRowDropDistanceU, getRowTopYU, getSameFingerGapMs, GOOD_WINDOW_MS,
  MIN_COLUMN_GAP_U, MIN_SPAWN_TIME_MS, PLAYABLE_KEY_MAP, SAME_FINGER_CROSS_ROW_GAP_MS,
  SPEED_COMMA_PERIOD_CODES, SPEED_CORE_CODES, SPEED_LEVEL_PARAMS, SPEED_ROUND_DURATION_MS,
  SPEED_SPACE_CODE, STAGE_1_GH_MIN_COUNT, STAGE_6_FAST_BEAT_MS, STAGE_6_FAST_FALL_SPEED_U,
  STAGE_KEY_POOLS, STAGE_NOTE_COUNT, STAGE_SPEED_PARAMS,
  type ChartNote, type GeneratedChart, type KeyDef, type RoundConfig,
} from '../contracts';

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ state >>> 15, state | 1);
    x ^= x + Math.imul(x ^ x >>> 7, x | 61);
    return ((x ^ x >>> 14) >>> 0) / 4294967296;
  };
}

function keepsQuota(code: string, countG: number, countH: number, remaining: number) {
  const needG = Math.max(0, STAGE_1_GH_MIN_COUNT - countG - Number(code === 'KeyG'));
  const needH = Math.max(0, STAGE_1_GH_MIN_COUNT - countH - Number(code === 'KeyH'));
  const capacity = (same: boolean) => same ? Math.floor(remaining / 2) : Math.ceil(remaining / 2);
  return needG <= capacity(code === 'KeyG') && needH <= capacity(code === 'KeyH') &&
    needG + needH <= remaining;
}

function chooseKey(keys: KeyDef[], previous: ChartNote | undefined, random: () => number) {
  let group = keys;
  if (previous) {
    const otherHand: KeyDef[] = [];
    const sameHand: KeyDef[] = [];
    for (const key of keys) {
      if (key.fingerId === previous.fingerId) continue;
      if (key.fingerId[0] === previous.fingerId[0]) sameHand.push(key);
      else otherHand.push(key);
    }
    if (otherHand.length && sameHand.length) group = random() < 0.7 ? otherHand : sameHand;
    else if (otherHand.length) group = otherHand;
    else if (sameHand.length) group = sameHand;
  }
  return group[Math.floor(random() * group.length)]!;
}

function earliestTime(key: KeyDef, base: number, active: ChartNote[], speed: number) {
  let earliest = base;
  const travel = getRowDropDistanceU(key.row) / speed * 1000;
  for (const prior of active) {
    if (prior.fingerId === key.fingerId) {
      earliest = Math.max(earliest, prior.hitTimeMs + getSameFingerGapMs(prior.row, key.row));
    }
    const other = PLAYABLE_KEY_MAP.get(prior.code)!;
    if (other.xU >= key.xU + key.wU - 0.05 || key.xU >= other.xU + other.wU - 0.05) continue;
    /* Either enough distance separates the caps, or their lifetimes no longer overlap. */
    const offset = getRowTopYU(prior.row) - getRowTopYU(key.row);
    const gapMs = (MIN_COLUMN_GAP_U - offset) / speed * 1000;
    const feasible = Math.max(earliest, prior.hitTimeMs + Math.min(gapMs, GOOD_WINDOW_MS + travel));
    const gap = offset + (feasible - prior.hitTimeMs) / 1000 * speed;
    /* Round outward if conversion to a representable timestamp rounded the boundary down. */
    earliest = gap < MIN_COLUMN_GAP_U && feasible - travel < prior.hitTimeMs + GOOD_WINDOW_MS
      ? feasible + Number.EPSILON * feasible : feasible;
  }
  return earliest;
}

export function scheduleChart(config: RoundConfig, codes: readonly string[], random: () => number,
  prefix: readonly string[] = []): GeneratedChart {
  const speedMode = config.mode === 'speed';
  const stageOne = !speedMode && config.stage === 1;
  const { beatMs, fallSpeedU } = speedMode ? SPEED_LEVEL_PARAMS[config.speedLevel]
    : config.stage === 6 && config.stageSpeed === 'fast'
      ? { beatMs: STAGE_6_FAST_BEAT_MS, fallSpeedU: STAGE_6_FAST_FALL_SPEED_U }
      : STAGE_SPEED_PARAMS[config.stageSpeed];
  const pool = codes.map(code => {
    const key = PLAYABLE_KEY_MAP.get(code);
    if (!key) throw new RangeError('Unknown playable key: ' + code);
    return key;
  });
  const maxTravel = Math.max(...pool.map(k => getRowDropDistanceU(k.row))) / fallSpeedU * 1000;
  const leadInMs = Math.ceil(maxTravel) + MIN_SPAWN_TIME_MS;
  const roundEndMs = speedMode ? leadInMs + SPEED_ROUND_DURATION_MS : null;
  const cutoff = roundEndMs === null ? Infinity : roundEndMs - GOOD_WINDOW_MS;
  const horizon = Math.max(maxTravel + GOOD_WINDOW_MS, SAME_FINGER_CROSS_ROW_GAP_MS);
  const notes: ChartNote[] = [];
  let active: ChartNote[] = [];
  let countG = 0;
  let countH = 0;
  let base = leadInMs;
  while (base <= cutoff && (speedMode || notes.length < STAGE_NOTE_COUNT)) {
    const i = notes.length;
    const previous = notes.at(-1);
    const quotaSegment = stageOne && i >= 15 && i <= 44;
    active = active.filter(n => n.hitTimeMs + horizon >= base);
    let time = Infinity;
    let candidates: KeyDef[] = [];
    for (const key of pool) {
      if (key.code === previous?.code) continue;
      if (stageOne && i < 15 && !STAGE_KEY_POOLS[1].anchorCodes.includes(key.code)) continue;
      if (quotaSegment && !keepsQuota(key.code, countG, countH, 44 - i)) continue;
      const feasible = earliestTime(key, base, active, fallSpeedU);
      if (feasible < time) {
        time = feasible;
        candidates = [];
      }
      if (feasible === time) candidates.push(key);
    }
    if (!candidates.length) throw new RangeError('No legal continuation for the supplied key pool');
    if (time > cutoff) break;
    let chosen: KeyDef;
    if (i < prefix.length) {
      const requested = candidates.find(k => k.code === prefix[i]);
      if (!requested) throw new RangeError('Illegal replay prefix at beat ' + i);
      chosen = requested;
    } else {
      chosen = chooseKey(candidates, previous, random);
    }
    const travelDurationMs = getRowDropDistanceU(chosen.row) / fallSpeedU * 1000;
    const note: ChartNote = {
      id: String(i), code: chosen.code, row: chosen.row, fingerId: chosen.fingerId,
      spawnTimeMs: time - travelDurationMs, travelDurationMs, hitTimeMs: time,
      isBlind: speedMode ? SPEED_LEVEL_PARAMS[config.speedLevel].isBlind : i >= 45,
    };
    notes.push(note);
    active.push(note);
    if (quotaSegment && chosen.code === 'KeyG') countG++;
    if (quotaSegment && chosen.code === 'KeyH') countH++;
    base = time + beatMs;
  }
  return { notes, leadInMs, roundEndMs };
}

export function generateChart(config: RoundConfig, seed = 0, prefix?: readonly string[]): GeneratedChart {
  const pool = config.mode === 'stages' ? STAGE_KEY_POOLS[config.stage].codes : [
    ...SPEED_CORE_CODES, ...(config.speedIncludeCommaPeriod ? SPEED_COMMA_PERIOD_CODES : []),
    ...(config.speedIncludeSpace ? [SPEED_SPACE_CODE] : []),
  ];
  return scheduleChart(config, pool, seededRandom(seed), prefix);
}
