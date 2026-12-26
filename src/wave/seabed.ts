import { tuning } from '../tuning';
import { hash, lerp } from '../utils/math';

/**
 * How deep the water is, by distance from the waterline. A few steps of shallow
 * sand by the beach, then it drops away quickly, eases off over the reef where
 * the waves break, and drops again out to sea.
 *
 * [metres out from the shore, depth]. In between we draw straight lines.
 */
const PROFILE: [number, number][] = [[-10, -1.6], [0, 0], [12, 1.6], [35, 5], [80, 11], [160, 17], [245, 21], [300, 28], [400, 42], [700, 60]];

/** Depth at world `x`, ignoring the bumps. Negative on dry land. */
export function depthAt(x: number): number {
  const out = tuning.coast.shore - x;
  for (let i = 1; i < PROFILE.length; i++) {
    const [to, deep] = PROFILE[i];
    if (out > to) continue;
    const [from, shallow] = PROFILE[i - 1];
    return lerp(shallow, deep, Math.max(0, (out - from) / (to - from)));
  }
  return PROFILE[PROFILE.length - 1][1];
}

/** Bumps in the sand, bigger where it is deeper. `i` and `j` number the points of the grid it is drawn with. */
export const bumpAt = (i: number, j: number, depth: number) => (hash(i * 7.3 + j * 13.1) - 0.5) * Math.min(3, Math.max(0, depth) * 0.25);
