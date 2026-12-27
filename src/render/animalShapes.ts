import * as THREE from 'three';
import { along, fin, joined, moved, skin, type Skin } from './loft';

/**
 * The bodies of everything that swims. All of them look along +Z. Their skins are
 * painted by tools/make_sea.py: change a shape here and the paint may need to move too.
 */
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
type Uv = [number, number];

/** A closed ring round the body: `x`, `y` are its half width and height, `at` its middle. */
function ring(points: number, z: number, bottom: number, top: number, half: number, boxy = 1) {
  return Array.from({ length: points + 1 }, (_, i) => {
    const a = ((i % points) / points) * Math.PI * 2; // 0 = top
    const s = Math.sin(a);
    const x = Math.sign(s) * Math.abs(s) ** boxy * half;
    return new THREE.Vector3(x, (top + bottom) / 2 + Math.cos(a) * (top - bottom) / 2, z);
  });
}

// ----------------------------------------------------------------------- fish

interface FishKind {
  /** From tail to nose: [z, top, bottom, half width]. The whole fish is 1 long. */
  body: number[][];
  /** Flat fins as outlines, [z, y] each. */
  fins: [number, number][][];
}

/** In the order of KINDS in game/sealife.ts, and of the paintings in fish.webp. */
const FISH: FishKind[] = [
  { // yellow, tall as a plate, with a little snout
    body: [[-0.34, 0.03, -0.03, 0.012], [-0.27, 0.05, -0.05, 0.02], [-0.18, 0.14, -0.135, 0.04], [-0.02, 0.222, -0.215, 0.066], [0.14, 0.215, -0.2, 0.076], [0.27, 0.16, -0.135, 0.066], [0.37, 0.098, -0.074, 0.05], [0.445, 0.042, -0.044, 0.03], [0.49, 0.006, -0.03, 0.014], [0.5, -0.004, -0.022, 0.006]],
    fins: [
      [[-0.3, 0.03], [-0.42, 0.13], [-0.49, 0.2], [-0.44, 0.06], [-0.43, 0], [-0.44, -0.06], [-0.49, -0.2], [-0.42, -0.13], [-0.3, -0.03]],
      [[0.26, 0.15], [0.17, 0.27], [-0.02, 0.325], [-0.2, 0.31], [-0.29, 0.2], [-0.25, 0.05], [0, 0.15]],
      [[0.12, -0.19], [0, -0.3], [-0.18, -0.305], [-0.28, -0.2], [-0.25, -0.05], [0, -0.15]],
    ],
  },
  { // cream, black bands, orange behind: a high back and a steep forehead
    body: [[-0.35, 0.04, -0.04, 0.014], [-0.28, 0.06, -0.06, 0.024], [-0.17, 0.15, -0.15, 0.048], [0, 0.205, -0.195, 0.07], [0.15, 0.2, -0.17, 0.078], [0.28, 0.145, -0.11, 0.066], [0.37, 0.085, -0.07, 0.048], [0.45, 0.018, -0.04, 0.02], [0.5, -0.004, -0.024, 0.004]],
    fins: [
      [[-0.31, 0.04], [-0.42, 0.115], [-0.48, 0.12], [-0.465, 0], [-0.48, -0.12], [-0.42, -0.115], [-0.31, -0.04]],
      [[0.22, 0.17], [0.13, 0.29], [0.02, 0.275], [-0.1, 0.3], [-0.24, 0.27], [-0.3, 0.13], [-0.27, 0.05], [0, 0.14]],
      [[0.06, -0.18], [-0.04, -0.27], [-0.16, -0.285], [-0.27, -0.18], [-0.27, -0.05], [-0.05, -0.12]],
      [[0.17, -0.15], [0.09, -0.29], [0.05, -0.17]],
    ],
  },
  { // blue, an oval with a yellow tail
    body: [[-0.35, 0.035, -0.035, 0.014], [-0.28, 0.05, -0.05, 0.022], [-0.17, 0.115, -0.11, 0.045], [0, 0.17, -0.165, 0.07], [0.16, 0.172, -0.158, 0.078], [0.3, 0.13, -0.105, 0.066], [0.41, 0.075, -0.06, 0.046], [0.47, 0.035, -0.04, 0.026], [0.5, 0.0, -0.015, 0.006]],
    fins: [
      [[-0.31, 0.035], [-0.4, 0.1], [-0.5, 0.165], [-0.455, 0.05], [-0.445, 0], [-0.455, -0.05], [-0.5, -0.165], [-0.4, -0.1], [-0.31, -0.035]],
      [[0.27, 0.13], [0.16, 0.215], [-0.05, 0.23], [-0.2, 0.2], [-0.28, 0.125], [-0.26, 0.05], [0, 0.12]],
      [[0.08, -0.15], [-0.05, -0.215], [-0.2, -0.19], [-0.28, -0.12], [-0.26, -0.05], [0, -0.12]],
    ],
  },
  { // the big parrotfish, stout, with a blunt face
    body: [[-0.36, 0.055, -0.055, 0.022], [-0.28, 0.065, -0.065, 0.034], [-0.16, 0.115, -0.11, 0.06], [0.02, 0.152, -0.15, 0.085], [0.2, 0.152, -0.145, 0.092], [0.33, 0.125, -0.11, 0.08], [0.42, 0.083, -0.075, 0.058], [0.47, 0.045, -0.045, 0.036], [0.5, 0.012, -0.018, 0.012]],
    fins: [
      [[-0.32, 0.05], [-0.42, 0.12], [-0.5, 0.15], [-0.465, 0.05], [-0.46, 0], [-0.465, -0.05], [-0.5, -0.15], [-0.42, -0.12], [-0.32, -0.05]],
      [[0.22, 0.14], [0.16, 0.205], [0, 0.21], [-0.18, 0.195], [-0.28, 0.13], [-0.27, 0.06], [0, 0.11]],
      [[0.02, -0.14], [-0.06, -0.2], [-0.2, -0.18], [-0.28, -0.11], [-0.27, -0.06], [-0.1, -0.1]],
      [[0.19, -0.13], [0.08, -0.21], [0.07, -0.13]],
    ],
  },
  { // silver, a torpedo with a deep fork in its tail
    body: [[-0.37, 0.013, -0.013, 0.012], [-0.3, 0.025, -0.027, 0.018], [-0.17, 0.06, -0.066, 0.036], [0, 0.085, -0.094, 0.052], [0.17, 0.086, -0.092, 0.056], [0.32, 0.066, -0.068, 0.046], [0.42, 0.04, -0.042, 0.032], [0.48, 0.014, -0.02, 0.014], [0.5, 0.0, -0.006, 0.003]],
    fins: [
      [[-0.33, 0.015], [-0.4, 0.07], [-0.5, 0.15], [-0.42, 0.03], [-0.405, 0], [-0.42, -0.03], [-0.5, -0.15], [-0.4, -0.07], [-0.33, -0.015]],
      [[0.1, 0.08], [0.03, 0.135], [0, 0.08]],
      [[-0.02, 0.075], [-0.07, 0.11], [-0.28, 0.035], [-0.26, 0.02]],
      [[-0.06, -0.08], [-0.1, -0.115], [-0.28, -0.038], [-0.26, -0.02]],
    ],
  },
];

