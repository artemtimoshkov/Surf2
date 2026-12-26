import * as THREE from 'three';
import { damp, hash, lerp, smoothstep } from '../utils/math';
import type { Player } from '../player/player';
import type { Sea } from '../wave/sea';
import { makeSlice } from '../wave/wave';
import { palette } from './palette';

const LIP_ROW = 1; // metres between slices of the lip
const LIP_ROWS = 38;
const LIP_SEGMENTS = 12;

/**
 * The lip: a sheet of water spilling off the crest, or thrown right over in a
 * barrel. Decoration on top of the height function. The white water behind it
 * is part of the water itself, see waveMesh.ts.
 */
export class Whitewater {
  readonly group = new THREE.Group();
  private lipMaterials: THREE.MeshLambertMaterial[];
  private lipPos: THREE.BufferAttribute;
  private lipCol: THREE.BufferAttribute;
  private slice = makeSlice();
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
    for (const mesh of sheets) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 2; // on top of the water
    }

    this.group.add(...sheets);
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
}
