import * as THREE from 'three';
import { damp, hash, lerp, smoothstep } from '../utils/math';
import type { Player } from '../player/player';
import type { Sea } from '../wave/sea';
import { makeSlice } from '../wave/wave';
import type { WaterLook } from './waterMaterial';

const ROW = 0.6; // metres between slices of the lip
const ROWS = 72;
const ROOT = 2; // points on the back of the wave, where the lip grows out of it
const OUTSIDE = 16; // steps from the crest to the edge, over the top
const INSIDE = 14; // and back again underneath
const COLS = ROOT + OUTSIDE + 1 + INSIDE;

/**
 * The lip: a thick sheet of water spilling off the crest, or thrown right over in a
 * barrel. Its underside is exactly the roof the physics knows (`Wave.roof`), the outside
 * lies on top of that. So it is one closed skin: up from the back of the wave, over the
 * top, round the edge, and back to the crest underneath.
 *
 * The white water behind it is part of the water itself, see waveMesh.ts.
 */
export class Whitewater {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private position = grid(3, Float32Array);
  private normal = grid(3, Float32Array);
  private lip = grid(4, Float32Array); // along the arc, closeness to the edge, inside or not, metres from the crest
  private foam = grid(4, Uint8Array); // the same as in waveMesh.ts
  private face = grid(4, Uint8Array);
  private slice = makeSlice();