export const FISH_KINDS = FISH.length;

/** A fish 1 m long, painted from the side. */
export function makeFish(kind: number) {
  const { body, fins } = FISH[kind];
  const uv = (z: number, y: number): Uv => [z + 0.5, 1 - (kind + 0.5 - y / 0.75) / FISH.length];
  const sides = 6;
  const rows = along(body, 9);
  const rings = rows.map(([z, top, bottom, half]) => ring(sides, z, bottom, top, half, 1.25)); // sharp along the back and the belly
  const parts = [skin(rings, (_r, _i, at) => uv(at.z, at.y))];
  for (const outline of fins) parts.push(flat(outline.map(([z, y]) => new THREE.Vector3(0, y, z)), uv));
  // Side fins, held out a little.
  const { x, y } = { x: Math.max(...body.map((b) => b[3])), y: body[4][2] * 0.3 };
  for (const side of [-1, 1]) {
    const paddle = [[0.19, 0.012], [0.12, 0.035], [0.045, 0.02], [0.05, -0.035], [0.12, -0.02]]
      .map(([z, up]) => new THREE.Vector3(side * (x * 0.85 + (0.19 - z) * 0.45), y + up, z));
    parts.push(flat(paddle, (z, up) => uv(z, up * 0.4)));
  }
  return joined(parts);
}

