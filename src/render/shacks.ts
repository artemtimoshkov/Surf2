import * as THREE from 'three';
import { tuning } from '../tuning';
import { hash, lerp } from '../utils/math';
import { shacks } from '../wave/beach';
import { groundAt } from '../wave/ground';
import { props } from './atlas';
import type { Daylight } from './daylight';
import { surfboard } from './furniture';
import { castShadow, Kit, put, type Finish } from './kit';
import { weld } from './shapes';

const PURPLE = '#6a35b8';
const PINK = '#f25fae';
const CUP_AT = 5.72; // height of the roof where the big cup stands
const CUP_SIZE = 4.9; // metres from its foot to the cherry

/**
 * The Magic Shake shacks: one at every surf spot, looking out to sea (-X). Two is as many
 * as you ever see. By day a friendly heap of planks and straw. When it gets dark the bulbs,
 * the sign and the cup on the roof light up, and one real lamp under the front
 * edge of the roof throws its warm light over the counter, the sand and whoever orders.
 */
export class Shacks {
  readonly group = new THREE.Group();
  private huts: { hut: THREE.Group; cup: THREE.Mesh }[] = [];
  private lamp = new THREE.PointLight('#ffa551', 0, tuning.beach.lampReach, 1.5);

  constructor(material: THREE.Material) {
    const hutShape = makeHut();
    const cupShape = makeRoofCup();
    for (let i = 0; i < 2; i++) {
      const hut = new THREE.Group();
      const house = new THREE.Mesh(hutShape, material);
      const cup = new THREE.Mesh(cupShape, material);
      cup.position.y = CUP_AT;
      cup.scale.setScalar(CUP_SIZE);
      hut.add(house, cup);
      for (const mesh of [house, cup]) {
        castShadow(mesh);
        mesh.receiveShadow = true;
      }
      this.huts.push({ hut, cup });
      this.group.add(hut);
    }
    this.group.add(this.lamp);
  }

  /** `eye` is where the camera is. */
  update(shore: number, eye: THREE.Vector3, time: number, sky: Daylight) {
    const { z } = eye;
    const { gap } = shacks;
    const first = Math.floor(z / gap);
    this.huts.forEach(({ hut, cup }, i) => {
      const spot = shacks.at(first + i);
      hut.position.set(shore + spot.inland, floorAt(spot), spot.z);
      cup.rotation.y = time * tuning.beach.cupTurn;
      cup.rotation.z = Math.sin(time * 1.3) * 0.05;
      const { inTheWay } = tuning.beach; // the camera walks through walls, but nobody wants a screen full of thatch
      const away = Math.hypot(hut.position.x - eye.x, spot.z - z);
      hut.visible = away > inTheWay && away < 260; // further off it is lost in the haze
    });
    // One lamp for all: it hangs in the shack nearest to you.
    const spot = shacks.at(Math.round((z - shacks.at(0).z) / gap));
    this.lamp.position.set(shore + spot.inland - 3.0, floorAt(spot) + 3.0, spot.z);
    this.lamp.intensity = tuning.beach.lampLight * lerp(tuning.beach.lampDay, 1, sky.night);
  }
}

const floorAt = (spot: { inland: number; z: number }) => groundAt(tuning.coast.shore + spot.inland, spot.z) - 0.1;

const WARM = '#ffc27a';
const COLOURS = ['#e8a02c', '#d8467f', '#57a04a', '#7a45c9', '#e06a34', '#3f97b8'];

/** Everything but the cup on the roof. Floor at 0.25 m, room for somebody behind the counter. */
function makeHut() {
  const kit = new Kit();
  floorAndWalls(kit);
  counter(kit);
  kit.small(() => onTheCounter(kit));
  backWall(kit);
  kit.small(() => shelves(kit));
  roof(kit);
  sign(kit);
  outside(kit);
  kit.small(() => stringLights(kit));
  return kit.build();
}

