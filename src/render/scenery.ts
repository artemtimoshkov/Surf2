import * as THREE from 'three';
import { tuning } from '../tuning';
import { hash, lerp, smoothstep } from '../utils/math';
import { palms, towers, umbrellas } from '../wave/beach';
import { DUNE_REPEAT, groundAt } from '../wave/ground';
import type { Daylight } from './daylight';
import { palette } from './palette';
import { shape, weld } from './shapes';
import { Shacks } from './shacks';
import { propRow, type ShoreRow } from './shoreRow';

// Where things stand. Looks only: none of this touches the ride.
const BEACH_LENGTH = 720; // drawn this far each way down the line
const BEACH_STEP = 6;

/** Yellow sand in blue light is plain grey, so at night we cheat it bluer. */
const WHITE = new THREE.Color('#ffffff');
const NIGHT_SAND = new THREE.Color('#b4c6ff');

/**
 * The coast: a sandy beach, palms, umbrellas and
 * lifeguard towers. Where things stand is decided in beach.ts, how high the sand is
 * in ground.ts, because you can walk about here.
 *
 * You surf for kilometres, so the coast has no ends. The
 * sand simply travels with the camera. Everything on the sand is pinned to the
 * world, which is what makes the shore slide by (see `ShoreRow`). The beach is
 * built with its waterline at x = 0 and then moved to where the shore is.
 */
export class Scenery {
  readonly group = new THREE.Group();
  private beach = makeBeach();
  private rows: ShoreRow[];
  private shacks = new Shacks();

  constructor() {
    this.rows = [
      propRow(makePalm(), 64, palms),
      propRow(makeUmbrella(), 60, umbrellas, (id, d) => (d.rotation.z = (hash(id * 8.3) - 0.5) * 0.25), UMBRELLA_COLORS),
      propRow(makeTower(), 5, towers, (_, d) => (d.rotation.y = 0)), // looking out to sea
    ];
    this.group.add(this.beach, this.shacks.group, ...this.rows.map((r) => r.mesh));
  }

  /** `z` is the camera's place along the coast, `shore` is where the waterline is. */
  update(z: number, shore: number, time: number, sky: Daylight) {
    this.beach.material.color.lerpColors(WHITE, NIGHT_SAND, sky.night);
    // Move in whole steps: the bumps on the sand then stay where they are.
    this.beach.position.set(shore, 0, Math.round(z / DUNE_REPEAT) * DUNE_REPEAT);
    for (const row of this.rows) row.update(shore, z);
    this.shacks.update(shore, z, time);
  }
}

/** A long strip: from the shallows up over the sand, then bushes and low hills behind. */
function makeBeach() {
  // Points across the strip, metres inland. Close together where you walk.
  const ACROSS = [-14, -11, -8, -5.5, -3, -1, 1, 3, 5.5, 8, 11, 14, 18, 22, 26, 30, 34, 38, 42, 46, 49, 53, 60, 75, 105, 160, 250];
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  const rows = Math.floor((BEACH_LENGTH * 2) / BEACH_STEP);
  for (let r = 0; r <= rows; r++) {
    const z = r * BEACH_STEP - BEACH_LENGTH;
    const id = r % (DUNE_REPEAT / BEACH_STEP); // the same colours come round again
    ACROSS.forEach((inland, i) => {
      const jag = hash(id * 13.7 + i * 5.1) - 0.5;
      const wild = inland > 46 ? jag * Math.min(14, (inland - 46) * 0.7) : 0; // only the jungle is bumpy
      const side = inland > 42 ? jag * 5 : jag; // and its edge ragged
      positions.push(inland + side, groundAt(tuning.coast.shore + inland + side, z) + wild, z);
      if (inland < 46) {
        c.lerpColors(palette.sandWet, palette.sand, smoothstep(1, 7, inland + jag * 3));
        if (inland < 0) c.lerp(palette.sandSea, smoothstep(0, 6, -inland));
        c.multiplyScalar(0.95 + 0.1 * hash(id * 3.9 + i * 8.7));
      } else c.lerpColors(palette.jungle, palette.jungleDark, hash(id * 6.1 + i * 2.3));
      colors.push(c.r, c.g, c.b);
      if (r < rows && i < ACROSS.length - 1) {
        const a = r * ACROSS.length + i;
        const b = a + ACROSS.length;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    });
  }
  const mesh = new THREE.Mesh(
    shape(positions, colors, index),
    new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }),
  );
  mesh.frustumCulled = false;
  return mesh;
}