/** A thin flat shape. Its outline runs smoothly through the given corners. */
function flat(corners: THREE.Vector3[], uv: (z: number, y: number) => Uv): Skin {
  const outline = new THREE.CatmullRomCurve3(corners, true, 'centripetal').getPoints(corners.length * 2).slice(0, -1);
  const [a, b, c] = corners;
  const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  const triangles = THREE.ShapeUtils.triangulateShape(outline.map((p) => new THREE.Vector2(p.z, p.y)), []);
  // All of them have to face the way the normal says.
  const [p, q, r] = triangles[0].map((i) => outline[i].clone());
  const flipped = q.sub(p).cross(r.sub(p)).dot(normal) < 0;
  return {
    positions: outline.flatMap((at) => at.toArray()),
    normals: outline.flatMap(() => normal.toArray()),
    uvs: outline.flatMap((at) => uv(at.z, at.y)),
    index: triangles.flatMap(([i, j, k]) => (flipped ? [i, k, j] : [i, j, k])),
  };
}

// --------------------------------------------------------------------- turtle

/** Which part of the turtle a corner belongs to: the shader moves them apart. */
export const LIMB = { body: 0, front: 1, rear: 2, head: 3 };
/** Where the limbs turn. Mirrored for the other side. */
export const SHOULDER = new THREE.Vector3(0.27, -0.045, 0.34);
export const HIP = new THREE.Vector3(0.2, -0.05, -0.4);

type Limb = Skin & { limb: number; side: number; reach: (corner: number) => number };

/** Its shell is about 1 m long. */
export function makeTurtle() {
  const still = (part: Skin, limb = LIMB.body): Limb => ({ ...part, limb, side: 0, reach: () => 0 });
  const parts: Limb[] = [still(carapace()), still(plastron()), still(head(), LIMB.head), still(tail())];
  const mirror = new THREE.Matrix4().makeScale(-1, 1, 1);
  for (const [make, limb, root, span] of [[frontFlipper, LIMB.front, SHOULDER.x, 0.86], [rearFlipper, LIMB.rear, HIP.x, 0.24]] as const) {
    const right = make();
    for (const side of [1, -1]) {
      const part = side > 0 ? right : moved(right, mirror);
      parts.push({ ...part, limb, side, reach: (i) => THREE.MathUtils.clamp((Math.abs(part.positions[i * 3]) - root) / span, 0, 1) });
    }
  }
  return joined(parts, [{ name: 'aLimb', size: 3, of: (p, i) => [p.limb, p.side, p.reach(i)] }]);
}

/** The outline of the shell from above: broad at the shoulders, a blunt point behind. `a` = 0 at the front. */
function outline(a: number, r: number): [number, number] {
  const z = Math.cos(a);
  const wide = 0.415 * (1 + 0.1 * z - 0.05 * z * z);
  return [Math.sin(a) * wide * r, (z > 0 ? 0.47 * z : 0.54 * z) * r];
}