function floorAndWalls(kit: Kit) {
  const wood = props.wood;
  for (const x of [-2.3, 0, 2.3]) kit.beam([x, 0.02, -3.35], [x, 0.02, 3.35], 0.24, 0.2, { region: wood, shade: () => 0.5 });
  for (let i = 0; i < 17; i++) {
    const x = -2.42 + i * 0.3025;
    kit.beam([x, 0.2, -3.4 + hash(i) * 0.06], [x, 0.2, 3.4 - hash(i + 40) * 0.06], 0.08, 0.29, { region: wood, shade: (px) => (px < -2.2 ? 0.95 : 0.55) * lerp(0.85, 1.1, hash(i * 3)) });
  }
  // Posts: thick bamboo, tied to the beams.
  const post: Finish = { region: props.bamboo, shade: (_, y) => lerp(0.55, 1, Math.min(1, (y + 0.1) / 0.7)) * (y > 3 ? 0.6 : 1) };
  for (const x of [-2.3, 2.3]) {
    for (const z of [-3.1, 3.1]) {
      kit.pole([x, -0.3, z], [x, 3.55, z], 0.115, post, 0.1, 9);
      for (const y of [3.18, 3.27]) kit.add(new THREE.TorusGeometry(0.12, 0.035, 4, 8).rotateX(Math.PI / 2), { region: props.rope, shade: () => 0.7 }, put(x, y, z));
    }
    kit.pole([x, 3.42, -3.75], [x, 3.42, 3.75], 0.085, { ...post, shade: () => 0.6 }, 0.085, 7);
  }
  for (const z of [-3.1, 3.1]) kit.pole([-3.0, 3.52, z], [2.7, 3.52, z], 0.08, { ...post, shade: () => 0.6 }, 0.08, 7);
  // The side walls come up to your elbows: boards with gaps, a rail on top, a rolled-up blind above.
  for (const z of [-3.12, 3.12]) {
    for (let r = 0; r < 5; r++) {
      const y = 0.4 + r * 0.255;
      kit.beam([-2.2, y, z], [2.25, y + (hash(r + z) - 0.5) * 0.03, z], 0.235, 0.05, { region: r === 4 ? props.teal : wood, shade: (_, h) => lerp(0.55, 1, Math.min(1, h / 0.9)) * lerp(0.85, 1.1, hash(r * 7 + z)) });
    }
    kit.beam([-2.3, 1.6, z], [2.3, 1.6, z], 0.07, 0.24, { region: wood });
    kit.pole([-2.05, 3.1, z], [2.05, 3.1, z], 0.13, { region: props.mat, shade: () => 0.75 }, 0.13, 8);
  }
}

function counter(kit: Kit) {
  // Painted boards in every colour that was left over.
  const paints = [props.purple, props.pink, props.white, props.teal, props.purple, props.yellow, props.pink];
  for (let i = 0; i < 21; i++) {
    const z = -3.0 + i * 0.3;
    kit.beam([-2.34 - hash(i) * 0.015, 0.22, z], [-2.34 - hash(i) * 0.015, 1.4, z], 0.045, 0.28, {
      region: paints[Math.floor(i / 1.5) % paints.length], shade: (_, y) => lerp(0.62, 1, Math.min(1, (y - 0.1) / 0.5)) * (y > 1.3 ? 0.7 : 1) * lerp(0.88, 1.06, hash(i * 5)),
    });
  }
  // A carved band under the top.
  kit.add(new THREE.PlaneGeometry(6.4, 0.3).rotateY(-Math.PI / 2), { region: props.carving, shade: (_, y) => lerp(1, 0.75, (y - 1.05) / 0.3) }, put(-2.385, 1.2, 0));
  for (const [x, w] of [[-2.68, 0.33], [-2.34, 0.33], [-2.0, 0.33]]) kit.beam([x, 1.48, -3.45], [x, 1.48, 3.45], 0.1, w, { region: props.wood, color: '#ffe3bd', shade: () => lerp(0.95, 1.12, hash(x * 9)) });
}

/** Shakes ready to go, and fruit. */
function onTheCounter(kit: Kit) {
  const TOP = 1.53;
  [[-2.5, -2.75], [-2.34, -2.45], [-2.55, -2.1], [-2.5, 1.55], [-2.3, 1.85]].forEach(([x, z], i) => smallCup(kit, x, TOP, z, COLOURS[(i * 2 + 1) % 6], i));
  bowl(kit, -2.3, TOP, 2.65);
  pineapple(kit, -2.25, TOP, -1.45, 1);
  pineapple(kit, -2.1, TOP, -1.15, 0.85);
  for (const [x, z, s] of [[-2.45, 1.05, 0.13], [-2.2, 1.15, 0.12]]) coconut(kit, x, TOP + s * 0.8, z, s);
}

