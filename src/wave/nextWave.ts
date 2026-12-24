import { tuning } from '../tuning';
import { lerp } from '../utils/math';

/** What makes one wave different from the next. All relative to `tuning.wave`. */
export interface WaveSpec {
  size: number; // multiplies height
  pace: number; // multiplies peel speed
  /** Which way it peels, seen from the surfer: 1 = right, -1 = left. */
  dir: 1 | -1;
  barrelGap: number; // seconds between barrel sections
  duration: number; // seconds of breaking before it dies out
}

const random = (min: number, max: number) => lerp(min, max, Math.random());

/** Roll the dice for a new wave. The first one of a session is always the easiest. */
export function nextWave(isFirst: boolean): WaveSpec {
  const v = tuning.variety;
  const roll = isFirst ? 0 : Math.random(); // 0 = smallest, 1 = biggest
  return {
    size: lerp(v.minSize, v.maxSize, roll),
    pace: isFirst ? v.minPace : random(v.minPace, v.maxPace),
    dir: !isFirst && Math.random() < v.leftChance ? -1 : 1,
    barrelGap: lerp(v.barrelGapSmall, v.barrelGapBig, roll),
    duration: random(v.minDuration, v.maxDuration),
  };
}
