import * as THREE from 'three';
import { hash, lerp, smoothstep } from '../utils/math';
import { joined, skin, type Skin } from './loft';

/** Rocks and corals, each about 1 m in every direction and standing on y = 0. See tools/make_sea.py for their paint. */

// ---------------------------------------------------------------------- rocks

/** Smooth random bumps in space, 0..1. */
function bumps(x: number, y: number, z: number) {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  const [u, v, w] = [ease(x - i), ease(y - j), ease(z - k)];
  const at = (a: number, b: number, c: number) => hash((i + a) * 17.3 + (j + b) * 59.1 + (k + c) * 131.7);
  const row = (b: number, c: number) => lerp(at(0, b, c), at(1, b, c), u);
  return lerp(lerp(row(0, 0), row(1, 0), v), lerp(row(0, 1), row(1, 1), v), w);
}

interface RockKind {
  detail: [fine: number, coarse: number]; // 20 * (detail + 1)² triangles
  lumps: number; // how deep the big lumps go
  shelves: number; // how strongly it is cut into ledges
  waist: number; // how much the sea has eaten away near its foot
}
const ROCKS: RockKind[] = [
  { detail: [6, 3], lumps: 0.75, shelves: 0.05, waist: 0.2 }, // a big round head
  { detail: [6, 3], lumps: 0.6, shelves: 0.16, waist: 0.28 }, // ledges over dark overhangs
  { detail: [5, 2], lumps: 1, shelves: 0.08, waist: 0.1 }, // rugged
  { detail: [2, 1], lumps: 0.6, shelves: 0, waist: 0 }, // a boulder
];
export const ROCK_KINDS = ROCKS.length;
export const BOULDER = 3;