function smallCup(kit: Kit, x: number, y: number, z: number, color: string, i: number) {
  const at = put(x, y, z, i);
  kit.add(new THREE.CylinderGeometry(0.105, 0.07, 0.27, 10, 1, true), { region: props.shiny, color, glow: 0.35 }, at.clone().multiply(put(0, 0.135, 0)));
  kit.add(new THREE.CylinderGeometry(0.108, 0.103, 0.07, 10, 1, true), { region: props.shiny, color: '#f4ecdf' }, at.clone().multiply(put(0, 0.2, 0)));
  kit.add(new THREE.SphereGeometry(0.105, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2), { region: props.shiny, color: '#fff3e2', glow: 0.3 }, at.clone().multiply(put(0, 0.265, 0)));
  kit.pole([x + 0.02, y + 0.2, z], [x + 0.09, y + 0.52, z + 0.05 * Math.sin(i * 3)], 0.012, { region: props.shiny, color: i % 2 ? '#e23c50' : '#f3c033' }, 0.012, 4);
}

function pineapple(kit: Kit, x: number, y: number, z: number, size: number) {
  kit.add(new THREE.SphereGeometry(0.13 * size, 9, 7), { region: props.mat, color: '#f0a040', shade: (_, h) => lerp(0.6, 1.1, (h - y) / 0.36) }, put(x, y + 0.17 * size, z, 0, 0, 0, [1, 1.35, 1]));
  for (let i = 0; i < 9; i++) {
    kit.add(new THREE.ConeGeometry(0.026 * size, 0.24 * size, 3).translate(0, 0.12 * size, 0), { region: props.matt, color: i % 2 ? '#3f6b2c' : '#567f35' },
      put(x, y + 0.31 * size, z, i * 2.4, 0.15 + (i % 3) * 0.3));
  }
}

function coconut(kit: Kit, x: number, y: number, z: number, r: number) {
  kit.add(new THREE.SphereGeometry(r, 9, 7), { region: props.rope, color: '#7d5637', shade: (_, h) => lerp(0.5, 1.1, (h - y + r) / (2 * r)) }, put(x, y, z, x * 9, 0.3));
}

function bowl(kit: Kit, x: number, y: number, z: number) {
  kit.add(new THREE.SphereGeometry(0.3, 14, 4, 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.34), { region: props.mat }, put(x, y + 0.26, z));
  const fruit = ['#e08a25', '#d8a52a', '#c94a34', '#8fa53a', '#e29a3a', '#d95f38', '#e8b83c'];
  fruit.forEach((color, i) => {
    const a = i * 2.4;
    const r = i ? 0.16 : 0;
    kit.add(new THREE.SphereGeometry(0.095, 8, 6), { region: props.shiny, color, shade: (_, h) => lerp(0.55, 1.05, (h - y - 0.15) / 0.2) }, put(x + Math.cos(a) * r, y + (i ? 0.26 : 0.35), z + Math.sin(a) * r, a, 0, 0, [1, 0.92, 1.12]));
  });
  for (let i = 0; i < 3; i++) kit.add(new THREE.TorusGeometry(0.2, 0.03, 5, 8, 1.9), { region: props.matt, color: '#e8c038' }, put(x + 0.03 * i, y + 0.24, z + 0.02, 0.4 + i * 0.22, 0, 0.6));
}

const GLOW = 0.42; // of everything under the roof: the lamps in there are not real lights

/** What you see behind the counter. */
function backWall(kit: Kit) {
  for (let i = 0; i < 14; i++) {
    const z = -2.93 + i * 0.451;
    kit.beam([2.2, 0.2, z], [2.2, 3.4, z], 0.05, 0.43, { region: props.wood, color: '#ffdcb0', glow: GLOW, shade: (_, y) => lerp(0.45, 1, Math.min(1, y / 1.4)) * lerp(0.82, 1.06, hash(i * 3.3)) });
  }
  kit.add(new THREE.PlaneGeometry(1.25, 1.66).rotateY(-Math.PI / 2), { region: props.menu, glow: 0.8 }, put(2.13, 2.42, -1.95));
}

