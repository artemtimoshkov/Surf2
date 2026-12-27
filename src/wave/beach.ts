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

const SHACK_AT = 20; // metres along the coast from the middle of the surf spot

/** One Magic Shake shack at every surf spot. */
export const shacks: PropRow = {
  gap: tuning.coast.spotGap,
  at: (id) => ({ inland: 27, z: id * tuning.coast.spotGap + SHACK_AT, scale: 1 }),
  solid: [[-0.9, -2.2, 1.7], [-0.9, 0, 1.7], [-0.9, 2.2, 1.7], [1.2, -2.2, 1.7], [1.2, 0, 1.7], [1.2, 2.2, 1.7]],
};

/** Metres along the coast to the nearest shack. Others leave some room around it. */
const toShack = (z: number) => Math.abs(z - shacks.at(Math.round((z - SHACK_AT) / shacks.gap)).z);

/** Where you stand to order at the shack nearest to `z`. */
export function counterNear(z: number) {
  const shack = shacks.at(Math.round((z - SHACK_AT) / shacks.gap));
  return { x: tuning.coast.shore + shack.inland - 3.4, z: shack.z };
}

export const palms: PropRow = {
  gap: 11,
  at: (id) => {
    const z = id * 11 + hash(id * 1.3) * 8;
    // Most grow along the edge of the jungle, a few out on the sand.
    const onSand = hash(id * 2.7) < 0.22 && toShack(z) > 9;
    return { inland: onSand ? lerp(28, 42, hash(id * 7.1)) : lerp(48, 80, hash(id * 7.1)), z, scale: lerp(0.8, 1.35, hash(id * 3.7)) };
  },
  solid: [[0, 0, 0.6]],
};

export const umbrellas: PropRow = {
  gap: 9,
  at: (id) => {
    const z = id * 9 + hash(id * 2.9) * 7;
    const inland = lerp(15, 34, hash(id * 4.3));
    return { inland: toShack(z) < 9 ? 37 + inland * 0.1 : inland, z, scale: 1 }; // behind the shack, not in it
  },
  solid: [[0, 0, 0.2]],
};

export const towers: PropRow = {
  gap: 190,
  at: (id) => ({ inland: 20, z: id * 190 + 60, scale: 1 }),
  solid: [[-2.2, -2.2, 0.4], [-2.2, 2.2, 0.4], [2.2, -2.2, 0.4], [2.2, 2.2, 0.4], [-6, 0, 1]], // four legs and the ramp
};

/** Metres along the coast to the nearest of these. */
const nearest = (row: PropRow, z: number) => Math.min(...[-1, 0, 1].map((k) => Math.abs(z - row.at(Math.round(z / row.gap) + k).z)));
/** Nobody chills in the middle of the shack, under a tower, or where you start. */
const free = (z: number) => toShack(z) > 8 && nearest(towers, z) > 7 && Math.abs(z) > 5;
const NOBODY = 0; // their `scale`

/** People taking it easy. Some lie next to an umbrella... */
export const sunbathers: PropRow = {
  gap: umbrellas.gap,
  at: (id) => {
    const shade = umbrellas.at(id);
    const here = hash(id * 12.7) < 0.36 && free(shade.z);
    return { inland: shade.inland - 0.6, z: shade.z + 1.9, scale: here ? 1 : NOBODY };
  },
  solid: [[0, 0, 0.9]],
};

/** ...some sit looking at the waves... */
export const sitters: PropRow = {
  gap: 19,
  at: (id) => {
    const z = id * 19 + hash(id * 4.9) * 12;
    return { inland: lerp(11, 24, hash(id * 8.9)), z, scale: hash(id * 3.1) < 0.5 && free(z) ? 1 : NOBODY };
  },
  solid: [[0, 0, 0.5]],
};

/** ...and here and there two stand chatting. */
export const chatters: PropRow = {
  gap: 58,
  at: (id) => {
    const z = id * 58 + hash(id * 6.3) * 40;
    return { inland: lerp(8, 20, hash(id * 5.1)), z, scale: free(z) ? 1 : NOBODY };
  },
  solid: [[0, 0, 0.9]],
};

const ROWS = [palms, umbrellas, towers, shacks, sunbathers, sitters, chatters];

/** Push somebody of size `body` out of anything solid, so you slide round things instead of getting stuck. */
export function bump(place: { x: number; z: number }, body: number) {
  const { shore } = tuning.coast;
  place.x = Math.min(place.x, shore + tuning.walk.furthest);
  for (const row of ROWS) {
    const near = Math.round(place.z / row.gap);
    for (let id = near - 1; id <= near + 1; id++) {
      const prop = row.at(id);
      if (prop.scale === 0) continue;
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
