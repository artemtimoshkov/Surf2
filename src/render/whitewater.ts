import * as THREE from 'three';
import { tuning } from '../tuning';
import { hash, smoothstep } from '../utils/math';
import type { Player } from '../player/player';
import { makeSlice, type Wave } from '../wave/wave';
import { palette } from './palette';

const LIP_ROW = 1; // metres between slices of the lip
const LIP_ROWS = 20;
const LIP_SEGMENTS = 8;

const PUFF_ROW = 1.5;
const PUFF_ROWS = 34;
const PUFFS_PER_ROW = 5;

/**
 * The breaking part of the wave, decoration on top of the height function:
 *   - the lip: a sheet of water thrown from the crest, curling down to the trough
 *   - puffs: chunky foam balls tumbling where the wave has already broken
 */
export class Whitewater {
  readonly group = new THREE.Group();
  private lipPos: THREE.BufferAttribute;
  private lipCol: THREE.BufferAttribute;
  private puffs: THREE.InstancedMesh;
  private slice = makeSlice();
  private dummy = new THREE.Object3D();
  private tint = new THREE.Color();

  constructor(
    private wave: Wave,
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
    const lip = new THREE.Mesh(
      geo,
      new THREE.MeshLambertMaterial({
        vertexColors: true, flatShading: true, side: THREE.DoubleSide,
        emissive: palette.waterFace, emissiveIntensity: 0.4, // light glowing through, so the underside is not black
      }),
    );
    lip.frustumCulled = false;

    this.puffs = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshLambertMaterial({ color: palette.foamBall, emissive: palette.foamShade, emissiveIntensity: 0.05, flatShading: true }),
      PUFF_ROWS * PUFFS_PER_ROW,
    );
    this.puffs.frustumCulled = false;
    this.group.add(lip, this.puffs);
  }

  update() {
    this.updateLip();
    this.updatePuffs();
  }

  private updateLip() {
    const { wave } = this;
    const pos = this.lipPos.array as Float32Array;
    const col = this.lipCol.array as Float32Array;
    const first = Math.ceil((wave.pocketZ + tuning.wave.lipStart) / LIP_ROW) * LIP_ROW;
    this.group.position.z = first; // keeps vertex numbers small

    let i = 0;
    for (let r = 0; r < LIP_ROWS; r++) {
      const z = first - r * LIP_ROW;
      const s = z - wave.pocketZ;
      const sl = wave.slice(s, this.slice);
      const progress = wave.lipProgress(s);
      for (let c = 0; c <= LIP_SEGMENTS; c++) {
        // A thrown sheet follows the same arc as a thrown ball: steady
        // forwards, faster and faster downwards. `progress` is how much of
        // that arc has happened yet at this slice.
        const t = (c / LIP_SEGMENTS) * progress;
        const jitter = (hash(Math.round(z) * 9 + c) - 0.5) * 0.35 * t;
        pos[i] = t * wave.lipThrow + jitter;
        pos[i + 1] = sl.crest * (1 + 0.2 * t - 1.15 * t * t) + 0.05 - (1 - wave.amount); // sinks away with a dying wave
        pos[i + 2] = z - first;
        const white = smoothstep(0.35, 0.95, c / LIP_SEGMENTS + sl.foam * 0.5);
        this.tint.lerpColors(palette.waterCrest, palette.foam, white).toArray(col, i);
        i += 3;
      }
    }
    this.lipPos.needsUpdate = true;
    this.lipCol.needsUpdate = true;
  }

  private updatePuffs() {
    const { wave, dummy } = this;
    const firstRow = Math.floor(wave.pocketZ / PUFF_ROW);
    let i = 0;
    for (let r = 0; r < PUFF_ROWS; r++) {
      const cell = firstRow - r; // a fixed place in the world, so puffs stay put as we pass
      const z = cell * PUFF_ROW;
      const s = z - wave.pocketZ;
      const sl = wave.slice(s, this.slice);
      const age = -s / (tuning.wave.peelSpeed * wave.spec.pace); // seconds since the wave broke here
      const grow = smoothstep(0.05, 0.5, age) * (1 - smoothstep(20, 50, -s)) * wave.breaking * wave.amount * wave.spec.size;
      for (let k = 0; k < PUFFS_PER_ROW; k++) {
        const rnd = hash(cell * PUFFS_PER_ROW + k);
        const rnd2 = hash(cell * 31 + k * 7 + 5);
        const u = (0.02 + ((k + rnd) / PUFFS_PER_ROW) * 0.8) * sl.width;
        const bounce = Math.abs(Math.sin(age * 5 + rnd * 6.3)) * 0.7 * Math.exp(-age * 0.8);
        dummy.position.set(u, wave.heightInSlice(u, sl) + bounce, z - this.group.position.z + (rnd2 - 0.5) * PUFF_ROW);
        // Shrink foam right around the surfer, so you can always see yourself.
        const gap = Math.hypot(u - this.player.u, z - this.player.z);
        const clear = 0.25 + 0.75 * smoothstep(1.2, 4, gap);
        dummy.rotation.set(age * 2.5 + rnd * 6, rnd2 * 6, rnd * 3);
        dummy.scale.setScalar(Math.max(0.001, grow * clear * (0.55 + rnd2 * 0.75)));
        dummy.updateMatrix();
        this.puffs.setMatrixAt(i++, dummy.matrix);
      }
    }
    this.puffs.instanceMatrix.needsUpdate = true;
  }
}