/** A leaning trunk and a mop of drooping leaves, about 13 m tall. */
function makePalm() {
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const add = (x: number, y: number, z: number, c: THREE.Color) => {
    positions.push(x, y, z);
    colors.push(c.r, c.g, c.b);
    return positions.length / 3 - 1;
  };
  const SIDES = 5;
  const BENDS = 4;
  const lean = (t: number) => t * t * 3.2;
  for (let b = 0; b <= BENDS; b++) {
    const t = b / BENDS;
    const thick = lerp(0.55, 0.3, t);
    for (let s = 0; s < SIDES; s++) {
      const a = (s / SIDES) * Math.PI * 2;
      const at = add(lean(t) + Math.cos(a) * thick, t * 11, Math.sin(a) * thick, palette.trunk);
      if (b < BENDS) {
        const next = at - s + ((s + 1) % SIDES);
        index.push(at, at + SIDES, next, next, at + SIDES, next + SIDES);
      }
    }
  }
  const LEAVES = 8;
  for (let l = 0; l < LEAVES; l++) {
    const a = (l / LEAVES) * Math.PI * 2;
    const color = l % 2 ? palette.leaf : palette.jungle;
    // Each leaf is a kite: up and out, then drooping to a point.
    const leaf = (out: number, y: number, side: number) =>
      add(lean(1) + Math.cos(a) * out - Math.sin(a) * side, 11 + y, Math.sin(a) * out + Math.cos(a) * side, color);
    const root = leaf(0, 0.2, 0);
    const l1 = leaf(2.4, 0.9, 0.8);
    const r1 = leaf(2.4, 0.9, -0.8);
    const tip = leaf(5.2, -1.8, 0);
    index.push(root, l1, r1, l1, tip, r1);
  }
  return shape(positions, colors, index);
}

const UMBRELLA_COLORS = ['#ff5a36', '#ffd21f', '#e8348b', '#37c978', '#7a5cff'].map((c) => new THREE.Color(c));

/** White, so each one can be tinted. Every other panel is a shade darker. */
function makeUmbrella() {
  const parts: [THREE.BufferGeometry, THREE.ColorRepresentation][] = [[new THREE.CylinderGeometry(0.14, 0.14, 4.4, 5).translate(0, 2.2, 0), '#ffffff']];
  const PANELS = 8;
  for (let i = 0; i < PANELS; i++) {
    const slice = (Math.PI * 2) / PANELS;
    parts.push([new THREE.ConeGeometry(3, 1.5, 1, 1, true, i * slice, slice).translate(0, 4.6, 0), i % 2 ? '#ffffff' : '#a8a8a8']);
  }
  return weld(parts);
}

/** A red and white hut on stilts, facing the sea (-X). */
function makeTower() {
  const leg = (x: number, z: number): [THREE.BufferGeometry, string] => [new THREE.BoxGeometry(0.45, 6, 0.45).translate(x, 3, z), '#b98a5c'];
  return weld([
    leg(-2.2, -2.2), leg(-2.2, 2.2), leg(2.2, -2.2), leg(2.2, 2.2),
    [new THREE.BoxGeometry(6.6, 0.4, 6.2).translate(-0.4, 6, 0), '#fff6dc'],
    [new THREE.BoxGeometry(4.4, 3.2, 4.8).translate(0.4, 7.8, 0), '#ff3d2e'],
    [new THREE.BoxGeometry(0.2, 1.5, 3.4).translate(-1.85, 8.2, 0), '#0b5f7c'],
    [new THREE.BoxGeometry(6.8, 0.4, 6.4).translate(0, 9.6, 0), '#ffffff'],
    [new THREE.BoxGeometry(5.6, 0.3, 1.1).rotateZ(0.95).translate(-5, 3.6, 0), '#fff6dc'],
    [new THREE.CylinderGeometry(0.1, 0.1, 3.4, 5).translate(1.8, 11.2, 2), '#fff6dc'],
    [new THREE.BoxGeometry(0.1, 1.1, 1.9).translate(1.8, 12.2, 3), '#ffd21f'],
  ]);
}