function shelves(kit: Kit) {
  // Two of them with bottles, tins and shakers.
  for (const [y, n] of [[1.75, 13], [2.42, 11]] as const) {
    kit.beam([1.98, y, -0.95], [1.98, y, 2.9], 0.05, 0.34, { region: props.wood, glow: GLOW });
    for (let i = 0; i < n; i++) {
      const id = i + y * 10;
      const h = lerp(0.18, 0.36, hash(id * 3.1));
      const r = lerp(0.045, 0.09, hash(id * 5.3));
      const place = put(1.95 + hash(id) * 0.08, y + 0.03 + h / 2, -0.75 + (i * 3.45) / (n - 1) + hash(id * 7) * 0.06);
      const color = COLOURS[Math.floor(hash(id * 2.3) * COLOURS.length)];
      kit.add(new THREE.CylinderGeometry(r * (i % 3 ? 1 : 0.8), r, h, 7), { region: props.shiny, color, glow: 0.5 }, place);
      if (i % 3 === 0) kit.add(new THREE.CylinderGeometry(r * 0.3, r * 0.4, 0.12, 6), { region: props.shiny, color, glow: 0.5 }, place.clone().multiply(put(0, h / 2 + 0.05, 0)));
    }
  }
  // A work top below, with the mixer on it.
  kit.beam([1.75, 1.15, -2.9], [1.75, 1.15, 2.9], 0.07, 0.75, { region: props.wood, glow: 0.2, shade: () => 0.8 });
  kit.add(new THREE.CylinderGeometry(0.12, 0.09, 0.32, 9), { region: props.shiny, color: '#d9f0ea', glow: 0.5 }, put(1.65, 1.5, 1.5));
  kit.add(new THREE.CylinderGeometry(0.1, 0.13, 0.18, 9), { region: props.shiny, color: '#c43a2c', glow: 0.3 }, put(1.65, 1.26, 1.5));
  bowl(kit, 1.7, 1.19, 2.3);
  pineapple(kit, 1.65, 1.19, -0.4, 1);
  // Lamps: a straw shade with a warm bulb in it.
  for (const z of [-1.55, 1.55]) {
    kit.pole([-0.6, 3.05, z], [-0.6, 4.2, z], 0.012, { region: props.matt, color: '#2a241c' }, 0.012, 3);
    kit.add(new THREE.CylinderGeometry(0.1, 0.34, 0.3, 12, 1, true), { region: props.mat, glow: 1.6, thin: 0.5 }, put(-0.6, 2.98, z));
    kit.add(new THREE.SphereGeometry(0.1, 8, 6), { region: props.shiny, color: WARM, glow: 9 }, put(-0.6, 2.86, z));
  }
}

// --- The roof: four layers of straw, each hanging over the one below.

const EAVE: [number, number] = [3.5, 4.3]; // half its size, towards the sea and along the beach
const RIDGE: [number, number] = [0.62, 1.15];
/** The rim of the roof at height `h`: 0 = the lowest edge, 1 = the top. It gets steeper upwards, like a hat. */
const rim = (h: number, out = 0): THREE.Vector3Tuple => {
  const k = 1 - (1 - h) ** 1.12;
  return [lerp(EAVE[0], RIDGE[0], k) + out, 3.32 + 2.42 * h ** 1.18, lerp(EAVE[1], RIDGE[1], k) + out];
};

