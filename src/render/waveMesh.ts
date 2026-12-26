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
const BASE_COLUMNS = [
  -900, -300, -120, -60, -38, -28, -21, -16, -12, -9, -6.5, -4.5, -3, -1.8, -0.9, -0.3,
  0, 0.35, 0.75, 1.2, 1.7, 2.25, 2.85, 3.5, 4.2, 4.95, 5.75, 6.6, 7.5, 8.45, 9.45, 10.5, 11.6, 12.8, 14.1, 15.5, 17,
  19, 21.5, 24.5, 28, 33, 40, 50, 65, 90, 140, 260, 900,
];

/** The far swells never move across the grid, so give each one just the lines it needs. */
const SWELL_LINES = [-2.4, -1.5, -0.95, -0.45, 0, 0.45, 0.95, 1.5, 2.4];
const COLUMNS = (() => {
  const extra = tuning.ocean.swells.flatMap(([at, , thickness]) => SWELL_LINES.map((l) => at + l * thickness));
  const near = (u: number) => extra.some((e) => Math.abs(e - u) < 2);
  return [...BASE_COLUMNS.filter((u) => !near(u)), ...extra].sort((a, b) => a - b);
})();

/**
 * Swells sit still on the grid, so which one passes through a column, and how
 * high up its side we are (0..1), can be worked out once instead of every frame.
 */
const COLUMN_SWELLS = COLUMNS.map((u) =>
  tuning.ocean.swells
    .map(([at, height, thickness], swell) => ({ swell, height, rise: Math.exp(-(((u - at) / thickness) ** 2)) }))
    .filter(({ rise }) => rise > 0.0005),
);
/** Beyond these our own wave is too flat to see, so only the swells need drawing. */
const WAVE_FROM = -45;
const WAVE_TO = 45;
/** How strong the small ripples are in each column. */
const RIPPLES = COLUMNS.map((u) => 1 - smoothstep(35, 60, Math.abs(u)));

/**
 * Random numbers for the colours, rolled once and reused. The pattern repeats
 * every 256 rows (460 m), which is further than you can see.
 */
const RANDOM_ROWS = 256;
const RANDOM = Float32Array.from({ length: RANDOM_ROWS * COLUMNS.length }, (_, i) => hash(i));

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
  private patches = tuning.ocean.swells.map(() => 0); // how tall each swell is in the current row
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
      const shade = wave.covered(s) ? 0.55 * wave.tube : 0; // it is dark under a barrel
      const glow = wave.pocketness(s) * (1 - sl.foam) * wave.breaking * wave.amount;

      // `& 255` wraps a row number round to 0..255.
      const random = (Math.round(z / ROW) & (RANDOM_ROWS - 1)) * COLUMNS.length;
      this.patches.forEach((_, n) => (this.patches[n] = wave.swellPatch(tuning.ocean.swells[n][0], z)));
      for (let c = 0; c < COLUMNS.length; c++) {
        const u = COLUMNS[c];
        let swell = 0;
        let crest = 0; // 0..1, 1 = the very top of the tallest part of a swell
        for (const s of COLUMN_SWELLS[c]) {
          const share = this.patches[s.swell] * s.rise;
          swell += s.height * share;
          if (s.rise > 0.78) crest = share * 1.15;
        }
        const own = u > WAVE_FROM && u < WAVE_TO ? wave.heightInSlice(u, sl) : 0;
        const h = own + swell;
        // Ripples fade out where the grid gets too coarse to show them.
        const near = Math.abs(row) < 170 ? RIPPLES[c] : 0;
        pos[i] = u;
        pos[i + 1] = h + (near > 0 ? wave.chop(u, z, sl, own) * near : 0);
        pos[i + 2] = row;

        // Colour: deep in the trough, bright at the crest, minty in the pocket, white when broken.
        const high = clamp((h + swell) / wave.height0, 0, 1); // counted twice, so small swells catch the light too
        const t = this.tint.lerpColors(palette.waterDeep, palette.waterFace, smoothstep(0, 0.35, high));
        t.lerp(palette.waterCrest, smoothstep(0.35, 1, high) * 0.8);
        if (u > 0) t.lerp(palette.pocketGlow, glow * smoothstep(0.05, 0.6, high) * 0.45);
        const white = sl.foam * smoothstep(0.02, 0.2, high);
        // A line of foam feathering along the crest near the pocket.
        const feather = Math.abs(u) < 0.5 ? glow * 0.9 : 0;
        // The other swells get broken white caps where they stand tallest.
        const cap = swell > 1 ? smoothstep(0.72, 0.92, crest) * (RANDOM[random + c] > 0.35 ? 0.85 : 0.2) : 0;
        t.lerp(palette.foam, Math.max(white * 0.85, feather, cap));
        if (shade && u > 0 && u < wave.lipThrow) t.lerp(palette.barrelDark, shade);
        // Patchy brightness, fixed to the water, for the chunky low-poly look.
        t.multiplyScalar(0.92 + 0.14 * RANDOM[random + c]);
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
