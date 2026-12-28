import * as THREE from 'three';
import { tuning } from '../tuning';
import { lerp, smoothstep } from '../utils/math';
import type { Player } from '../player/player';
import type { Sea } from '../wave/sea';
import { depthAt } from '../wave/ground';
import { makeSlice, type Wave } from '../wave/wave';
import type { WaterLook } from './waterMaterial';

/**
 * Rows of points across the waves, metres from the middle. Close together near you,
 * further apart in the distance, and then on to the horizon.
 */
const ROW = 1.25;
const JUMP = ROW * 4; // the grid follows you in steps of this, so that all rows but the furthest keep landing on the same places
const ROWS = (() => {
  const half = [136, 146, 160, 180, 205, 240, 285, 350, 450, 620, 900, 1330];
  for (let z = ROW; z <= 45; z += ROW) half.push(z);
  for (let z = 45 + ROW * 2; z <= 75; z += ROW * 2) half.push(z);
  for (let z = 80; z <= 130; z += JUMP) half.push(z);
  return [...half.map((z) => -z), 0, ...half].sort((a, b) => a - b);
})();

/**
 * Lines of points down the coast. The nearest wave sits at u = 0 and gets the finest
 * ones. Waves further away get fewer, and so do the low swells in between.
 */
const REACH = 3; // waves drawn each way. The next one would be lost in the haze
const { spacing } = tuning.sea;
const COLUMNS = (() => {
  const nearest = [-19, -16, -13.4, -11, -8.8, -6.8, -5, -3.5, -2.2, -1.2, -0.5, 0, 0.35, 0.75, 1.2, 1.7, 2.25, 2.85, 3.5, 4.2, 4.95, 5.75, 6.6, 7.5, 8.45, 9.45, 10.5, 11.6, 12.8, 14.1, 15.5, 17, 18.7];
  const next = [-22, -16, -11, -7, -4, -1.7, -0.5, 0, 0.7, 1.6, 2.7, 4, 5.4, 7, 8.8, 11, 13.5, 16.5, 20];
  const far = [-18, -8, -2, 0, 2.2, 5, 9, 15];
  const swell = [-14, -5, 5, 14];
  const lines = [...nearest];
  for (let u = -78.5; u <= -21; u += 3) lines.push(u);
  for (let u = 21.6; u <= 80; u += 3) lines.push(u);
  for (let k = 1; k <= REACH; k++) {
    for (const side of [-1, 1]) {
      lines.push(...(k === 1 ? next : far).map((u) => side * k * spacing + u));
      if (k > 1) lines.push(...swell.map((u) => side * (k - 0.5) * spacing + u));
      if (k === 1) for (let u = 84; u <= 103; u += 4.5) lines.push(side * u);
    }
  }
  lines.push(-1330, -900, -620, -470, 470, 620, 900, 1330);
  return lines.sort((a, b) => a - b);
})();

/** Which wave and which in-between swell each column belongs to never changes, so work it out once. */
const COLUMN_INFO = COLUMNS.map((u, i) => {
  const k = Math.round(u / spacing);
  const du = u - k * spacing; // metres in front of that wave's crest
  const m = Math.floor(u / spacing);
  const swell = Math.exp(-(((u - (m + 0.5) * spacing) / tuning.sea.betweenThickness) ** 2));
  const near = Math.abs(k) <= REACH;
  return {
    k, du, m,
    slice: near ? k + REACH : 0, // which of the waves in `slices`
    swell: swell > 0.0005 ? swell : 0,
    onWave: near && du > -45 && du < 45, // beyond this a wave is too flat to see
    onFace: k === 0 ? smoothstep(-7, 0, du) * (1 - smoothstep(9, 18, du)) : 0,
    ripples: 1 - smoothstep(60, 82, Math.abs(u)),
    // Water is drawn out long as it goes up the face, and bunches up again behind the crest.
    stretch: !near ? 0 : du > 0 ? (1 - Math.min(1, du / 15)) ** 1.35 : 1 - smoothstep(0, 27, -du),
    lace: near && du < 6 ? (1 - smoothstep(4, 62, -du)) * (1 - smoothstep(0, 6, du)) : 0, // foam a broken wave leaves behind it
    across: 1 / ((COLUMNS[i + 1] ?? u) - (COLUMNS[i - 1] ?? u)), // to measure slopes with
  };
});

/** 0..1 as a byte. */
const byte = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : v * 255 + 0.5);