function roof(kit: Kit) {
  const LAYERS = [[0, 0.4], [0.3, 0.64], [0.54, 0.86], [0.77, 1]];
  /** One side of the roof between two rims, cut into pieces as long as the straw texture. */
  const side = (turned: boolean, sign: number, low: THREE.Vector3Tuple, high: THREE.Vector3Tuple, finish: Finish, sag = 0) => {
    const half = turned ? low[0] : low[2];
    const pieces = Math.max(1, Math.round((half * 2) / 2.3));
    for (let i = 0; i < pieces; i++) {
      kit.sheet(2, 1, (s, t, p) => {
        const along = ((i + s) / pieces) * 2 - 1;
        const [x, y, z] = [lerp(low[0], high[0], t), lerp(low[1], high[1], t) - sag * (1 - t) * Math.abs(Math.sin((i + s) * 5)), lerp(low[2], high[2], t)];
        if (turned) p.set(along * x * sign, y, z * -sign);
        else p.set(x * sign, y, along * z * sign);
      }, finish);
    }
  };
  LAYERS.forEach(([from, to], layer) => {
    const low = rim(from, 0.06);
    const high = rim(to, -0.05);
    const hang = rim(from, 0.09);
    const tuck = rim(from + 0.13, -0.01); // the loose ends come out from under the straw
    const straw = layer === 0 ? 0.92 : 1;
    const top: Finish = { region: props.thatch, shade: (_, y) => straw * lerp(1, 0.62, Math.max(0, (y - low[1]) / (high[1] - low[1]) - 0.55) * 2) };
    const fringe: Finish = { region: props.fringe, thin: 0.25, shade: () => straw * 1.08 };
    for (const turned of [false, true]) {
      for (const sign of [-1, 1]) {
        side(turned, sign, low, high, top);
        side(turned, sign, [hang[0] + 0.03, hang[1] - 0.36, hang[2] + 0.03], tuck, fringe, 0.05);
      }
    }
  });
  // Seen from below: dim straw, warm in the evening.
  const inside: Finish = { region: props.thatch, color: '#ffd9a0', shade: () => 0.42, glow: 0.35 };
  for (const turned of [false, true]) for (const sign of [-1, 1]) side(turned, sign, rim(0.02), [0.3, 4.75, 0.6], inside);
  // A round wooden stand for the cup.
  kit.add(new THREE.CylinderGeometry(1.02, 1.12, 0.2, 18), { region: props.wood, color: '#e8d3b0' }, put(0, 5.66, 0));
}

function sign(kit: Kit) {
  const [x, y, tilt] = [-3.62, 4.2, 0.1];
  const [long, high] = [5.7, 1.42];
  const at = (up: number, z: number, out = 0): THREE.Vector3Tuple => [x - up * Math.sin(tilt) - out, y + up * Math.cos(tilt), z];
  kit.add(new THREE.PlaneGeometry(long, high).rotateY(-Math.PI / 2), { region: props.sign, glow: 0.75 }, put(x - 0.045, y, 0, 0, 0, tilt));
  kit.add(new THREE.BoxGeometry(0.08, high, long), { region: props.wood, shade: () => 0.6 }, put(x, y, 0, 0, 0, tilt));
  for (const z of [-2.0, 2.0]) {
    kit.pole(at(-1.0, z, -0.1), at(0.85, z, -0.1), 0.06, { region: props.bamboo, shade: () => 0.8 }, 0.055);
    kit.pole(at(0.5, z, -0.1), [-1.6, 4.75, z], 0.045, { region: props.bamboo, shade: () => 0.7 }, 0.045, 5);
  }
  // Bulbs all the way round.
  const bulbs: [number, number][] = [];
  for (let i = 0; i <= 14; i++) for (const up of [-1, 1]) bulbs.push([(up * high) / 2 + up * 0.03, (i / 14 - 0.5) * (long + 0.06)]);
  for (const up of [-0.24, 0.24]) for (const z of [-1, 1]) bulbs.push([up, z * (long / 2 + 0.03)]);
  kit.small(() => {
    for (const [up, z] of bulbs) kit.add(new THREE.SphereGeometry(0.052, 5, 3), { region: props.shiny, color: WARM, glow: 8 }, put(...at(up, z, 0.07)));
  });
}