  constructor(
    private sea: Sea,
    private player: Player,
    private look: WaterLook,
  ) {
    const index: number[] = [];
    for (let r = 0; r < ROWS - 1; r++) {
      for (let c = 0; c < COLS - 1; c++) {
        const a = r * COLS + c;
        index.push(a, a + 1, a + COLS, a + COLS, a + 1, a + COLS + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('normal', this.normal);
    geometry.setAttribute('lip', this.lip);
    geometry.setAttribute('foam', this.foam);
    geometry.setAttribute('face', this.face);
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, look.material('LIP'));
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2; // on top of the water
  }

  private get wave() {
    return this.sea.wave;
  }

  /** `cameraInside` is 0..1: whether we are looking from under the lip or from outside. */
  update(dt: number, cameraInside: number) {
    // Seen from outside, a surfer behind the curtain would vanish. Turn it to glass.
    const p = this.player;
    const hidden = !p.airborne && this.wave.tube > 0 && p.u < this.wave.lipThrow && p.ahead < this.wave.lipStart;
    const { material } = this.mesh;
    material.opacity = lerp(material.opacity, hidden && cameraInside < 0.8 ? 0.35 : 1, damp(10, dt));
    this.mesh.position.z = this.look.base;
    this.shape();
    this.turn();
    this.position.needsUpdate = this.normal.needsUpdate = this.lip.needsUpdate = this.foam.needsUpdate = this.face.needsUpdate = true;
  }

  private shape() {
    const { wave, slice: sl } = this;
    const { base } = this.look;
    const pos = this.position.array as Float32Array;
    const lip = this.lip.array as Float32Array;
    const foam = this.foam.array as Uint8Array;
    const face = this.face.array as Uint8Array;
    const first = Math.ceil((wave.pocketZ + wave.lipStart) / ROW) * ROW;
    const { tube } = wave;

    for (let r = 0; r < ROWS; r++) {
      const z = first - r * ROW;
      const s = z - wave.pocketZ;
      wave.slice(s, sl);
      // Sinks away with a dying wave, and goes under where the white water takes over.
      const sink = 1 - wave.amount + 2.2 * smoothstep(0.35, 0.8, sl.foam);
      const progress = wave.lipProgress(s) * (1 - smoothstep(0.3, 0.75, sl.foam)) * (1 - smoothstep(ROWS - 12, ROWS - 1, r));
      const reach = Math.max(0.002, progress * (1 + 0.13 * (ragged(z) - 0.5) * (1 - 0.4 * tube))); // a torn edge
      const root = Math.min(1, progress * 5) * lerp(0.45, 0.85, tube); // how thick it is at the crest
      let walked = 0;

      for (let c = 0; c < COLS; c++) {
        const i = r * COLS + c;
        const outside = c - ROOT;
        const inside = outside > OUTSIDE;
        let x: number;
        let y: number;
        let along = 0; // of the way round its arc
        if (outside < 0) {
          x = outside * 1.1;
          y = wave.heightInSlice(x, sl) + (outside === -1 ? root * 0.55 : -0.12);
        } else {
          along = inside ? (COLS - 1 - c) / INSIDE : outside / OUTSIDE;
          // A round roof needs its points spaced by angle, or its steep end looks jagged.
          const step = along * reach;
          const t = lerp(step, Math.sin((step * Math.PI) / 2), tube);
          x = t * wave.lipThrow;
          y = wave.sheetHeight(Math.min(t, 1), sl.crest) + 0.03;
          if (!inside) {
            // Out from the roof, square to it.
            const dt = 0.01;
            const ahead = Math.min(1, t + dt);
            const dx = (ahead - (t - dt)) * wave.lipThrow;
            const dy = wave.sheetHeight(ahead, sl.crest) - wave.sheetHeight(Math.max(0, t - dt), sl.crest);
            const thick = (root * lerp(1, 0.22, along)) / Math.hypot(dx, dy);
            x -= dy * thick;
            y += dx * thick;
          }
          if (c === COLS - 1) { // the end tucks in behind the face, so that you never see between them
            x = -0.4;
            y -= 0.5;
          }
        }
        if (outside > 0 && !inside) walked += Math.hypot(x - pos[i * 3 - 3], y - sink - pos[i * 3 - 2]);
        pos[i * 3] = x;
        pos[i * 3 + 1] = y - sink;
        pos[i * 3 + 2] = z - base;
        lip[i * 4] = along * reach;
        lip[i * 4 + 1] = along;
        lip[i * 4 + 2] = inside ? 1 : 0;
        lip[i * 4 + 3] = inside ? walked * along : walked;
        foam[i * 4] = sl.foam * 255;
        foam[i * 4 + 1] = 0;
        foam[i * 4 + 2] = 255;
        foam[i * 4 + 3] = sl.steep * 255;
        face[i * 4] = Math.min(1, y / wave.height0) * 255;
        face[i * 4 + 1] = 0;
        face[i * 4 + 2] = inside ? tube * smoothstep(0.35, 0.95, progress) * 255 : 0;
        face[i * 4 + 3] = 128;
      }
    }
  }

  /** Which way each point faces, from its neighbours. */
  private turn() {
    const pos = this.position.array as Float32Array;
    const out = this.normal.array as Float32Array;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const i = (r * COLS + c) * 3;
        const a0 = c ? i - 3 : i;
        const a1 = c < COLS - 1 ? i + 3 : i;
        const b0 = r ? i - COLS * 3 : i;
        const b1 = r < ROWS - 1 ? i + COLS * 3 : i;
        const ax = pos[a1] - pos[a0], ay = pos[a1 + 1] - pos[a0 + 1], az = pos[a1 + 2] - pos[a0 + 2];
        const bx = pos[b1] - pos[b0], by = pos[b1 + 1] - pos[b0 + 1], bz = pos[b1 + 2] - pos[b0 + 2];
        const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
        const size = Math.hypot(x, y, z) || 1;
        out[i] = x / size;
        out[i + 1] = y / size;
        out[i + 2] = z / size;
      }
    }
  }
}

/** Random but smooth along the coast, 0..1: some bits of the edge hang lower than others. */
function ragged(z: number) {
  const at = z / 1.7;
  const cell = Math.floor(at);
  const wide = lerp(hash(cell), hash(cell + 1), smoothstep(0, 1, at - cell));
  return wide * 0.8 + hash(Math.round(z / ROW) + 0.5) * 0.2;
}

function grid(size: number, Kind: typeof Float32Array | typeof Uint8Array) {
  return new THREE.BufferAttribute(new Kind(ROWS * COLS * size), size, Kind === Uint8Array).setUsage(THREE.DynamicDrawUsage);
}
