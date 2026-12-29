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

/**
 * There is one of each per surf spot, all about 53 m apart, with room to do nothing in between. In metres along
 * the coast from the middle of the spot. The spots repeat every 320 m, so from the ball to the next rings is about as far.
 */
const RINGS_AT = -139;
const CLASS_AT = -86;
const CHESS_AT = -33;
const SHACK_AT = 20;
const PITCH_AT = 73;
const COURT_AT = 126;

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

/** One pétanque pitch at every surf spot, on the other side of the shack. It lies along the coast. */
export const pitches: PropRow = {
  gap: tuning.coast.spotGap,
  at: (id) => ({ inland: 16, z: noTower(id * tuning.coast.spotGap + PITCH_AT, 20), scale: 1 }),
  // Walk round it, please. The end where they throw is open.
  solid: [...[-4.2, -2.1, 0, 2.1].map((z): [number, number, number] => [0, z, 2]), [-0.85, 5.5, 0.4], [0.85, 5.5, 0.4]], // and the two players
};
export const pitchNear = (z: number) => pitches.at(Math.round((z - PITCH_AT) / pitches.gap));

/** And one place to throw rings, beyond the yoga class. */
export const ringPlaces: PropRow = {
  gap: tuning.coast.spotGap,
  at: (id) => ({ inland: 16, z: noTower(id * tuning.coast.spotGap + RINGS_AT, 12), scale: 1 }),
  solid: [[-0.8, 1.2, 0.9], [0.8, 1.2, 0.9], [0, 1.9, 1.6], [-0.8, 2.7, 0.9], [0.8, 2.7, 0.9], [0, -0.6, 1.2], [-0.85, -3, 0.4], [0.85, -3, 0.4]], // the pegs, the two players, and nobody walks in between
};
export const ringsNear = (z: number) => ringPlaces.at(Math.round((z - RINGS_AT) / ringPlaces.gap));

/**
 * A chess board on a small table between two sunbeds, under an umbrella. The chess player has the sea behind him,
 * you sit across from him, both on the side of your bed. In metres inland from the middle of the board.
 */
export const YOUR_SEAT = 0.98;
export const HIS_SEAT = -0.98;
export const BOARD_TOP = 1.0; // metres above the sand
export const BED_AT = 1.24; // the middle of a bed: it starts under your knees
export const POLE_AT = 0.92; // the umbrella, metres along the coast
export const chessTables: PropRow = {
  gap: tuning.coast.spotGap,
  at: (id) => ({ inland: 17, z: noTower(id * tuning.coast.spotGap + CHESS_AT, 14), scale: 1 }),
  solid: [[0, 0, 0.75], [0, POLE_AT, 0.5], ...[-BED_AT, BED_AT].flatMap((x) => [-0.65, 0, 0.65, 1.3].map((z): [number, number, number] => [x, z, 0.5]))],
};
export const chessNear = (z: number) => chessTables.at(Math.round((z - CHESS_AT) / chessTables.gap));

/** `z`, or the nearest place that has `room` between its middle and a lifeguard, and is not in front of the shack. The camera has to fit in as well. */
const noTower = (z: number, room: number) => {
  const tower = towers.at(Math.round((z - 60) / towers.gap)).z;
  if (Math.abs(z - tower) >= room) return z;
  const [one, two] = [tower - room, tower + room].sort((a, b) => Math.abs(a - z) - Math.abs(b - z));
  return toShack(one) > 14 ? one : two;
};
/** Where people play with a beach ball. Nothing stands there: this is only the place. */
const courts: PropRow = {
  gap: tuning.coast.spotGap,
  at: (id) => ({ inland: 14.5, z: noTower(id * tuning.coast.spotGap + COURT_AT, 13), scale: 1 }),
  solid: [],
};
export const courtNear = (z: number) => courts.at(Math.round((z - COURT_AT) / courts.gap));

/**
 * A game and everything that belongs to it, also the place from where the camera looks at it. An oval: `inland` and
 * `z` are its middle, `wide` and `long` how far it goes from there, up the beach and along the coast.
 */
