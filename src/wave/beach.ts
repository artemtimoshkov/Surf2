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

const CLASS_AT = -30; // metres along the coast from the middle of the surf spot
/** The mats of a yoga class: [inland, z] from its middle. The teacher faces the others, and they all face the sea. */
export const TEACHER: [number, number] = [-4.6, 0];
export const YOUR_MAT: [number, number] = [3.4, 0];
export const STUDENTS: [number, number][] = [[-0.4, -3.75], [-0.4, -1.25], [-0.4, 1.25], [-0.4, 3.75], [3.4, -2.6], [3.4, 2.6]];

/** One yoga class at every surf spot. */
export const classes: PropRow = {
  gap: tuning.coast.spotGap,
  at: (id) => ({ inland: 17, z: noTower(id * tuning.coast.spotGap + CLASS_AT, 14), scale: 1 }),
  solid: [TEACHER, ...STUDENTS].map(([x, z]) => [x, z, 0.75]),
};
/** The yoga class nearest to `z`. */
export const classNear = (z: number) => classes.at(Math.round((z - CLASS_AT) / classes.gap));

const PITCH_AT = 48; // metres along the coast from the middle of the surf spot
/** One pétanque pitch at every surf spot, on the other side of the shack. It lies along the coast. */
export const pitches: PropRow = {
  gap: tuning.coast.spotGap,
  at: (id) => ({ inland: 16, z: noTower(id * tuning.coast.spotGap + PITCH_AT, 20), scale: 1 }),
  // Walk round it, please. The end where they throw is open.
  solid: [...[-4.2, -2.1, 0, 2.1].map((z): [number, number, number] => [0, z, 2]), [-0.85, 5.5, 0.4], [0.85, 5.5, 0.4]], // and the two players
};
export const pitchNear = (z: number) => pitches.at(Math.round((z - PITCH_AT) / pitches.gap));

const RINGS_AT = -58;
/** And one place to throw rings, beyond the yoga class. */
export const ringPlaces: PropRow = {
  gap: tuning.coast.spotGap,
  at: (id) => ({ inland: 16, z: noTower(id * tuning.coast.spotGap + RINGS_AT, 12), scale: 1 }),
  solid: [[-0.8, 1.2, 0.9], [0.8, 1.2, 0.9], [0, 1.9, 1.6], [-0.8, 2.7, 0.9], [0.8, 2.7, 0.9], [0, -0.6, 1.2], [-0.85, -3, 0.4], [0.85, -3, 0.4]], // the pegs, the two players, and nobody walks in between
};
export const ringsNear = (z: number) => ringPlaces.at(Math.round((z - RINGS_AT) / ringPlaces.gap));

/** `z`, or the nearest place that has `room` between its middle and a lifeguard, and is not in front of the shack. The camera has to fit in as well. */
const noTower = (z: number, room: number) => {
  const tower = towers.at(Math.round((z - 60) / towers.gap)).z;
  if (Math.abs(z - tower) >= room) return z;
  const [one, two] = [tower - room, tower + room].sort((a, b) => Math.abs(a - z) - Math.abs(b - z));
  return toShack(one) > 14 ? one : two;
};
/** Metres along the coast to the edge of the nearest place where people do something together. */
export const toFun = (z: number) => Math.min(Math.abs(z - classNear(z).z) - 6, Math.abs(z - pitchNear(z).z) - 7.5, Math.abs(z - ringsNear(z).z) - 5);
/** Sand that somebody keeps clean. */
export const isSwept = (inland: number, z: number) => inland > classNear(z).inland - 7.5 && toFun(z) < 0;

export const palms: PropRow = {
  gap: 11,
  at: (id) => {
    const z = id * 11 + hash(id * 1.3) * 8;
    // Most grow along the edge of the jungle, a few out on the sand.
    const onSand = hash(id * 2.7) < 0.22 && toShack(z) > 9 && toFun(z) > 2;
    return { inland: onSand ? lerp(28, 42, hash(id * 7.1)) : lerp(48, 80, hash(id * 7.1)), z, scale: lerp(0.8, 1.35, hash(id * 3.7)) };
  },
  solid: [[0, 0, 0.6]],
};

export const umbrellas: PropRow = {
  gap: 9,
  at: (id) => {
    const z = id * 9 + hash(id * 2.9) * 7;
    const inland = lerp(15, 34, hash(id * 4.3));
    return { inland: toShack(z) < 9 || toFun(z) < 3 ? 37 + inland * 0.1 : inland, z, scale: 1 }; // behind the shack or the yoga class, not in it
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
/** Nobody chills in the middle of the shack, of a game, or under a tower. */
const free = (z: number) => toShack(z) > 8 && toFun(z) > 3 && nearest(towers, z) > 7;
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

/** ...some sit looking at the waves. Those who walk about are in game/beachLife.ts. */
export const sitters: PropRow = {
  gap: 19,
  at: (id) => {
    const z = id * 19 + hash(id * 4.9) * 12;
    return { inland: lerp(11, 24, hash(id * 8.9)), z, scale: hash(id * 3.1) < 0.5 && free(z) ? 1 : NOBODY };
  },
  solid: [[0, 0, 0.5]],
};

const ROWS = [palms, umbrellas, towers, shacks, classes, pitches, ringPlaces, sunbathers, sitters];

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
