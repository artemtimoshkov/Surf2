import { tuning } from '../tuning';
import { hash, lerp, smoothstep } from '../utils/math';

/**
 * THE GROUND
 * ==========
 * One height function for the sea floor and the beach together, so walking out of
 * the sea is just following it upwards. The pictures (seaFloor.ts, scenery.ts) and
 * the feet of the surfer (player.ts) all ask the same question here.
 *
 * Depth by distance from the waterline: [metres out from the shore, depth]. In
 * between we draw straight lines. Negative metres are inland, where negative depth
 * means height above the sea.
 *
 *   hills | sand you can walk on | a few steps of shallows, then it drops away,
 *   eases off over the reef where the waves break, and drops again out to sea.
 */
const PROFILE: [number, number][] = [
  [-250, 0], [-160, -31], [-105, -21], [-75, -13], [-60, -7.5], [-53, -4.6], // jungle hills
  [-46, -2.9], [-20, -1.7], [-7, -0.8], [0, 0], // the beach
  [6, 0.6], [14, 1.5], [35, 5], [80, 11], [160, 17], [245, 21], [300, 28], [400, 42], [700, 60],
];

/** The dunes repeat after this many metres along the coast, so what is drawn can follow you unnoticed. */
export const DUNE_REPEAT = 240;
const DUNE = (Math.PI * 2) / DUNE_REPEAT;

/** How deep the still water is at world `x`, ignoring all bumps. Negative on dry land. */
export function depthAt(x: number): number {
  const out = tuning.coast.shore - x;
  if (out < PROFILE[0][0]) return PROFILE[0][1];
  for (let i = 1; i < PROFILE.length; i++) {
    const [to, deep] = PROFILE[i];
    if (out > to) continue;
    const [from, shallow] = PROFILE[i - 1];
    return lerp(shallow, deep, (out - from) / (to - from));
  }
  return PROFILE[PROFILE.length - 1][1];
}

/** Height of the ground at a place in the world, soft dunes included. */
export function groundAt(x: number, z: number): number {
  const inland = x - tuning.coast.shore;
  const dunes = smoothstep(7, 24, inland) * (0.4 * Math.sin(z * DUNE * 5) + 0.25 * Math.sin(z * DUNE * 8 + inland * 0.1));
  return dunes - depthAt(x);
}

/** Bumps in the sea floor, bigger where it is deeper. Looks only. `i` and `j` number the points of the grid it is drawn with. */
export const bumpAt = (i: number, j: number, depth: number) => (hash(i * 7.3 + j * 13.1) - 0.5) * Math.min(3, Math.max(0, depth) * 0.25);
