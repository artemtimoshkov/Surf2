import * as THREE from 'three';
import { tuning } from '../tuning';
import { damp, hash, lerp, smoothstep } from '../utils/math';
import type { Player } from '../player/player';
import type { Sea } from '../wave/sea';
import { makeSlice } from '../wave/wave';
import { palette } from './palette';

const LIP_ROW = 1; // metres between slices of the lip
const LIP_ROWS = 38;
const LIP_SEGMENTS = 12;

const PUFF_ROW = 1.5;
const PUFF_ROWS = 34;
const PUFFS_PER_ROW = 5;
const PUFF_WAVES = [-1, 0, 1]; // the wave you are on or nearest to, and its neighbours

/**
 * The breaking part of the wave, decoration on top of the height function:
 *   - the lip: a sheet of water spilling off the crest, or thrown right over in a barrel
 *   - puffs: chunky foam balls tumbling where the wave has already broken
 */
export class Whitewater {
  readonly group = new THREE.Group();
  private lipMaterials: THREE.MeshLambertMaterial[];
  private lipPos: THREE.BufferAttribute;
  private lipCol: THREE.BufferAttribute;
  private puffs: THREE.InstancedMesh;
  private slice = makeSlice();
  private dummy = new THREE.Object3D();
  private tint = new THREE.Color();

