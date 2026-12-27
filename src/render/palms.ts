import * as THREE from 'three';
import colourUrl from '../assets/beach/palm.webp';
import bumpsUrl from '../assets/beach/palm_bumps.jpg';
import { hash, lerp } from '../utils/math';
import { palms } from '../wave/beach';
import { texture } from './assets';
import { palmSheet } from './atlas';
import { beachMaterial } from './beachMaterial';
import { castShadow, Kit, put } from './kit';
import { propRow, type ShoreRow } from './shoreRow';

const NEAR = 12; // this many are drawn with everything on, round the camera
const FAR = 58;
const HEIGHT = 11;
const HUSK = '#ffffff';

/**
 * Coconut palms. Two kinds, one straighter and one that leans far out, each in a
 * careful version for close by and a cheap one of exactly the same shape for far away.
 */
export class Palms {
  readonly rows: ShoreRow[] = [];

  constructor() {
    const material = beachMaterial({ map: texture(colourUrl, { colour: true, repeat: false }), bumps: texture(bumpsUrl, { repeat: false }), moves: 'plant' });
    for (const kind of [0, 1]) {
      const only = (id: number) => (hash(id * 4.7) < 0.55 ? 0 : 1) === kind;
      const near = propRow(makePalm(kind, true), NEAR, palms, undefined, undefined, material, { only, reach: 75 });
      const far = propRow(makePalm(kind, false), FAR, palms, undefined, undefined, material, { only, notWithin: (NEAR / 2) * palms.gap, reach: 75 });
      castShadow(near.mesh);
      near.mesh.receiveShadow = true;
      this.rows.push(near, far);
    }
  }
}

function makePalm(kind: number, fine: boolean) {
  const kit = new Kit();
  const random = (n: number) => hash(n * 1.71 + kind * 97);
  const out = kind ? 3.6 : 1.7; // how far the top leans out

  // 1. The trunk: a lazy S, fat at the foot.
  const middle = (t: number) => new THREE.Vector3(out * (kind ? t ** 1.55 : t * t) + 0.22 * Math.sin(t * 5), t * HEIGHT, 0.32 * Math.sin(t * 3.3 + kind));
  const thick = (t: number) => 0.17 + 0.09 * (1 - t) + 0.24 * Math.exp(-t * 16);
  const swing = (t: number) => 0.22 * t * t; // metres in the wind
  const rings = fine ? 12 : 3;
  const ring = new THREE.Vector3();
  kit.sheet(fine ? 9 : 5, rings, (s, t, p) => {
    const a = s * Math.PI * 2;
    const lump = 1 + 0.05 * Math.sin(t * HEIGHT * 7.8 + a) * (fine ? 1 : 0);
    ring.copy(middle(t));
    p.set(ring.x - Math.cos(a) * thick(t) * lump, ring.y, ring.z + Math.sin(a) * thick(t) * lump);
  }, { region: palmSheet.bark, shade: (_, y) => lerp(0.6, 1, Math.min(1, y / 1.2)) * lerp(1, 0.55, Math.max(0, y - 9) / 2), wind: (_, y) => swing(y / HEIGHT) }, null, true);

  // 2. Hanging down from the top: dead leaves, then the green ones, the youngest straight up.
  const top = middle(1);
  const wood = { region: palmSheet.husk, color: HUSK, shade: () => 0.5, wind: swing(1) };
  if (fine) kit.add(new THREE.SphereGeometry(0.34, 6, 4), wood, put(top.x, top.y + 0.1, top.z, 0, 0, 0, [1, 1.7, 1]));
  const DEAD = 5;
  const GREEN = 19;
  for (let i = 0; i < DEAD + GREEN; i++) {
    const dead = i < DEAD;
    const age = dead ? 0 : (i - DEAD) / (GREEN - 1); // 0 old and drooping, 1 young
    const turn = i * 2.4 + random(i) * 0.7; // the golden angle: leaves never grow right above each other
    const long = dead ? lerp(2.7, 3.6, random(i + 30)) : lerp(5.2, 6.1, random(i + 30)) * lerp(1, 0.78, age ** 3);
    const start = dead ? lerp(-0.75, -1.15, random(i + 50)) : lerp(-0.3, 1.12, age ** 0.8) + (random(i + 50) - 0.5) * 0.25;
    const droop = dead ? 0.55 : lerp(1.25, 1.2, age);
    const roll = (random(i + 70) - 0.5) * 0.7;
    frond(kit, fine, { x: top.x, y: top.y + (dead ? -0.12 : age * 0.3), z: top.z, turn, long, start, droop, roll, dead, age, swing: swing(1) });
  }

  // 3. Coconuts, where the leaves start.
  if (fine) {
    kit.small(() => {
      for (let i = 0; i < 5; i++) {
        const a = i * 1.35 + random(i + 90);
        kit.add(new THREE.SphereGeometry(0.17, 6, 4), { region: palmSheet.nut, shade: () => 0.7, wind: swing(1) },
          put(top.x + Math.cos(a) * 0.34, top.y - 0.22 - 0.16 * random(i + 95), top.z + Math.sin(a) * 0.34, a, 0.4, 0, [1, 1.2, 1]));
      }
    });
  }
  return kit.build();
}

interface Frond { x: number; y: number; z: number; turn: number; long: number; start: number; droop: number; roll: number; dead: boolean; age: number; swing: number }

/** One leaf: it arches over, and its leaflets hang down on both sides like a roof. */
function frond(kit: Kit, fine: boolean, f: Frond) {
  const steps = fine ? 6 : 3;
  // Walk along the rib first, a little steeper down every step.
  const rib: [number, number][] = [[0, 0]];
  const FINE = 32;
  for (let i = 1; i <= FINE; i++) {
    const s = i / FINE;
    const angle = f.start - f.droop * s ** 1.25;
    const [r, y] = rib[i - 1];
    rib.push([r + (Math.cos(angle) * f.long) / FINE, y + (Math.sin(angle) * f.long) / FINE]);
  }
  const wide = f.long * (f.dead ? 0.13 : 0.2);
  const c = Math.cos(f.turn);
  const s0 = Math.sin(f.turn);
  kit.sheet(steps, 2, (s, t, p) => {
    const [r, y] = rib[Math.round(s * FINE)];
    const side = (t - 0.5) * 2;
    const hang = lerp(0.35, 1.0, s) + side * f.roll * s; // how steep the roof is
    const w = side * wide * Math.cos(hang);
    p.set(f.x + c * r - s0 * w, f.y + y - Math.abs(side) * wide * Math.sin(hang), f.z + s0 * r + c * w);
  }, {
    region: f.dead ? palmSheet.dead : palmSheet.frond,
    // Dark down in the crown, and the old leaves below lie in the shade of the others.
    shade: (x, _, z) => lerp(0.42, 1, Math.min(1, Math.hypot(x - f.x, z - f.z) / 2.2)) * lerp(0.72, 1, f.age),
    color: f.dead ? '#ffffff' : new THREE.Color('#d8d894').lerp(new THREE.Color('#ffffff'), Math.min(1, 0.3 + f.age)),
    wind: (x, y, z) => f.swing + 0.05 * Math.hypot(x - f.x, y - f.y, z - f.z) ** 1.25,
    thin: f.dead ? 0.3 : 0.85,
  });
}