/** Along the front in three swags, and down both sides. */
function stringLights(kit: Kit) {
  const corner = (sx: number, sz: number): THREE.Vector3Tuple => [sx * 3.72, 3.2, sz * 4.5];
  const swag = (a: THREE.Vector3Tuple, b: THREE.Vector3Tuple, sag: number, bulbs: number, id: number) => {
    let last = a;
    for (let i = 1; i <= bulbs; i++) {
      const t = i / bulbs;
      const p: THREE.Vector3Tuple = [lerp(a[0], b[0], t), lerp(a[1], b[1], t) - sag * 4 * t * (1 - t), lerp(a[2], b[2], t)];
      kit.pole(last, p, 0.008, { region: props.matt, color: '#1d1a17' }, 0.008, 3);
      if (i < bulbs) {
        const color = [WARM, '#ff9a4d', '#ff7fae', '#ffd27a', '#8fd8c8'][(i + id) % 5];
        kit.add(new THREE.SphereGeometry(0.058, 5, 3), { region: props.shiny, color, glow: 7 }, put(p[0], p[1] - 0.075, p[2], 0, 0, 0, [1, 1.25, 1]));
      }
      last = p;
    }
  };
  const front = corner(-1, -1);
  for (let i = 0; i < 3; i++) swag([front[0], front[1], lerp(-4.5, 4.5, i / 3)], [front[0], front[1], lerp(-4.5, 4.5, (i + 1) / 3)], 0.27, 7, i);
  for (const z of [-1, 1]) for (let i = 0; i < 2; i++) swag([lerp(-3.72, 3.72, i / 2), 3.2, z * 4.5], [lerp(-3.72, 3.72, (i + 1) / 2), 3.2, z * 4.5], 0.27, 7, i + z);
}

function outside(kit: Kit) {
  // Stools for people with time.
  for (const [z, turn] of [[-2.5, 0.2], [-1.55, 0.7], [1.7, 0.1], [2.6, 1.0]]) {
    const x = -3.2;
    kit.add(new THREE.CylinderGeometry(0.21, 0.19, 0.07, 14), { region: props.wood, color: '#ffe0b5' }, put(x, 0.98, z, turn));
    for (let i = 0; i < 4; i++) {
      const a = turn + (i / 4) * Math.PI * 2;
      kit.pole([x + Math.cos(a) * 0.27, 0.02, z + Math.sin(a) * 0.27], [x + Math.cos(a) * 0.13, 0.95, z + Math.sin(a) * 0.13], 0.026, { region: props.bamboo, shade: (_, y) => lerp(0.6, 1, y) }, 0.024, 5);
      const b = a + Math.PI / 2;
      kit.pole([x + Math.cos(a) * 0.22, 0.36, z + Math.sin(a) * 0.22], [x + Math.cos(b) * 0.22, 0.36, z + Math.sin(b) * 0.22], 0.014, { region: props.bamboo, shade: () => 0.8 }, 0.014, 4);
    }
  }
  // Boards leaning on both side walls, a sign and some crates.
  surfboard(kit, props.boardA, put(-1.45, 1.42, 3.62, 0.08, -0.2, 0.06, 1.05));
  surfboard(kit, props.boardB, put(-0.65, 1.36, 3.6, -0.05, -0.2, -0.05, 1));
  surfboard(kit, props.boardB, put(-1.3, 1.42, -3.62, Math.PI + 0.06, -0.2, 0.05, 1.05));
  kit.add(new THREE.PlaneGeometry(1.9, 0.48), { region: props.iceCold, glow: 0.4 }, put(1.05, 1.2, 3.17));
  kit.add(new THREE.PlaneGeometry(1.9, 0.48).rotateY(Math.PI), { region: props.iceCold, glow: 0.4 }, put(0.6, 1.2, -3.17));
  const crate = (x: number, y: number, z: number, turn: number, tint: string) => {
    const place = put(x, y, z, turn);
    for (let r = 0; r < 3; r++) {
      for (const d of [-0.24, 0.24]) {
        kit.plank(0.72, 0.13, 0.03, { region: props.wood, color: tint, shade: (_, h) => lerp(0.6, 1, Math.min(1, h * 2)) }, place.clone().multiply(put(0, 0.08 + r * 0.155, d)));
        kit.plank(0.48, 0.13, 0.03, { region: props.wood, color: tint, shade: (_, h) => lerp(0.6, 1, Math.min(1, h * 2)) }, place.clone().multiply(put(d * 1.45, 0.08 + r * 0.155, 0, Math.PI / 2)));
      }
    }
    kit.plank(0.68, 0.03, 0.46, { region: props.wood, shade: () => 0.45 }, place.clone().multiply(put(0, 0.3, 0)));
  };
  crate(1.3, 0, 3.6, 0.1, '#f2d9b0');
  crate(1.35, 0.47, 3.62, -0.15, '#d9c6a4');
  crate(0.9, 0, -3.65, 0.2, '#e6cda6');
  for (const [x, y, z] of [[1.2, 1.02, 3.55], [1.48, 1.02, 3.65], [1.3, 1.02, 3.78]]) coconut(kit, x, y, z, 0.14);
  // Garden torches left and right of the way in.
  for (const z of [-4.05, 4.05]) {
    kit.pole([-3.3, -0.2, z], [-3.3, 1.75, z], 0.035, { region: props.bamboo }, 0.04, 6);
    kit.add(new THREE.CylinderGeometry(0.1, 0.055, 0.2, 9), { region: props.mat, glow: 0.6 }, put(-3.3, 1.82, z));
    kit.add(new THREE.ConeGeometry(0.06, 0.24, 7), { region: props.shiny, color: '#ff9a3a', glow: 9 }, put(-3.3, 2.03, z));
  }
}

