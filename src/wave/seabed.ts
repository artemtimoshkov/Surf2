import { tuning } from '../tuning';
import { hash, lerp } from '../utils/math';

/**
 * How deep the water is, by distance from the waterline. A sandy slope by the
 * beach, a long shallow shelf where the whitewater rolls, the reef that makes
 * the waves break, and then it drops away.
 *
 * [metres out from the shore, depth]. In between we draw straight lines.
 */
const PROFILE: [number, number][] = [[-10, -1.6], [0, 0], [12, 1.3], [35, 2.9], [80, 4.4], [160, 5.6], [245, 6.6], [300, 10], [400, 20], [700, 32]];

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
export const bumpAt = (i: number, j: number, depth: number) => (hash(i * 7.3 + j * 13.1) - 0.5) * Math.min(1.8, Math.max(0, depth) * 0.3);