function carapace() {
  const RINGS = [0, 0.16, 0.32, 0.48, 0.62, 0.74, 0.84, 0.92, 0.975, 1, 0.985];
  const height = (r: number) => 0.225 * Math.max(0, 1 - r ** 2.3) ** 0.72;
  const rings = RINGS.map((r, k) => Array.from({ length: 33 }, (_, i) => {
    const a = ((i % 32) / 32) * Math.PI * 2;
    const [x, z] = outline(a, r);
    const under = k === RINGS.length - 1;
    // A soft keel down the middle, and the rim turned up a little.
    const keel = 0.012 * Math.exp(-((x / 0.05) ** 2)) * (1 - r);
    return new THREE.Vector3(x, height(r) + keel + 0.012 * r ** 8 - (under ? 0.028 : 0), z);
  }));
  return skin(rings, (k, i) => {
    const a = (i / 32) * Math.PI * 2;
    const r = Math.min(1, RINGS[k]) * 0.985;
    return [(0.5 + 0.5 * r * Math.sin(a)) * 0.5, 0.5 + 0.5 * r * Math.cos(a)];
  });
}

function plastron() {
  const RINGS = [0.985, 0.9, 0.72, 0.4, 0];
  const rings = RINGS.map((r) => Array.from({ length: 25 }, (_, i) => {
    const [x, z] = outline(((i % 24) / 24) * Math.PI * 2, r);
    return new THREE.Vector3(x, -0.02 - 0.075 * Math.max(0, 1 - r ** 3) ** 0.6, z);
  }));
  return skin(rings, (_r, _i, at) => [0.505 + 0.24 * (at.x / 0.9 + 0.5), 0.01 + 0.48 * (at.z / 1.1 + 0.5)]);
}

/** Neck and head in one, with a rounded beak. */
function head() {
  const rows = along([
    [0.34, 0.075, -0.075, 0.12], [0.44, 0.075, -0.07, 0.092], [0.52, 0.082, -0.062, 0.08], [0.58, 0.1, -0.06, 0.086],
    [0.64, 0.112, -0.058, 0.092], [0.7, 0.108, -0.054, 0.085], [0.755, 0.086, -0.048, 0.066], [0.79, 0.054, -0.04, 0.044], [0.812, 0.008, -0.028, 0.016],
  ], 14);
  const rings = rows.map(([z, top, bottom, half]) => ring(14, z, bottom, top, half, 0.9));
  // Painted from the side: the head fills the last part of the picture, the neck borrows its first bit.
  return skin(rings, (_r, _i, at) => {
    const u = THREE.MathUtils.clamp((at.z - 0.5) / 0.315, 0.02, 0.985);
    const v = THREE.MathUtils.clamp((at.y + 0.085) / 0.22, 0.02, 0.98);
    return [0.75 + 0.25 * u, 0.5 + 0.5 * v];
  });
}

function tail() {
  const rings = [[-0.48, 0.035], [-0.56, 0.022], [-0.63, 0.002]].map(([z, r]) => ring(6, z, -0.03 - r, -0.03 + r, r));
  return skin(rings, (_r, i, at) => [0.8 + 0.02 * i, 0.1 + at.z * 0.1]);
}

const flipperSkin = (t: number, back: number): Uv => [0.5 + 0.245 * back + 0.002, 0.505 + 0.49 * t];

/** Long and curved like a scythe. Lies stretched out sideways, the shader does the rest. */
function frontFlipper() {
  const stations: [x: number, z: number, long: number, thick: number][] = [
    [0.2, 0.46, 0.2, 0.09], [0.32, 0.47, 0.2, 0.08], [0.46, 0.475, 0.205, 0.062], [0.6, 0.45, 0.215, 0.046], [0.74, 0.385, 0.2, 0.034],
    [0.87, 0.28, 0.165, 0.025], [0.98, 0.16, 0.115, 0.018], [1.06, 0.05, 0.06, 0.012], [1.1, -0.02, 0.012, 0.004],
  ];
  return fin(stations.map(([x, z, long, thick]) => ({ front: [x, -0.045, z], long, thick })), UP, flipperSkin);
}

