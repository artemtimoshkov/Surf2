import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp, hash, smoothstep } from '../utils/math';
import { makeSlice, type Wave } from '../wave/wave';
import { palette } from './palette';

/** Spacing of the grid down the line. Smaller = smoother and slower. */
const ROW = 1.8;
const ROWS_BEHIND = 40;
const ROWS_AHEAD = 90;

/** Grid lines across the wave: fine on the face, coarse on the flat. */
const COLUMNS = [
  -900, -300, -120, -60, -38, -28, -21, -16, -12, -9, -6.5, -4.5, -3, -1.8, -0.9, -0.3,
  0, 0.35, 0.75, 1.2, 1.7, 2.25, 2.85, 3.5, 4.2, 4.95, 5.75, 6.6, 7.5, 8.45, 9.45, 10.5, 11.6, 12.8, 14.1, 15.5, 17,
  19, 21.5, 24.5, 28, 33, 40, 50, 65, 90, 140, 260, 900,
];

/** Cells the foam-fleck noise repeats after. Lets the scroll wrap without a jump. */
const NOISE_PERIOD = 256;

/**
 * The water. Every frame we ask `Wave` for the height at each grid point, so
 * what you see is exactly the surface the physics uses.
 *
 * Trick: rows are pinned to fixed places in the world and only jump forward in
 * whole ROW steps as you ride. The low-poly facets therefore rush past you,
 * which is a big part of the feeling of speed.
 */
export class WaveMesh {
  readonly mesh: THREE.Mesh;
  private rows: number[] = [];
  private position: THREE.BufferAttribute;
  private color: THREE.BufferAttribute;
  private slice = makeSlice();
  private tint = new THREE.Color();
  private flow = { value: new THREE.Vector2() };

  constructor(private wave: Wave) {
    // Extra far rows carry the flat sea out to the horizon.
    this.rows.push(-1200, -500, -200, -110);
    for (let i = -ROWS_BEHIND; i <= ROWS_AHEAD; i++) this.rows.push(i * ROW);
    this.rows.push(175, 200, 260, 400, 700, 1300);

    const nCol = COLUMNS.length;
    const count = this.rows.length * nCol;
    this.position = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);

    const index: number[] = [];
    for (let r = 0; r < this.rows.length - 1; r++) {
      for (let c = 0; c < nCol - 1; c++) {
        const a = r * nCol + c;
        const b = a + nCol;
        // Alternate the diagonal so the facets do not all lean one way.
        if ((r + c) % 2) index.push(a, b, a + 1, b, b + 1, a + 1);
        else index.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('color', this.color);
    geometry.setIndex(index);

    this.mesh = new THREE.Mesh(geometry, this.makeMaterial());
    this.mesh.frustumCulled = false; // it is always on screen
  }

  update(centerZ: number) {
    const wave = this.wave;
    const base = Math.floor(centerZ / ROW) * ROW;
    const pos = this.position.array as Float32Array;
    const col = this.color.array as Float32Array;
    this.mesh.position.z = base;

    let i = 0;
    for (const row of this.rows) {
      const z = base + row;
      const s = z - wave.pocketZ;
      const sl = wave.slice(s, this.slice);
      const glow = wave.pocketness(s) * (1 - sl.foam);

      const rowId = Math.round(z / ROW);
      for (let c = 0; c < COLUMNS.length; c++) {
        const u = COLUMNS[c];
        const h = wave.heightInSlice(u, sl);
        // Ripples fade out where the grid gets too coarse to show them.
        const near = 1 - smoothstep(35, 60, Math.abs(u));
        pos[i] = u;
        pos[i + 1] = h + (near > 0 && Math.abs(row) < 170 ? wave.chop(u, z, sl) * near : 0);
        pos[i + 2] = row;

        // Colour: deep in the trough, bright at the crest, minty in the pocket, white when broken.
        const high = clamp(h / tuning.wave.height, 0, 1);
        const t = this.tint.lerpColors(palette.waterDeep, palette.waterFace, smoothstep(0, 0.35, high));
        t.lerp(palette.waterCrest, smoothstep(0.35, 1, high) * 0.8);
        if (u > 0) t.lerp(palette.pocketGlow, glow * smoothstep(0.05, 0.6, high) * 0.45);
        const white = sl.foam * smoothstep(0.02, 0.2, high);
        // A line of foam feathering along the crest near the pocket.
        const feather = Math.abs(u) < 0.5 ? glow * 0.9 : 0;
        t.lerp(palette.foam, Math.max(white * 0.85, feather));
        // Patchy brightness, fixed to the water, for the chunky low-poly look.
        t.multiplyScalar(0.92 + 0.14 * hash(rowId * 61 + c));
        col[i] = t.r;
        col[i + 1] = t.g;
        col[i + 2] = t.b;
        i += 3;
      }
    }
    this.position.needsUpdate = true;
    this.color.needsUpdate = true;

    // Scroll the flecks with the real water. Wrapping keeps the numbers small
    // enough for phone GPUs. x cells are 2 m, z cells are 0.5 m (see shader).
    this.flow.value.set(wave.travelled % (NOISE_PERIOD * 2), base % (NOISE_PERIOD / 2));
  }

  /**
   * Standard flat-shaded material plus one addition: white foam flecks
   * stretched up the face. They are the main cue for how fast water is moving.
   */
  private makeMaterial() {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uFlow = this.flow;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec2 uFlow;\nvarying vec2 vWater;\nvarying float vDist;')
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvWater = position.xz + uFlow;\nvDist = -mvPosition.z;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec2 vWater;
          varying float vDist;
          float cellHash(vec2 p) {
            p = mod(p, ${NOISE_PERIOD}.0);
            return fract(sin(dot(p, vec2(12.9898, 78.233))) * 4375.5453);
          }
          float softNoise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(cellHash(i), cellHash(i + vec2(1, 0)), f.x),
                       mix(cellHash(i + vec2(0, 1)), cellHash(i + vec2(1, 1)), f.x), f.y);
          }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float fleck = smoothstep(0.78, 0.84, softNoise(vec2(vWater.x / 2.0, vWater.y * 2.0)));
          float fleckFade = 1.0 - smoothstep(18.0, 70.0, vDist);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), fleck * fleckFade * 0.5);`,
        );
    };
    return material;
  }
}