export interface Stage { inland: number; z: number; wide: number; long: number }
function stageNear(z: number): Stage {
  const [yoga, boules, rings, ball, chess] = [classNear(z).z, pitchNear(z).z, ringsNear(z).z, courtNear(z).z, chessNear(z).z];
  const all: Stage[] = [
    { inland: 19, z: yoga, wide: 10.5, long: 9 },
    { inland: 16, z: boules + 1.5, wide: 7, long: 11.5 },
    { inland: 16, z: rings - 1, wide: 7, long: 8 },
    { inland: 14.5, z: ball, wide: 8.5, long: 9.5 },
    { inland: 16, z: chess, wide: 5.5, long: 5 },
  ];
  return all.reduce((a, b) => (Math.abs(b.z - z) - b.long < Math.abs(a.z - z) - a.long ? b : a));
}

/** Metres along the coast to the edge of the nearest game. */
export const toFun = (z: number) => {
  const stage = stageNear(z);
  return Math.abs(z - stage.z) - stage.long;
};
/** Sand that somebody keeps clean. */
export const isSwept = (inland: number, z: number) => inland > 9.5 && toFun(z) < 0;

/** Is this in the middle of a game, or closer to it than `room` metres? */
export const onStage = (inland: number, z: number, room = 0) => {
  const s = stageNear(z);
  return Math.hypot((inland - s.inland) / (s.wide + room), (z - s.z) / (s.long + room)) < 1;
};

/** Move somebody who got into a game by accident a little towards its edge. */
export function clearStage(place: { x: number; z: number }, step: number) {
  if (!onStage(place.x, place.z)) return;
  const s = stageNear(place.z);
  const [dx, dz] = [place.x - s.inland || 0.01, place.z - s.z];
  const d = Math.hypot(dx, dz);
  place.x += (dx / d) * step;
  place.z += (dz / d) * step;
}

/**
 * The way to walk from one place to another without crossing a game, as a direction [inland, along the coast].
 *
 * Seen from outside, an oval covers a slice of the view. If the goal is behind that slice, walk along its edge.
 * That is easy for a circle: stretch the world until the oval is one, and the edge is asin(radius / distance)
 * to either side of the middle.
 */
export function wayRound(x: number, z: number, goX: number, goZ: number): [number, number] {
  const straight: [number, number] = [goX - x, goZ - z];
  const s = stageNear(z);
  const room = 0.7;
  const [wide, long] = [s.wide + room, s.long + room];
  const [gx, gz] = [straight[0] / wide, straight[1] / long]; // to the goal
  const [mx, mz] = [(s.inland - x) / wide, (s.z - z) / long]; // to the middle of the game
  const far = Math.hypot(mx, mz);
  const along = (gx * mx + gz * mz) / Math.max(0.001, Math.hypot(gx, gz)); // how far to where we pass closest
  if (far <= 0.98 || along <= 0 || along > Math.hypot(gx, gz) + 0.3 || Math.sqrt(Math.max(0, far * far - along * along)) >= 1) return straight;
  const edge = Math.asin(Math.min(1, 1 / far));
  const middle = Math.atan2(mx, mz);
  // Round the side where the goal is. In front of the ball game there may be too little dry sand: then behind it.
  const off = Math.atan2(gx, gz) - middle;
  let side = Math.sin(off) >= 0 ? 1 : -1;
  const seaSide = mz > 0 ? -1 : 1;
  if (side === seaSide && s.inland - wide < 5) side = -seaSide;
  const angle = middle + side * edge;
  return [Math.sin(angle) * wide, Math.cos(angle) * long];
}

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
  at: (id) => {
    const z = id * 190 + 60;
    return { inland: 20, z: toShack(z) < 14 ? z + 28 : z, scale: 1 }; // not on top of the shack
  },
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

/** Surfers between two sessions, next to their boards. Every second one is a friend of the one before, and not always there. */
export const surfers: PropRow = {
  gap: 13,
  at: (id) => {
    const first = Math.floor(id / 2);
    const friend = id - first * 2;
    const z = first * 26 + hash(first * 6.1) * 14 + friend * 3.4;
    const here = hash(first * 5.3) < (friend ? 0.45 : 0.75) && free(first * 26 + hash(first * 6.1) * 14);
    return { inland: lerp(10, 19, hash(first * 9.7)) + friend * 0.4, z, scale: here ? 1 : NOBODY };
  },
  solid: [[0.1, -0.6, 1]], // surfer and board in one, and room to walk between two friends: nobody gets stuck there
};
/** Metres along the coast from a surfer to the middle of their board. */
export const BOARD_BESIDE = -1.25;

const ROWS = [palms, umbrellas, towers, shacks, classes, pitches, ringPlaces, chessTables, sunbathers, sitters, surfers];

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