  constructor(
    private sea: Sea,
    private player: Player,
  ) {
    const cols = LIP_SEGMENTS + 1;
    const geo = new THREE.BufferGeometry();
    this.lipPos = new THREE.BufferAttribute(new Float32Array(LIP_ROWS * cols * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.lipCol = new THREE.BufferAttribute(new Float32Array(LIP_ROWS * cols * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.lipPos);
    geo.setAttribute('color', this.lipCol);
    const index: number[] = [];
    for (let r = 0; r < LIP_ROWS - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        index.push(a, a + cols, a + 1, a + cols, a + cols + 1, a + 1);
      }
    }
    geo.setIndex(index);
    // Bright outside, dark inside: that contrast is what makes a barrel look hollow.
    const sheet = { vertexColors: true, flatShading: true, transparent: true };
    this.lipMaterials = [
      new THREE.MeshLambertMaterial({ ...sheet, side: THREE.BackSide, emissive: palette.waterFace, emissiveIntensity: 0.18 }),
      new THREE.MeshLambertMaterial({ ...sheet, side: THREE.FrontSide, color: '#3f8f9c', emissive: palette.waterDeep, emissiveIntensity: 0.16 }),
    ];
    const sheets = this.lipMaterials.map((material) => new THREE.Mesh(geo, material));
    for (const mesh of sheets) mesh.frustumCulled = false;

    this.puffs = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshLambertMaterial({ color: palette.foamBall, emissive: palette.foamShade, emissiveIntensity: 0.05, flatShading: true }),
      PUFF_ROWS * PUFFS_PER_ROW * PUFF_WAVES.length,
    );
    this.puffs.frustumCulled = false;
    this.group.add(...sheets, this.puffs);
  }

  private get wave() {
    return this.sea.wave;
  }

  /** `cameraInside` is 0..1: whether we are looking from under the lip or from outside. */
  update(dt: number, cameraInside: number) {
    // Seen from outside, a surfer behind the curtain would vanish. Turn it to glass.
    const p = this.player;
    const hidden = !p.airborne && this.wave.tube > 0 && p.u < this.wave.lipThrow && p.ahead < this.wave.lipStart;
    const opacity = hidden && cameraInside < 0.8 ? 0.35 : 1;
    for (const m of this.lipMaterials) m.opacity = lerp(m.opacity, opacity, damp(10, dt));
    this.updateLip();
    this.updatePuffs();
  }

  private updateLip() {
    const { wave } = this;
    const pos = this.lipPos.array as Float32Array;
    const col = this.lipCol.array as Float32Array;
    const first = Math.ceil((wave.pocketZ + wave.lipStart) / LIP_ROW) * LIP_ROW;
    this.group.position.z = first; // keeps vertex numbers small

    let i = 0;
    for (let r = 0; r < LIP_ROWS; r++) {
      const z = first - r * LIP_ROW;
      const s = z - wave.pocketZ;
      const sl = wave.slice(s, this.slice);
      const progress = wave.lipProgress(s);
      for (let c = 0; c <= LIP_SEGMENTS; c++) {
        // `progress` is how much of the arc has happened yet at this slice.
        // A round roof needs its points spaced by angle, or its steep end looks jagged.
        const along = (c / LIP_SEGMENTS) * progress;
        const t = lerp(along, Math.sin((along * Math.PI) / 2), wave.tube);
        const jitter = (hash(Math.round(z) * 9 + c) - 0.5) * 0.35 * t * (1 - wave.tube * 0.6);
        pos[i] = t * wave.lipThrow + jitter;
        pos[i + 1] = wave.sheetHeight(t, sl.crest) + 0.05 - (1 - wave.amount); // sinks away with a dying wave
        pos[i + 2] = z - first;
        // White where it lands and along the rim of the mouth, water colours in between.
        const rim = wave.tube * (1 - smoothstep(0.1, 0.55, progress));
        const white = Math.max(rim, smoothstep(0.5 + wave.tube * 0.3, 1, c / LIP_SEGMENTS + sl.foam * 0.5));
        // Streaks down the sheet, pinned to the water so they rush past.
        const streak = lerp(0.8, 0.62, wave.tube) + lerp(0.2, 0.4, wave.tube) * hash(Math.round(z) * 17 + (c >> 2));
        this.tint.lerpColors(palette.waterFace, palette.foamBall, lerp(0.25, 0.1, wave.tube) + white * 0.75).multiplyScalar(streak).toArray(col, i);
        i += 3;
      }
    }
    this.lipPos.needsUpdate = true;
    this.lipCol.needsUpdate = true;
  }

  private updatePuffs() {
    const { sea, player, dummy } = this;
    let i = 0;
    for (const k of PUFF_WAVES) {
      const wave = sea.at(k);
      if (!wave || wave.breaking <= 0) continue;
      const offset = k * tuning.sea.spacing;
      // Start at the breaking point, or next to the player if the foam runs on past them.
      const from = Math.min(wave.pocketZ, player.z + (PUFF_ROWS * PUFF_ROW) / 2);
      const firstRow = Math.floor((wave.phase === 'dying' ? player.z + (PUFF_ROWS * PUFF_ROW) / 2 : from) / PUFF_ROW);
      const size = Math.min(1, wave.amount * 1.3) * wave.spec.size;
      for (let r = 0; r < PUFF_ROWS; r++) {
        const cell = firstRow - r; // a fixed place in the world, so puffs stay put as we pass
        const z = cell * PUFF_ROW;
        const s = z - wave.pocketZ;
        const sl = wave.slice(s, this.slice);
        if (sl.foam < 0.02) continue;
        const age = Math.abs(s) / (tuning.wave.peelSpeed * wave.spec.pace); // seconds since the wave broke here
        const grow = sl.foam * size;
        for (let n = 0; n < PUFFS_PER_ROW; n++) {
          const rnd = hash(cell * PUFFS_PER_ROW + n);
          const rnd2 = hash(cell * 31 + n * 7 + 5);
          const u = (0.02 + ((n + rnd) / PUFFS_PER_ROW) * 0.8) * sl.width;
          const bounce = Math.abs(Math.sin(age * 5 + rnd * 6.3)) * (0.2 + 0.5 * Math.exp(-age * 0.8));
          dummy.position.set(u + offset, wave.heightInSlice(u, sl) + bounce, z - this.group.position.z + (rnd2 - 0.5) * PUFF_ROW);
          // Shrink foam right around the surfer, so you can always see yourself.
          const gap = Math.hypot(u + offset - player.u, z - player.z);
          const clear = 0.25 + 0.75 * smoothstep(1.2, 4, gap);
          dummy.rotation.set(age * 2.5 + rnd * 6, rnd2 * 6, rnd * 3);
          dummy.scale.setScalar(Math.max(0.001, grow * clear * (0.55 + rnd2 * 0.75)));
          dummy.updateMatrix();
          this.puffs.setMatrixAt(i++, dummy.matrix);
        }
      }
    }
    this.puffs.count = i;
    this.puffs.instanceMatrix.needsUpdate = true;
  }
}
