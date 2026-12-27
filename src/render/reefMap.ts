import * as THREE from 'three';
import { tuning } from '../tuning';
import { hash, lerp, smoothstep } from '../utils/math';
import { depthAt } from '../wave/ground';
import { BOULDER } from './reefShapes';

/**
 * Where everything on the sea floor is. One piece of coast, `TILE` metres long, comes
 * round again and again: that is longer than you can see under water.
 *
 * `out` is metres out from the waterline, `z` along the coast from the middle of the piece.
 */
export const TILE = 160;
/** The sea floor starts here, lying a finger's breadth on top of the beach strip of scenery.ts and fading into it. */
export const FROM = 1.5;
/** Beyond this there is only sand, too deep to see. */
export const TO = 340;

export interface Rock {
  kind: number;
  out: number; z: number; y: number;
  wide: number; tall: number;
  turn: number;
}

const wave = (n: number, z: number) => Math.sin((z / TILE) * Math.PI * 2 * n);

/** Height of the bottom: the depth the game knows, with soft hills and hollows that are only for looks. */
export function floorAt(out: number, z: number) {
  const depth = depthAt(tuning.coast.shore - out);
  const hills = 0.5 * wave(2, z + out * 0.4) * Math.sin(out * 0.05) + 0.3 * wave(5, z - out * 0.7 + 9) + 0.2 * Math.sin(out * 0.21 + 2 * wave(1, z));
  return -depth + hills * Math.min(1.3, depth * 0.09) + 0.05 * (1 - smoothstep(12, 18, out));
}

/** How much of the bottom is reef here, 0..1. Most of it lies where the waves break. */
export function reefAt(out: number, z: number) {
  const belt = smoothstep(120, 175, out) * (1 - smoothstep(290, 335, out)) * 0.5 + smoothstep(45, 80, out) * 0.12;
  const patches = 0.5 + 0.28 * wave(3, z + out * 0.9) + 0.26 * Math.sin(out * 0.085 + 2.2 * wave(1, z)) + 0.2 * wave(7, z - out * 1.3);
  return smoothstep(0.62, 1.05, patches + belt) * smoothstep(30, 65, out); // clean sand by the beach
}

/** Rocks stay out of your way: nothing comes nearer to the surface than you ever dive. */
const roomFor = (depth: number) => (depth < 4.6 ? Math.min(0.5, depth * 0.3) : Math.min(8.5, Math.max(0.5, depth - 4.6)));

/** Big heads, each with a family of smaller rocks round its foot, and boulders in the shallows. */
export function placeRocks(): Rock[] {
  const rocks: Rock[] = [];
  const add = (kind: number, out: number, z: number, wide: number, tall: number, seed: number) => {
    if (out < 17 || out > TO - 8) return;
    const depth = depthAt(tuning.coast.shore - out);
    const height = Math.min(tall, roomFor(depth));
    z = ((((z + TILE / 2) % TILE) + TILE) % TILE) - TILE / 2;
    rocks.push({ kind, out, z, wide: Math.min(wide, height * 2.6), tall: height, turn: hash(seed * 4.7) * 6.3, y: floorAt(out, z) - height * 0.08 });
  };
  const heads: { out: number; z: number }[] = [];
  for (let i = 0; heads.length < 40 && i < 900; i++) {
    const out = lerp(48, TO - 15, hash(i * 1.37) ** 0.72);
    const z = (hash(i * 2.91) - 0.5) * TILE;
    const near = heads.some((h) => Math.hypot(h.out - out, Math.min(Math.abs(h.z - z), TILE - Math.abs(h.z - z))) < 15);
    if (near || reefAt(out, z) < 0.15 + 0.3 * hash(i * 5.3)) continue;
    heads.push({ out, z });
    const depth = depthAt(tuning.coast.shore - out);
    const tall = lerp(0.24, 0.5, hash(i * 7.7)) * depth;
    const wide = tall * lerp(0.75, 1.25, hash(i * 9.1));
    add(i % 3, out, z, wide, tall, i);
    const family = 3 + Math.floor(hash(i * 3.3) * 4);
    for (let k = 0; k < family; k++) {
      const seed = i * 13 + k * 3.1;
      const a = hash(seed) * 6.3;
      const away = wide * lerp(0.75, 1.5, hash(seed * 1.7));
      const part = lerp(0.2, 0.55, hash(seed * 2.3));
      add(k % 2 ? 2 : i % 3, out + Math.cos(a) * away, z + Math.sin(a) * away, wide * part, tall * part * 0.9, seed);
    }
  }
  // Lone boulders, in loose groups.
  for (let i = 0; i < 95; i++) {
    const group = Math.floor(i / 5);
    const out = lerp(18, 150, hash(group * 8.3) ** 1.4) + (hash(i * 3.7) - 0.5) * 13;
    const z = (hash(group * 4.9) - 0.5) * TILE + (hash(i * 6.1) - 0.5) * 16;
    const wide = lerp(0.35, 1.5, hash(i * 2.7) ** 2) * lerp(1, 1.5, smoothstep(30, 100, out));
    add(BOULDER, out, z, wide, wide * lerp(0.7, 1.1, hash(i * 9.7)), i + 500);
  }
  return rocks;
}

/**
 * A small map of the whole piece, read by the sand's shader. Red: how much rubble and
 * dead coral lies among the sand. Green: how much light still gets there, which makes
 * the soft dark ring at the foot of every rock.
 */
export function drawMap(rocks: Rock[]) {
  const [w, h] = [512, 256];
  const rubble = new Float32Array(w * h);
  const light = new Float32Array(w * h).fill(1);
  const toOut = (i: number) => FROM + ((i + 0.5) / w) * (TO - FROM);
  const toZ = (j: number) => ((j + 0.5) / h - 0.5) * TILE;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) rubble[j * w + i] = reefAt(toOut(i), toZ(j)) ** 2 * 0.62;
  for (const r of rocks) {
    const reach = r.wide * 1.9;
    const [si, sj] = [(w / (TO - FROM)), h / TILE];
    const ci = (r.out - FROM) * si;
    const cj = (r.z / TILE + 0.5) * h;
    for (let j = Math.floor(cj - reach * sj); j <= cj + reach * sj; j++) {
      for (let i = Math.max(0, Math.floor(ci - reach * si)); i <= Math.min(w - 1, ci + reach * si); i++) {
        const away = Math.hypot((i + 0.5 - ci) / si, (j + 0.5 - cj) / sj) / r.wide;
        const at = (((j % h) + h) % h) * w + i;
        light[at] *= lerp(0.3, 1, smoothstep(0.7, 1.55, away));
        rubble[at] = Math.max(rubble[at], (1 - smoothstep(0.95, 1.8, away)) * 0.85);
      }
    }
  }
  const data = new Uint8Array(w * h * 4);
  for (let k = 0; k < w * h; k++) {
    data[k * 4] = rubble[k] * 255;
    data[k * 4 + 1] = light[k] * 255;
    data[k * 4 + 3] = 255;
  }
  const map = new THREE.DataTexture(data, w, h);
  map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}
