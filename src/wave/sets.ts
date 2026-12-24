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
  set: number; // 1, 2, 3...
  indexInSet: number; // 1..wavesPerSet
}

const random = (min: number, max: number) => lerp(min, max, Math.random());

/**
 * Deals out waves in sets, like the real ocean: each set starts mellow and
 * builds to its biggest wave.
 */
export class SetList {
  private count = 0;
  private lastDir: 1 | -1 = 1;
  private sameDir = 0;

  reset() {
    this.count = 0;
    this.sameDir = 0;
    this.lastDir = 1;
  }

  next(): WaveSpec {
    const t = tuning.sets;
    const i = this.count % t.wavesPerSet;
    const set = Math.floor(this.count / t.wavesPerSet) + 1;
    const build = t.wavesPerSet > 1 ? i / (t.wavesPerSet - 1) : 1;
    // The very first wave is always a gentle right, so everyone learns on the same one.
    const first = this.count === 0;
    this.count++;

    // Coin flip for direction, but never three the same in a row.
    let dir: 1 | -1 = first || Math.random() < 0.5 ? 1 : -1;
    if (dir === this.lastDir && this.sameDir >= 2) dir = dir === 1 ? -1 : 1;
    this.sameDir = dir === this.lastDir ? this.sameDir + 1 : 1;
    this.lastDir = dir;

    return {
      size: lerp(t.minSize, t.maxSize, build) + (first ? 0 : random(-t.sizeJitter, t.sizeJitter)),
      pace: first ? t.minPace : random(t.minPace, t.maxPace),
      dir,
      barrelGap: lerp(t.barrelGapSmall, t.barrelGapBig, build),
      duration: random(t.minDuration, t.maxDuration),
      set,
      indexInSet: i + 1,
    };
  }
}

/** "BIG LEFT", "MELLOW RIGHT", "RIGHT"... */
export function waveName(spec: WaveSpec): string {
  const size = spec.size >= tuning.sets.bigSize ? 'BIG ' : spec.size <= tuning.sets.smallSize ? 'MELLOW ' : '';
  return size + (spec.dir === 1 ? 'RIGHT' : 'LEFT');
}
