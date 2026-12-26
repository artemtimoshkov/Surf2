import * as THREE from 'three';
import { tuning } from '../tuning';
import { hash, lerp, smoothstep } from '../utils/math';
import { palms, type PropRow, towers, umbrellas } from '../wave/beach';
import { DUNE_REPEAT, groundAt } from '../wave/ground';
import type { Daylight } from './daylight';
import { palette } from './palette';
import { shape, weld } from './shapes';
import { Shacks } from './shacks';

// Where things stand. Looks only: none of this touches the ride.
const BEACH_LENGTH = 720; // drawn this far each way down the line
const BEACH_STEP = 6;

/** Mountains, by compass angle from "straight down the line": positive is towards the beach. */
const MOUNTAINS = [
  { angle: 22, distance: 1000, radius: 400, height: 285, ridges: 17, haze: 0.12 },
  { angle: 45, distance: 1050, radius: 420, height: 200, ridges: 15, haze: 0.26 },
  { angle: 68, distance: 950, radius: 420, height: 235, ridges: 19, haze: 0.2 },
  { angle: 4, distance: 1150, radius: 330, height: 105, ridges: 13, haze: 0.4 },
  { angle: -47, distance: 1150, radius: 120, height: 92, ridges: 9, haze: 0.3 }, // a little island out to sea
];

/** Clouds, placed the same way: [angle, height, size]. */
const CLOUDS = [
  [-62, 330, 1.1], [-30, 250, 0.8], [-8, 390, 1.3], [12, 470, 0.9], [38, 400, 1.2], [70, 330, 1], [-95, 300, 1.2], [105, 380, 1.1],
];
const CLOUD_DISTANCE = 1250;

/** Yellow sand in blue light is plain grey, so at night we cheat it bluer. */
const WHITE = new THREE.Color('#ffffff');
const NIGHT_SAND = new THREE.Color('#b4c6ff');

/** The dark ones that roll in with a storm: all round, low, fat and overlapping. */
const STORM_CLOUDS = Array.from({ length: 26 }, (_, i) => [(i * 360) / 13 + hash(i * 3.3) * 14, 260 + (i % 2) * 230 + hash(i * 7.7) * 60, 1.9 + hash(i * 5.1) * 0.8]);

/**
 * The coast: green ridged mountains, a sandy beach, palms, umbrellas and
 * lifeguard towers. Where things stand is decided in beach.ts, how high the sand is
 * in ground.ts, because you can walk about here.
 *
 * You surf for kilometres, so the coast has no ends. The mountains, clouds and
 * sand simply travel with the camera. Everything on the sand is pinned to the
 * world, which is what makes the shore slide by (see `ShoreRow`). The beach is
 * built with its waterline at x = 0 and then moved to where the shore is.
 */
export class Scenery {
  readonly group = new THREE.Group();
  private far = new THREE.Group(); // moves with the camera
  private clouds = makeClouds(CLOUDS);
  private stormClouds = makeClouds(STORM_CLOUDS);
  private beach = makeBeach();
  private rows: ShoreRow[];
  private shacks = new Shacks();

  constructor() {
    for (const m of MOUNTAINS) {
      const mesh = makeMountain(m.radius, m.height, m.ridges, m.haze);
      const a = (m.angle * Math.PI) / 180;
      mesh.position.set(Math.sin(a) * m.distance, -2, Math.cos(a) * m.distance);
      this.far.add(mesh);
    }
    for (const clouds of [this.clouds, this.stormClouds]) {
      clouds.material.transparent = true;
      this.far.add(clouds);
    }
    this.rows = [
      propRow(makePalm(), 64, palms),
      propRow(makeUmbrella(), 60, umbrellas, (id, d) => (d.rotation.z = (hash(id * 8.3) - 0.5) * 0.25), UMBRELLA_COLORS),
      propRow(makeTower(), 5, towers, (_, d) => (d.rotation.y = 0)), // looking out to sea
    ];
    this.group.add(this.far, this.beach, this.shacks.group, ...this.rows.map((r) => r.mesh));
  }

  /** `x` and `z` are the camera's place in the un-mirrored world, `shore` is where the waterline is. */
  update(x: number, z: number, shore: number, time: number, sky: Daylight) {
    const { storm } = sky;
    this.beach.material.color.lerpColors(WHITE, NIGHT_SAND, sky.night);
    this.far.position.set(x, 0, z);
    // The white ones make way for the dark ones.
    this.stormClouds.visible = storm > 0.01;
    this.stormClouds.material.opacity = storm;
    this.clouds.visible = storm < 0.99;
    this.clouds.material.opacity = 1 - storm;
    // Move in whole steps: the bumps on the sand then stay where they are.
    this.beach.position.set(shore, 0, Math.round(z / DUNE_REPEAT) * DUNE_REPEAT);
    for (const row of this.rows) row.update(shore, z);
    this.shacks.update(shore, z, time);
  }
}

/**
 * An endless row of the same thing along the beach. There are only `count` of
 * them: once you pass one it hops to the front. Number `id` always gets the same
 * random look, so the beach never flickers.
 */
export class ShoreRow {
  readonly mesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private first = NaN;

