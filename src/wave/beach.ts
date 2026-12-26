import { tuning } from '../tuning';
import { hash, lerp } from '../utils/math';

/**
 * What stands on the beach, and where. The same rows go on for ever along the
 * coast: thing number `id` always gets the same random place. The scenery draws
 * them from this list, and you bump into them by the same list.
 */
export interface Prop {
  inland: number; // metres from the waterline
  z: number; // metres along the coast
  scale: number;
}

export interface PropRow {
  gap: number; // metres along the coast from one to the next
  at: (id: number) => Prop;
  /** The parts that stop you: circles, [inland, z, radius] from the middle of the thing. */
  solid: [number, number, number][];
}

export const palms: PropRow = {
  gap: 11,
  at: (id) => ({
    // Most grow along the edge of the jungle, a few out on the sand.
    inland: hash(id * 2.7) < 0.22 ? lerp(28, 42, hash(id * 7.1)) : lerp(48, 80, hash(id * 7.1)),
    z: id * 11 + hash(id * 1.3) * 8,
    scale: lerp(0.8, 1.35, hash(id * 3.7)),
  }),
  solid: [[0, 0, 0.6]],
};

export const umbrellas: PropRow = {
  gap: 9,
  at: (id) => ({ inland: lerp(15, 34, hash(id * 4.3)), z: id * 9 + hash(id * 2.9) * 7, scale: 1 }),
  solid: [[0, 0, 0.2]],
};

export const towers: PropRow = {
  gap: 190,
  at: (id) => ({ inland: 20, z: id * 190 + 60, scale: 1 }),
  solid: [[-2.2, -2.2, 0.4], [-2.2, 2.2, 0.4], [2.2, -2.2, 0.4], [2.2, 2.2, 0.4], [-6, 0, 1]], // four legs and the ramp
};

const ROWS = [palms, umbrellas, towers];

/** Push somebody of size `body` out of anything solid, so you slide round things instead of getting stuck. */
export function bump(place: { x: number; z: number }, body: number) {
  const { shore } = tuning.coast;
  place.x = Math.min(place.x, shore + tuning.walk.furthest);
  for (const row of ROWS) {
    const near = Math.round(place.z / row.gap);
    for (let id = near - 1; id <= near + 1; id++) {
      const prop = row.at(id);
      for (const [dx, dz, radius] of row.solid) {
        const x = place.x - (shore + prop.inland + dx);
        const z = place.z - (prop.z + dz);
        const reach = radius * prop.scale + body;
        const d = Math.hypot(x, z);
        if (d >= reach) continue;
        const out = (reach - d) / Math.max(0.01, d);
        place.x += x * out;
        place.z += z * out;
      }
    }
  }
}