/** Points on a cup: how wide it is at height `y`. One metre tall altogether. */
const cupWidth = (y: number) => lerp(0.165, 0.245, y / 0.6);
const swirl = [[0.6, 0.255], [0.66, 0.262], [0.71, 0.215], [0.755, 0.2], [0.795, 0.15], [0.83, 0.125], [0.87, 0.06], [0.915, 0.012]];

/** The big one on the roof: glossy fibreglass, with neon tubes wound round it. */
function makeRoofCup() {
  const kit = new Kit();
  const SIDES = 24;
  // The body in candy stripes that wind upwards. One narrow strip per stripe.
  for (let i = 0; i < 12; i++) {
    kit.sheet(2, 6, (s, t, p) => {
      const a = -((i + s) / 12 + t * 0.16) * Math.PI * 2;
      p.set(Math.cos(a) * cupWidth(t * 0.6), t * 0.6, Math.sin(a) * cupWidth(t * 0.6));
    }, { region: props.shiny, color: i % 2 ? PURPLE : '#8c5ad6', glow: 0.35, shade: (_, y) => lerp(0.75, 1, Math.min(1, y * 4)) });
  }
  const loop = (from: number, to: number, r0: number, r1: number, finish: Finish) => kit.sheet(SIDES, 1, (s, t, p) => {
    const a = -s * Math.PI * 2;
    const r = lerp(r0, r1, t);
    p.set(Math.cos(a) * r, lerp(from, to, t), Math.sin(a) * r);
  }, finish, null, true);
  loop(0, 0.03, 0.185, 0.18, { region: props.shiny, color: '#f3e8d6' });
  // A white band with a pink heart on both sides.
  loop(0.2, 0.42, cupWidth(0.2) + 0.006, cupWidth(0.42) + 0.006, { region: props.shiny, color: '#f7eee0', glow: 0.4 });
  for (const turn of [0, Math.PI]) {
    kit.sheet(14, 3, (s, t, p) => {
      const a = s * Math.PI * 2;
      const x = 0.0062 * 16 * Math.sin(a) ** 3 * t;
      const y = 0.0062 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * t;
      const r = cupWidth(0.31 + y) + 0.012 + 0.022 * (1 - t * t);
      const b = turn + x / r;
      p.set(-Math.cos(b) * r, 0.315 + y, Math.sin(b) * r);
    }, { region: props.shiny, color: PINK, glow: 1.5 });
  }
  // Cream, piped round and round.
  kit.sheet(SIDES, 18, (s, t, p) => {
    const a = -s * Math.PI * 2;
    const k = t * (swirl.length - 1);
    const i = Math.min(swirl.length - 2, Math.floor(k));
    const f = k - i;
    const wind = 0.5 + 0.5 * Math.sin(t * 22 - a);
    const r = lerp(swirl[i][1], swirl[i + 1][1], f) * (0.88 + 0.16 * wind);
    p.set(Math.cos(a) * r, lerp(swirl[i][0], swirl[i + 1][0], f) + wind * 0.012, Math.sin(a) * r);
  }, { region: props.shiny, color: '#f8b7d4', glow: 0.45 }, null, true);
  kit.small(() => trimmings(kit));
  return kit.build();
}

