import { tuning } from '../tuning';
import { lerp } from '../utils/math';

/** What makes one wave different from the next. All relative to `tuning.wave`. */
export interface WaveSpec {
  size: number; // multiplies height
  pace: number; // multiplies peel speed
  /** Which way it peels, seen from the surfer: 1 = right, -1 = left. */
  dir: 1 | -1;
}

const random = (min: number, max: number) => lerp(min, max, Math.random());

/** Roll the dice for a new wave. */
export function nextWave(): WaveSpec {
  const v = tuning.variety;
  return { size: random(v.minSize, v.maxSize), pace: random(v.minPace, v.maxPace), dir: 1 };
}