/**
 * The water. Every frame we ask `Sea` for the height at each grid point, so
 * what you see is exactly the surface the physics uses. The grid only carries the big
 * shapes: ripples, foam and light are drawn by the graphics chip, see waterShader.ts.
 *
 * Only broken water is built up higher than the physics says: a real one is a wall.
 * Never close to you or the camera, though.
 */
export class WaveMesh {
  readonly mesh: THREE.Mesh;
  private position = grid(3, Float32Array);
  private slope = grid(2, Float32Array);
  private foam = grid(4, Uint8Array); // broken, old lace, depth, stretch: see waterShader.ts
  private face = grid(4, Uint8Array); // height, hidden sky, under the lip, light
  private waves: (Wave | undefined)[] = []; // from REACH places further out to REACH places nearer the beach
  private slices = Array.from({ length: REACH * 2 + 1 }, makeSlice); // each of them, cut along the current row
  private tapers = new Float32Array(REACH * 2 + 1); // 0..1 how far into its white water we are
  private swells = new Float32Array(REACH * 2 + 1); // height of the swells in between
  private depths = new Float32Array(COLUMNS.length);

  constructor(
    private sea: Sea,
    private look: WaterLook,
  ) {
    const cols = COLUMNS.length;
    const index: number[] = [];
    for (let r = 0; r < ROWS.length - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = a + cols;
        // Alternate the diagonal so that the triangles do not all lean one way.
        if ((r + c) % 2) index.push(a, b, a + 1, b, b + 1, a + 1);
        else index.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('slope', this.slope);
    geometry.setAttribute('foam', this.foam);
    geometry.setAttribute('face', this.face);
    geometry.setIndex(index);

    this.mesh = new THREE.Mesh(geometry, look.material('SEA'));
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; // it is always on screen
    this.mesh.renderOrder = 1; // after the sea floor, before the foam and spray that lie on top
  }

  /** `lookZ` is -1..1, how much the camera faces down the line: most of the fine rows go where you look. */
  update(dt: number, player: Player, lookZ: number, camera: THREE.Vector3) {
    const base = Math.floor((player.z + lookZ * 26) / JUMP) * JUMP;
    this.look.update(dt, base, camera);
    this.mesh.position.z = base;
    this.shape(base, player);
    this.tilt();
    this.position.needsUpdate = this.slope.needsUpdate = this.foam.needsUpdate = this.face.needsUpdate = true;
  }

  private shape(base: number, player: Player) {
    const { sea, slices, waves, swells, depths, tapers } = this;
    const { wave } = sea;
    const { eye, cues } = this.look;
    const hitBy = player.u >= 0 ? 0 : -1; // the wave that will reach you next
    const pos = this.position.array as Float32Array;
    const foam = this.foam.array as Uint8Array;
    const face = this.face.array as Uint8Array;
    for (let k = -REACH; k <= REACH; k++) waves[k + REACH] = sea.at(k);
    for (let c = 0; c < COLUMNS.length; c++) depths[c] = depthAt(COLUMNS[c] + wave.x);

    let i = 0;
    let j = 0;
    for (const row of ROWS) {
      const z = base + row;
      const s = z - wave.pocketZ;
      for (let k = 0; k < waves.length; k++) {
        const w = waves[k];
        if (w) w.slice(z - w.pocketZ, slices[k]);
        // The breaking end of the white water comes to a point.
        const past = w ? w.fold(z - w.pocketZ) : 0;
        tapers[k] = Math.max(1 - smoothstep(-9, 0.5, past), smoothstep(8, 20, past));
        swells[k] = sea.betweenHeight((k - REACH + 0.5) * spacing, z);
      }
      const roof = wave.tube > 0 && s > -4 ? wave.tube * smoothstep(0.35, 0.95, wave.lipProgress(s)) : 0;
      const landing = roof * smoothstep(0.8, 1, wave.lipProgress(s)); // the lip of a tube hits the water here
      const pocket = wave.pocketness(s) * (1 - slices[REACH].foam) * wave.breaking * wave.amount;
      const danger = (1 - smoothstep(-6, 5, s)) * smoothstep(-65, -30, s);
      const bulge = 1 + 0.13 * Math.sin(z * 0.83 + wave.x * 0.21) + 0.09 * Math.sin(z * 1.9 - wave.x * 0.33); // the foot of broken water is never a straight line
      const rippled = Math.abs(row) < 100;

      for (let c = 0; c < COLUMNS.length; c++) {
        const u = COLUMNS[c];
        const info = COLUMN_INFO[c];
        const { du } = info;
        const sl = slices[info.slice];
        const w = info.onWave ? waves[info.slice] : undefined;
        let thrown = 0;
        let own = w ? w.heightInSlice(du, sl) : 0;
        if (w && sl.foam > 0.02 && du > 0) {
          const room = Math.min(Math.hypot(u - eye.x, z - eye.z), Math.hypot(u - player.u, z - player.z));
          own = Math.max(own, wall((du / sl.width) * (bulge + 0.55 * (1 - tapers[info.slice])), sl.crest) * sl.foam * smoothstep(3, 9, room));
          // Froth it has thrown out ahead of itself, onto water that is still flat.
          thrown = sl.foam * tapers[info.slice] * bump((du - sl.width * 0.75) / 5.5) * (0.35 + bulge * 0.4);
        }
        const between = info.swell > 0 ? info.swell * (swells[info.m + REACH] || 0) : 0;
        const ripples = rippled && info.ripples > 0 ? info.ripples * sea.chop(u, z, own / (sl.crest + 0.01)) : 0;
        const h = own + between + ripples;
        const splash = landing > 0 && info.k === 0 ? landing * bump((u - wave.lipThrow - 0.9) / 3.2) : 0;
        pos[i] = u;
        pos[i + 1] = h + splash * 0.9;
        pos[i + 2] = row;
        i += 3;

        const crest = sl.crest / wave.height0;
        const high = own / wave.height0 + between * 0.06;
        // White on top and in front. Behind it the water is already clear again, but for the lace.
        const foot = lerp(0.34, 0.01, info.onWave ? tapers[info.slice] : 1); // near that point only the upper part is white
        const broken = info.onWave ? sl.foam * smoothstep(foot, foot + 0.19, high) * smoothstep(-9, -3, du) : 0;
        const lace = Math.max(sl.foam * info.lace, thrown) * Math.min(1, crest * 3);
        foam[j] = byte(Math.max(broken, splash));
        foam[j + 1] = byte(lace * 0.75);
        foam[j + 2] = byte(Math.sqrt(Math.max(0, h + depths[c])) / 4);
        foam[j + 3] = byte(sl.steep * info.stretch);
        const covered = roof > 0 && info.k === 0 && u > -0.4 && u < wave.lipThrow * 1.05 ? roof * (1 - smoothstep(0.95, 1.05, u / wave.lipThrow)) : 0;
        face[j] = byte(Math.max(high, splash * 0.3));
        face[j + 1] = du > 0 && info.onWave ? byte((0.5 * (sl.crest - h)) / Math.max(du, 1)) : 0;
        face[j + 2] = byte(covered);
        let light = 0;
        if (info.onFace) light = info.onFace * (pocket * (0.3 + 0.7 * cues.pocket) - cues.behind * danger);
        // A wall that is about to hit you throws its shadow on the water ahead of it.
        if (info.k === hitBy && du > 5) light -= cues.dive * sl.foam * smoothstep(5, 8, du) * (1 - smoothstep(16, 27, du));
        face[j + 3] = byte(0.5 + light * 0.5);
        j += 4;
      }
    }
  }

  /** Which way the surface leans, from the heights of the neighbours. */
  private tilt() {
    const pos = this.position.array as Float32Array;
    const slope = this.slope.array as Float32Array;
    const cols = COLUMNS.length;
    for (let r = 0; r < ROWS.length; r++) {
      const below = Math.max(0, r - 1);
      const above = Math.min(ROWS.length - 1, r + 1);
      const along = 1 / (ROWS[above] - ROWS[below]);
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const left = c ? i - 1 : i;
        const right = c < cols - 1 ? i + 1 : i;
        slope[i * 2] = (pos[right * 3 + 1] - pos[left * 3 + 1]) * COLUMN_INFO[c].across;
        slope[i * 2 + 1] = (pos[(above * cols + c) * 3 + 1] - pos[(below * cols + c) * 3 + 1]) * along;
      }
    }
  }
}

/** 1 in the middle, 0 from one step away. */
const bump = (d: number) => (d > 1 || d < -1 ? 0 : (1 - d * d) ** 2);

/** Broken water stands up like a wall: nearly level on top, and then a steep front. `t` as in `Wave.heightInSlice`. */
const wall = (t: number, crest: number) => crest * 0.96 * (1 - smoothstep(0.22, 0.62, t));

function grid(size: number, Kind: typeof Float32Array | typeof Uint8Array) {
  const array = new Kind(ROWS.length * COLUMNS.length * size);
  return new THREE.BufferAttribute(array, size, Kind === Uint8Array).setUsage(THREE.DynamicDrawUsage);
}
