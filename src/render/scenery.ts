import * as THREE from 'three';
import { hash, lerp, smoothstep } from '../utils/math';
import { palette } from './palette';

// Where things stand. Looks only: none of this touches the ride.
const SHORE = 135; // metres from the wave to the waterline
const BEACH_LENGTH = 700; // drawn this far each way down the line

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

/**
 * The coast: green ridged mountains, a sandy beach, palms, umbrellas and
 * lifeguard towers.
 *
 * You surf for kilometres, so the coast has no ends. The mountains, clouds and
 * sand simply travel with the camera. Everything on the sand is pinned to the
 * world, which is what makes the shore slide by (see `ShoreRow`).
 */
export class Scenery {
  readonly group = new THREE.Group();
  private far = new THREE.Group(); // moves with the camera
  private beach = makeBeach();
  private rows: ShoreRow[];

  constructor() {
    for (const m of MOUNTAINS) {
      const mesh = makeMountain(m.radius, m.height, m.ridges, m.haze);
      const a = (m.angle * Math.PI) / 180;
      mesh.position.set(Math.sin(a) * m.distance, -2, Math.cos(a) * m.distance);
      this.far.add(mesh);
    }
    this.far.add(makeClouds());
    this.rows = [
      new ShoreRow(makePalm(), 64, 11, (id, d) => {
        d.position.set(SHORE + lerp(22, 52, hash(id * 7.1)), 1.5, hash(id * 1.3) * 8);
        d.scale.setScalar(lerp(0.8, 1.35, hash(id * 3.7)));
      }),
      new ShoreRow(makeUmbrella(), 60, 9, (id, d) => {
        d.position.set(SHORE + lerp(8, 19, hash(id * 4.3)), 0.8, hash(id * 2.9) * 7);
        d.rotation.z = (hash(id * 8.3) - 0.5) * 0.35;
      }, UMBRELLA_COLORS),
      new ShoreRow(makeTower(), 5, 190, (_, d) => {
        d.position.set(SHORE + 13, 0.6, 60);
        d.rotation.y = 0; // looking out to sea
      }),
    ];
    this.group.add(this.far, this.beach, ...this.rows.map((r) => r.mesh));
  }

  /** `x` and `z` are the camera's place in the un-mirrored world. */
  update(x: number, z: number) {
    this.far.position.set(x, 0, z);
    this.beach.position.z = z;
    for (const row of this.rows) row.update(z);
  }
}

/**
 * An endless row of the same thing along the beach. There are only `count` of
 * them: once you pass one it hops to the front. Number `id` always gets the same
 * random look, so the beach never flickers.
 */
class ShoreRow {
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

  update(z: number) {
    const first = Math.floor((z - 130) / this.gap); // some behind us, the rest ahead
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

/** A long strip: shore foam, sand, then bushes and low hills behind. */
function makeBeach() {
  // Across the strip: [metres inland, height, bumpiness, colour]
  const PROFILE: [number, number, number, THREE.Color][] = [
    [-7, 0.12, 0, palette.foam], [-1, 0.3, 0, palette.foam],
    [0, 0.35, 0, palette.sandWet], [7, 0.9, 0.1, palette.sand], [24, 2.6, 0.5, palette.sand],
    [30, 5, 2.5, palette.jungle], [44, 11, 5, palette.jungleDark], [75, 19, 8, palette.jungle], [130, 30, 16, palette.jungleDark], [220, 0, 0, palette.jungleDark],
  ];
  const STEP = 12;
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const rows = Math.floor((BEACH_LENGTH * 2) / STEP);
  for (let r = 0; r <= rows; r++) {
    PROFILE.forEach(([inland, height, bump, color], i) => {
      const jag = hash(r * 13.7 + i * 5.1);
      positions.push(SHORE + inland + (i > 1 ? (jag - 0.5) * 3 : jag * 4), height + (jag - 0.5) * bump, r * STEP - BEACH_LENGTH);
      colors.push(color.r, color.g, color.b);
      if (r < rows && i < PROFILE.length - 1) {
        const a = r * PROFILE.length + i;
        const b = a + PROFILE.length;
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

function shape(positions: number[], colors: number[], index: number[]) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

const UMBRELLA_COLORS = ['#ff5a36', '#ffd21f', '#e8348b', '#37c978', '#7a5cff'].map((c) => new THREE.Color(c));

/** Glue simple shapes together into one geometry, each in its own colour. */
function weld(parts: [THREE.BufferGeometry, THREE.ColorRepresentation][]) {
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  for (const [geometry, color] of parts) {
    const base = positions.length / 3;
    const c = new THREE.Color(color);
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      colors.push(c.r, c.g, c.b);
    }
    const idx = geometry.index;
    for (let i = 0; i < (idx ? idx.count : pos.count); i++) index.push(base + (idx ? idx.getX(i) : i));
  }
  return shape(positions, colors, index);
}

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
function makeClouds() {
  const parts: [THREE.BufferGeometry, THREE.ColorRepresentation][] = [];
  CLOUDS.forEach(([angle, height, size], n) => {
    const a = (angle * Math.PI) / 180;
    for (let i = 0; i < 6; i++) {
      const along = (i - 2.5) * 30 * size;
      const r = (44 - Math.abs(i - 2.5) * 11) * size * lerp(0.8, 1.2, hash(n * 7 + i * 3.1));
      const puff = new THREE.IcosahedronGeometry(r, 1).scale(1.1, 1, 1);
      const pos = puff.attributes.position;
      for (let v = 0; v < pos.count; v++) pos.setY(v, Math.max(pos.getY(v), -r * 0.2));
      puff.translate(along, 0, 0).rotateY(a);
      parts.push([puff.translate(Math.sin(a) * CLOUD_DISTANCE, height, Math.cos(a) * CLOUD_DISTANCE), '#ffffff']);
    }
  });
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false, emissive: '#cfeef8', emissiveIntensity: 0.42 });
  return new THREE.Mesh(weld(parts), material);
}