function rearFlipper() {
  const stations: [x: number, z: number, long: number, thick: number][] = [
    [0.12, -0.3, 0.16, 0.07], [0.22, -0.37, 0.16, 0.05], [0.31, -0.47, 0.17, 0.032], [0.385, -0.59, 0.14, 0.018], [0.42, -0.71, 0.03, 0.006],
  ];
  return fin(stations.map(([x, z, long, thick]) => ({ front: [x, -0.05, z], long, thick })), UP, flipperSkin);
}

// -------------------------------------------------------------------- dolphin

/** A bottlenose dolphin, 1 m from the notch in its tail to the tip of its beak. */
export function makeDolphin() {
  const rows = along([
    [-0.495, 0.01, -0.012, 0.007], [-0.44, 0.022, -0.022, 0.011], [-0.36, 0.036, -0.034, 0.017], [-0.26, 0.056, -0.05, 0.031], [-0.14, 0.078, -0.074, 0.054],
    [-0.02, 0.094, -0.096, 0.077], [0.08, 0.099, -0.107, 0.088], [0.18, 0.096, -0.106, 0.088], [0.26, 0.087, -0.096, 0.08], [0.32, 0.079, -0.083, 0.069],
    [0.365, 0.071, -0.07, 0.058], [0.395, 0.06, -0.06, 0.047], [0.414, 0.042, -0.053, 0.037], [0.426, 0.018, -0.049, 0.029], [0.444, 0.005, -0.045, 0.0235],
    [0.468, 0, -0.041, 0.0195], [0.488, -0.007, -0.036, 0.0145], [0.5, -0.02, -0.024, 0.003],
  ], 46);
  const POINTS = 18;
  const rings = rows.map(([z, top, bottom, half]) => ring(POINTS, z, bottom, top, half, 0.95));
  const body = skin(rings, (_r, i, at) => {
    const round = i / POINTS; // 0 back, 0.5 belly, 1 back again
    return [at.z + 0.5, 1 - (round < 0.5 ? round : 1 - round) * 2];
  });
  const grey = (t: number, _back: number, at: THREE.Vector3): Uv => [THREE.MathUtils.clamp(at.z + 0.5, 0.3, 0.7), 0.94 - 0.03 * t];
  const back = fin([
    { front: [0, 0.07, 0.075], long: 0.17, thick: 0.03 }, { front: [0, 0.098, 0.035], long: 0.125, thick: 0.022 }, { front: [0, 0.13, -0.005], long: 0.092, thick: 0.016 },
    { front: [0, 0.16, -0.045], long: 0.062, thick: 0.011 }, { front: [0, 0.181, -0.08], long: 0.036, thick: 0.007 }, { front: [0, 0.19, -0.108], long: 0.012, thick: 0.003 },
  ], RIGHT, grey);
  const parts = [body, back];
  const mirror = new THREE.Matrix4().makeScale(-1, 1, 1);
  const flipper = fin([
    { front: [0.055, -0.058, 0.215], long: 0.075, thick: 0.022 }, { front: [0.095, -0.082, 0.2], long: 0.072, thick: 0.017 }, { front: [0.13, -0.105, 0.17], long: 0.062, thick: 0.012 },
    { front: [0.156, -0.122, 0.13], long: 0.044, thick: 0.008 }, { front: [0.17, -0.132, 0.092], long: 0.014, thick: 0.003 },
  ], UP, grey);
  const fluke = fin([
    { front: [0, 0, -0.43], long: 0.07, thick: 0.02 }, { front: [0.035, 0, -0.442], long: 0.075, thick: 0.015 }, { front: [0.075, 0, -0.468], long: 0.062, thick: 0.01 },
    { front: [0.11, 0, -0.5], long: 0.04, thick: 0.007 }, { front: [0.135, 0, -0.532], long: 0.012, thick: 0.003 },
  ], UP, grey);
  for (const part of [flipper, fluke]) parts.push(part, moved(part, mirror));
  return joined(parts);
}