/** `fine`: seen from close by. From afar a few triangles will do, and it saves an awful lot of them. */
export function makeRock(kind: number, fine: boolean) {
  const { detail, lumps, shelves, waist } = ROCKS[kind];
  const ball = new THREE.IcosahedronGeometry(1, detail[fine ? 0 : 1]).attributes.position;
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const known = new Map<string, number>(); // corners that several triangles share
  const p = new THREE.Vector3();
  const seed = kind * 31.7;
  for (let i = 0; i < ball.count; i++) {
    p.fromBufferAttribute(ball, i);
    const name = p.toArray().map((v) => Math.round(v * 1e4)).join();
    let id = known.get(name);
    if (id === undefined) {
      id = known.size;
      known.set(name, id);
      const big = bumps(p.x * 1.5 + seed, p.y * 1.5 + seed, p.z * 1.5) - 0.5;
      const mid = Math.abs(bumps(p.x * 3.4 + seed, p.y * 3.4, p.z * 3.4 + seed) - 0.5) * 2; // valleys with sharp ridges between
      const small = bumps(p.x * 8 + seed, p.y * 8, p.z * 8) - 0.5;
      const dent = big * lumps + (mid - 0.45) * lumps * 0.3 + small * 0.09;
      const foot = waist * Math.exp(-(((p.y + 0.25) / 0.22) ** 2));
      const shelf = shelves * Math.sin(p.y * 11 + big * 7);
      const r = 0.92 + dent - foot + shelf * (1 - Math.abs(p.y));
      // Dark in every hollow and towards the foot: hardly any light gets there.
      const open = smoothstep(-0.42, 0.3, dent - foot + shelf) * 0.6 + 0.4;
      const light = open * lerp(0.35, 1, smoothstep(-0.35, 0.55, p.y));
      colors.push(light, light, light);
      positions.push(p.x * r, (p.y * (0.92 + dent * 0.75) + 0.3) * 0.85, p.z * r);
    }
    index.push(id);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// --------------------------------------------------------------------- corals

/** Where each painting is in coral.webp: [left, bottom, width, height]. */
const CELLS = { brain: [0, 0.5, 0.5, 0.5], star: [0.5, 0.5, 0.5, 0.5], fan: [0, 0, 0.5, 0.5], branching: [0.5, 0, 0.25, 0.5], weed: [0.75, 0, 0.25, 0.5] };
type Cell = keyof typeof CELLS;
const paint = (cell: Cell, u: number, v: number): [number, number] => {
  const [x, y, w, h] = CELLS[cell];
  const inside = (t: number) => 0.015 + 0.97 * THREE.MathUtils.clamp(t, 0, 1); // keep off the neighbours
  return [x + w * inside(u), y + h * inside(v)];
};

/** Part of a coral. `light` per corner: dark inside the bush, pale at the growing tips. `sway`: how far it gives way to the water. */
type Growth = Skin & { light: (at: THREE.Vector3) => number; sway: (at: THREE.Vector3) => number };
const stiff = () => 0;

const finish = (parts: Growth[]) => {
  const at = new THREE.Vector3();
  const corner = (p: Growth, i: number) => at.fromArray(p.positions, i * 3);
  return joined(parts, [
    { name: 'color', size: 3, of: (p, i) => Array<number>(3).fill(p.light(corner(p, i))) },
    { name: 'aSway', size: 1, of: (p, i) => [p.sway(corner(p, i))] },
  ]);
};

/** A round, lumpy dome. */
function dome(cell: Cell, x: number, z: number, radius: number, height: number, points: number, steps: number, seed: number): Growth {
  const rings = Array.from({ length: steps + 1 }, (_, r) => {
    const down = (r / steps) * 1.85; // a bit past the widest place, so it tucks in underneath
    return Array.from({ length: points + 1 }, (_, i) => {
      const a = ((i % points) / points) * Math.PI * 2;
      const lump = 1 + 0.16 * (bumps(Math.cos(a) * 1.6 + seed, down * 2, Math.sin(a) * 1.6 + seed) - 0.5) * 2;
      const out = Math.sin(down) * radius * lump;
      return new THREE.Vector3(x + Math.cos(a) * out, (Math.cos(down) + 0.28) * height * 0.78 * lump, z + Math.sin(a) * out);
    });
  });
  return {
    ...skin(rings, (r, i) => {
      const [a, out] = [(i / points) * Math.PI * 2, (r / steps) * 0.5];
      return paint(cell, 0.5 + Math.cos(a) * out, 0.5 + Math.sin(a) * out);
    }),
    light: (at) => lerp(0.4, 1, smoothstep(0, height * 0.6, at.y)), sway: stiff,
  };
}

/** One bare branch, thinner towards its tip. */
function branch(from: THREE.Vector3, to: THREE.Vector3, thick: number, sides: number, seed: number, reach: number): Growth {
  const way = to.clone().sub(from);
  const x = new THREE.Vector3(way.y, -way.x, 0.01).normalize();
  const y = x.clone().cross(way).normalize();
  const cuts = sides > 3 ? [0, 0.5, 0.93, 1] : [0, 1];
  const rings = cuts.map((t) => {
    const middle = from.clone().addScaledVector(way, t);
    middle.y += Math.sin(t * Math.PI) * 0.03;
    const r = thick * (t < 0.95 ? 1 - t * 0.5 : 0.05);
    return Array.from({ length: sides + 1 }, (_, i) => {
      const a = ((i % sides) / sides) * Math.PI * 2;
      return middle.clone().addScaledVector(x, Math.cos(a) * r).addScaledVector(y, Math.sin(a) * r);
    });
  });
  return {
    ...skin(rings, (r, i) => paint('branching', hash(seed) * 0.4 + (i / sides) * 0.6, hash(seed * 3) * 0.4 + (r / (cuts.length - 1)) * 0.5)),
    light: (at) => lerp(0.35, 1.5, smoothstep(0.1, 1, at.length() / reach)), sway: stiff,
  };
}

/** A bush of them, forking once. `spread` 0 = straight up, 1 = flat. */
function bush(fine: boolean, stems: number, forks: number, spread: number, thick: number, seed: number, tall = 1): Growth[] {
  const parts: Growth[] = [];
  for (let i = 0; i < stems; i++) {
    const a = i * 2.4 + hash(seed + i) * 0.7;
    const lean = spread * Math.sqrt((i + 0.6) / stems);
    const way = new THREE.Vector3(Math.cos(a) * lean, 1.05 - lean * 0.75, Math.sin(a) * lean).normalize();
    const root = new THREE.Vector3(way.x * 0.12, 0, way.z * 0.12);
    const length = (0.5 + 0.2 * hash(seed + i * 3)) * tall;
    const knee = root.clone().addScaledVector(way, length);
    parts.push(branch(root, knee, thick, fine ? 4 : 3, seed + i, 1));
    for (let f = 0; f < forks; f++) {
      const b = a + f * 2.2 + hash(seed + i * 7 + f);
      const start = root.clone().addScaledVector(way, length * (0.45 + 0.42 * (f / Math.max(1, forks - 1))));
      const end = start.clone().addScaledVector(way, 0.24 * tall).add(new THREE.Vector3(Math.cos(b) * 0.25, 0.17 * tall, Math.sin(b) * 0.25));
      parts.push(branch(start, end, thick * 0.75, 3, seed + i * 5 + f, 1));
    }
  }
  return parts;
}

/** A table: a flat lacy plate on one short leg. */
function table(fine: boolean, seed: number): Growth[] {
  const POINTS = fine ? 16 : 10;
  const rim = (a: number) => 1 + 0.25 * (bumps(Math.cos(a) * 2 + seed, seed, Math.sin(a) * 2) - 0.5) + 0.05 * Math.sin(a * 9 + seed);
  const profile = fine
    ? [[0, 0.5], [0.5, 0.525], [0.93, 0.585], [1, 0.575], [0.9, 0.53], [0.4, 0.44], [0.14, 0.25], [0.2, -0.05]]
    : [[0, 0.5], [0.95, 0.585], [0.9, 0.53], [0.15, 0.32], [0.2, -0.05]];
  const rings = profile.map(([r, y], k) => Array.from({ length: POINTS + 1 }, (_, i) => {
    const a = ((i % POINTS) / POINTS) * Math.PI * 2;
    const out = r * (r > 0.3 ? rim(a) : 1);
    const wave = r > 0.3 && k < profile.length - 4 ? 0.05 * (bumps(Math.cos(a) * r * 4, seed, Math.sin(a) * r * 4) - 0.5) : 0;
    return new THREE.Vector3(Math.cos(a) * out, y + wave, Math.sin(a) * out);
  }));
  const plate = skin(rings, (_r, _i, at) => paint('star', 0.5 + at.x * 0.42, 0.5 + at.z * 0.42));
  const parts: Growth[] = [{ ...plate, light: (at) => at.y < 0.48 ? 0.3 : lerp(0.75, 1.25, smoothstep(0.55, 1, Math.hypot(at.x, at.z))), sway: stiff }];
  // A few short fingers standing on it, or it would look like a real table.
  for (let i = 0; fine && i < 9; i++) {
    const [a, r] = [i * 2.4, Math.sqrt((i + 0.5) / 9) * 0.86];
    const from = new THREE.Vector3(Math.cos(a) * r, 0.5 + r * 0.06, Math.sin(a) * r);
    parts.push({ ...branch(from, from.clone().add(new THREE.Vector3(Math.cos(a) * 0.05, 0.11, Math.sin(a) * 0.05)), 0.045, 3, i + seed, 1), light: (at) => lerp(0.8, 1.35, smoothstep(0.52, 0.66, at.y)) });
  }
  return parts;
}

/** A flat fan, a little curved, standing across the current. */
function fan(fine: boolean, turn: number, size: number, x: number): Growth {
  const N = fine ? 4 : 2;
  const rings = Array.from({ length: N + 1 }, (_, r) => Array.from({ length: N + 1 }, (_, i) => {
    const [u, v] = [i / N - 0.5, r / N];
    const p = new THREE.Vector3(u * size, v * size * 0.95 - 0.04, (u * u * 0.5 + v * v * 0.12) * size);
    return p.applyAxisAngle(new THREE.Vector3(0, 1, 0), turn).add(new THREE.Vector3(x, 0, 0));
  }));
  return { ...skin(rings, (r, i) => paint('fan', i / N, r / N)), light: (at) => lerp(0.6, 1.1, at.y / size), sway: (at) => (at.y / size) ** 2 * 0.35 };
}

/** One long leaf, curving over at the top. */
function leaf(fine: boolean, angle: number, length: number, lean: number, wide: number): Growth {
  const N = fine ? 6 : 2;
  const way = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
  const flat = new THREE.Vector3(-way.z, 0, way.x);
  const rings = Array.from({ length: N + 1 }, (_, r) => {
    const t = r / N;
    const middle = way.clone().multiplyScalar(0.06 + lean * t * t * length).add(new THREE.Vector3(0, (t - lean * 0.35 * t * t) * length, 0));
    return [-1, 1].map((s) => middle.clone().addScaledVector(flat, s * wide / 2));
  });
  return { ...skin(rings, (r, i) => paint('weed', i, r / N)), light: (at) => lerp(0.45, 1.15, at.y), sway: (at) => Math.max(0, at.y) ** 1.6 };
}

/** Sponges like a bunch of chimneys. */
function tubes(fine: boolean, seed: number): Growth[] {
  const POINTS = fine ? 8 : 4;
  return Array.from({ length: fine ? 6 : 5 }, (_, k) => {
    const a = k * 2.1 + hash(seed + k);
    const [x, z, tall, r] = [Math.cos(a) * (k ? 0.24 : 0), Math.sin(a) * (k ? 0.24 : 0), 0.45 + 0.5 * hash(seed + k * 5), 0.1 + 0.035 * hash(seed + k * 9)];
    const profile = fine ? [[1.05, 0], [0.8, 0.12], [0.95, 0.6], [1.15, 0.94], [1.1, 1], [0.8, 0.98], [0.6, 0.6]] : [[0.9, 0], [1.1, 1], [0.5, 0.8]];
    const rings = profile.map(([wide, up]) => Array.from({ length: POINTS + 1 }, (_, i) => {
      const b = ((i % POINTS) / POINTS) * Math.PI * 2;
      return new THREE.Vector3(x * (1 + up * 0.7) + Math.cos(b) * r * wide, up * tall - 0.03, z * (1 + up * 0.7) + Math.sin(b) * r * wide);
    }));
    const part = skin(rings, (ringAt, i) => paint('branching', i / POINTS, ringAt / profile.length));
    return { ...part, light: (at) => lerp(0.5, 1.1, smoothstep(0, 0.4, at.y)), sway: stiff };
  });
}

export interface CoralKind {
  /** `fine`: for close by. */
  geometry: (fine: boolean) => THREE.BufferGeometry;
  /** Metres. */
  size: [number, number];
  /** Out of all corals, about this many. */
  share: number;
  /** Which colours it comes in. Quiet ones first; the last one in each list is the rare bright one. */
  colors: string[];
  /** Does it also grow on the flat bottom? */
  sand?: boolean;
  /** 0 = grows straight up, 1 = away from the rock. */
  follows: number;
}

export const CORALS: CoralKind[] = [
  { geometry: (fine) => finish([dome('brain', 0, 0, 0.62, 0.62, fine ? 15 : 8, fine ? 6 : 3, 3)]), size: [0.7, 2], share: 2.4, colors: ['#c4b478', '#a9ab6c', '#c79a68', '#a3a868'], follows: 0.7, sand: true },
  { geometry: (fine) => finish([[0, 0, 0.42, 0.75], [0.42, 0.12, 0.34, 0.52], [-0.3, 0.34, 0.33, 0.55], [-0.32, -0.3, 0.36, 0.45], [0.2, -0.42, 0.3, 0.42]].map(([x, z, r, h], i) => dome('star', x, z, r, h, fine ? 8 : 5, fine ? 3 : 2, i * 3.1))),
    size: [0.9, 2.4], share: 2.4, colors: ['#c9ad6d', '#a8a878', '#b89a86', '#94809f'], follows: 0.5, sand: true },
  { geometry: (fine) => finish(bush(fine, 7, fine ? 2 : 1, 1.05, fine ? 0.055 : 0.075, 11)), size: [0.9, 1.9], share: 2, colors: ['#cdb089', '#b9a27c', '#d8c79a', '#8a9cc4'], follows: 0.4, sand: true },
  { geometry: (fine) => finish(bush(fine, 14, fine ? 1 : 0, 1.15, fine ? 0.085 : 0.11, 29, fine ? 0.8 : 1.1)), size: [0.5, 1.1], share: 2.6, colors: ['#cba17f', '#b98676', '#d6a48f', '#e0708f'], follows: 0.8 },
  { geometry: (fine) => finish(table(fine, 5)), size: [0.9, 2.2], share: 1.6, colors: ['#b8a078', '#9c9a70', '#a98c74', '#c09a80'], follows: 0.15 },
  { geometry: (fine) => finish([fan(fine, 0.2, 1.15, 0), fan(fine, -0.7, 0.8, 0.3)]), size: [1, 2.1], share: 1.5, colors: ['#9a5a9c', '#b0663c', '#c78a3a', '#c8423c'], follows: 0.45, sand: true },
  { geometry: (fine) => finish([0, 1, 2, 3, 4, 5, 6, 7].map((i) => leaf(fine, i * 2.4, 0.75 + 0.45 * hash(i * 3), 0.25 + 0.3 * hash(i * 7), 0.24))), size: [0.9, 2.2], share: 2.4, colors: ['#8d9a4c', '#9c8a48', '#74924f', '#b0a04a'], follows: 0.1, sand: true },
  { geometry: (fine) => finish(tubes(fine, 4)), size: [0.7, 1.4], share: 0.8, colors: ['#c99a3c', '#a8638c', '#cf7a48', '#e6c23e'], follows: 0.35 },
];