  constructor(
    geometry: THREE.BufferGeometry,
    private count: number,
    private gap: number,
    /** Set position, rotation and scale. `position.z` is measured from the thing's own slot. */
    private place: (id: number, d: THREE.Object3D) => void,
    private tints?: THREE.Color[],
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), count);
    this.mesh.frustumCulled = false;
  }

  update(shore: number, z: number) {
    this.mesh.position.x = shore;
    const first = Math.floor((z - (this.count * this.gap) / 2) / this.gap);
    if (first === this.first) return;
    this.first = first;
    const d = this.dummy;
    for (let i = 0; i < this.count; i++) {
      const id = first + i;
      d.rotation.set(0, hash(id * 5.9) * Math.PI * 2, 0);
      d.scale.setScalar(1);
      this.place(id, d);
      d.position.z += id * this.gap;
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
      if (this.tints) this.mesh.setColorAt(i, this.tints[Math.floor(hash(id * 6.7) * this.tints.length)]);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/** Things from beach.ts, standing on the sand. `pose` can tilt or turn them. */
function propRow(geometry: THREE.BufferGeometry, count: number, row: PropRow, pose?: (id: number, d: THREE.Object3D) => void, tints?: THREE.Color[]) {
  return new ShoreRow(geometry, count, row.gap, (id, d) => {
    const prop = row.at(id);
    d.position.set(prop.inland, groundAt(tuning.coast.shore + prop.inland, prop.z) - 0.1, prop.z - id * row.gap);
    d.scale.setScalar(prop.scale);
    pose?.(id, d);
  }, tints);
}

/** Steep, green and fluted, like the cliffs of Oahu: a cone with gullies cut down its sides. */
function makeMountain(radius: number, height: number, ridges: number, haze: number) {
  const RINGS = 12;
  const SPOKES = ridges * 4;
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  for (let r = 0; r <= RINGS; r++) {
    const out = r / RINGS; // 0 summit, 1 foot
    for (let s = 0; s <= SPOKES; s++) {
      const id = s % SPOKES; // the last spoke is the first one again
      const a = (id / SPOKES) * Math.PI * 2;
      const ridge = 1 - Math.abs(((id % 4) - 2) / 2); // 0 in the gully, 1 on the ridge line
      const wobble = 0.8 + 0.4 * hash(Math.floor(id / 4) * 9.1 + ridges);
      // A jagged crater rim for a summit, sheer cliffs under it, then a gentle apron.
      const rim = 0.8 + 0.2 * Math.sin(a * 2 + ridges) + 0.12 * (wobble - 1) * 5 * (1 - out);
      const cliff = Math.pow(1 - out, 1.5) * lerp(rim, 1, out);
      const cut = (ridge - 0.5) * 0.24 * wobble * Math.sin(Math.PI * Math.min(1, out * 1.25));
      const y = height * Math.max(0, cliff + cut + (hash(id * 3.3 + r * 17) - 0.5) * 0.035 * (1 - out));
      const reach = radius * lerp(0.16, 1, out) * lerp(0.86, 1.1, wobble - 0.3);
      positions.push(Math.sin(a) * reach * 1.25, y, Math.cos(a) * reach);
      // Lush on the ridges, dark in the gullies, bare rock at the top, haze at the foot.
      c.lerpColors(palette.jungleDark, palette.jungle, 0.25 + ridge * 0.75);
      c.lerp(palette.rock, smoothstep(0.62, 0.95, y / height) * 0.55);
      c.lerp(palette.skyHorizon, haze + 0.35 * (1 - smoothstep(0, 0.35, y / height)));
      colors.push(c.r, c.g, c.b);
    }
  }
  const row = SPOKES + 1;
  for (let r = 0; r < RINGS; r++) {
    for (let s = 0; s < SPOKES; s++) {
      const a = r * row + s;
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  return new THREE.Mesh(
    shape(positions, colors, index),
    // The haze is painted in, so the scene's own fog must leave it alone.
    new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false }),
  );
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

/** Fat, flat-bottomed puffs. All of them are one mesh. */
function makeClouds(list: number[][]) {
  const parts: [THREE.BufferGeometry, THREE.ColorRepresentation][] = [];
  list.forEach(([angle, height, size], n) => {
    const a = (angle * Math.PI) / 180;
    for (let i = 0; i < 6; i++) {
      const along = (i - 2.5) * 30 * size;
      const r = (44 - Math.abs(i - 2.5) * 11) * size * lerp(0.8, 1.2, hash(n * 7 + i * 3.1));
      const puff = new THREE.IcosahedronGeometry(r, 1).scale(1.1, 1, 1);
      const pos = puff.attributes.position;
      for (let v = 0; v < pos.count; v++) pos.setY(v, Math.max(pos.getY(v), -r * 0.2));
      puff.translate(along, 0, 0).rotateY(a);
      parts.push([puff.translate(Math.sin(a) * CLOUD_DISTANCE, height, Math.cos(a) * CLOUD_DISTANCE), list === CLOUDS ? '#ffffff' : '#66758a']);
    }
  });
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false, emissive: list === CLOUDS ? '#cfeef8' : '#3d4a60', emissiveIntensity: 0.42 });
  return new THREE.Mesh(weld(parts), material);
}