/** Sprinkles, a cherry, a straw and the neon. */
function trimmings(kit: Kit) {
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4;
    const t = 0.2 + 0.6 * hash(i * 3.1);
    const r = lerp(0.235, 0.09, t);
    kit.add(new THREE.CylinderGeometry(0.006, 0.006, 0.04, 3), { region: props.shiny, color: COLOURS[i % 6], glow: 1 }, put(Math.cos(a) * r, lerp(0.68, 0.86, t), Math.sin(a) * r, a, 1.1, i));
  }
  kit.add(new THREE.SphereGeometry(0.052, 10, 7), { region: props.shiny, color: '#c0142c', glow: 0.9 }, put(0, 0.935, 0));
  kit.pole([0, 0.97, 0], [0.03, 1.07, 0.02], 0.005, { region: props.matt, color: '#4a5a2a' }, 0.004, 4);
  for (let i = 0; i < 9; i++) {
    const at = (t: number): THREE.Vector3Tuple => [0.1 + t * 0.13, 0.62 + t * 0.56, 0.04 + t * 0.03];
    kit.pole(at(i / 9), at((i + 1) / 9), 0.024, { region: props.shiny, color: i % 2 ? '#fff4e2' : '#e23c50', glow: 0.5 }, 0.024, 9);
  }
  // Neon.
  for (const [y, color] of [[0.185, '#ff4fb0'], [0.435, '#57e0d2'], [0.6, '#ff4fb0']] as const) {
    kit.add(new THREE.TorusGeometry(cupWidth(y) + 0.016, 0.0095, 4, 24).rotateX(Math.PI / 2), { region: props.shiny, color, glow: 5 }, put(0, y, 0));
  }
}

/** A shake with a straw, one metre tall. Tiny in your hand. Colours only, no textures: other things weld it to theirs. */
export function makeCup() {
  const parts: [THREE.BufferGeometry, THREE.ColorRepresentation][] = [];
  const ring = (from: number, to: number, r0: number, r1: number, color: string, sides = 16) => parts.push([new THREE.CylinderGeometry(r1, r0, to - from, sides, 1, true).translate(0, (from + to) / 2, 0), color]);
  ring(0, 0.03, 0.18, 0.18, '#f3e8d6');
  ring(0.03, 0.2, cupWidth(0.03), cupWidth(0.2), PURPLE);
  ring(0.2, 0.42, cupWidth(0.2) + 0.006, cupWidth(0.42) + 0.006, '#f7eee0');
  ring(0.27, 0.35, cupWidth(0.27) + 0.012, cupWidth(0.35) + 0.012, PINK);
  ring(0.42, 0.6, cupWidth(0.42), cupWidth(0.6), PURPLE);
  parts.push([new THREE.CircleGeometry(0.18, 16).rotateX(Math.PI / 2), '#f3e8d6']);
  parts.push([new THREE.TorusGeometry(0.247, 0.014, 6, 16).rotateX(Math.PI / 2).translate(0, 0.6, 0), '#f7eee0']);
  // Three rolls of cream and a tip.
  for (const [y, r, thick] of [[0.635, 0.155, 0.088], [0.725, 0.105, 0.072], [0.8, 0.055, 0.055]]) parts.push([new THREE.TorusGeometry(r, thick, 7, 14).rotateX(Math.PI / 2 + 0.08).translate(0, y, 0), '#f8b7d4']);
  parts.push([new THREE.ConeGeometry(0.06, 0.1, 8).translate(0, 0.88, 0), '#f8b7d4']);
  parts.push([new THREE.SphereGeometry(0.055, 9, 7).translate(-0.03, 0.93, 0.02), '#c0142c']);
  for (let i = 0; i < 7; i++) parts.push([new THREE.CylinderGeometry(0.026, 0.026, 0.09, 7).rotateZ(-0.24).translate(0.1 + i * 0.0212, 0.66 + i * 0.087, 0.03), i % 2 ? '#fff4e2' : '#e23c50']);
  return weld(parts);
}
