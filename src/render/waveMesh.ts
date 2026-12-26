import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp, hash, smoothstep } from '../utils/math';
import type { Sea } from '../wave/sea';
import { makeSlice, type Wave } from '../wave/wave';
import type { Daylight } from './daylight';
import { palette } from './palette';

/** Spacing of the grid down the line. Smaller = smoother and slower. */
const ROW = 1.8;
const FINE_ROWS = 60; // each way from the middle
/** From there out to the horizon, metres from the middle. */
const FAR_ROWS = [127, 150, 180, 220, 270, 350, 500, 800, 1300];

/**
 * Grid lines across the waves. The nearest wave sits at u = 0 and gets the finest
 * ones. Waves further away get fewer, and so do the low swells in between.
 */
const REACH = 3; // waves drawn each way. The next one would be lost in the haze
const { spacing } = tuning.sea;
const COLUMNS = (() => {
  const nearest = [-6.5, -4.5, -3, -1.8, -0.9, -0.3, 0, 0.35, 0.75, 1.2, 1.7, 2.25, 2.85, 3.5, 4.2, 4.95, 5.75, 6.6, 7.5, 8.45, 9.45, 10.5, 11.6, 12.8, 14.1, 15.5, 17];
  const next = [-20, -13, -8, -4, -1.5, 0, 1, 2.3, 4, 6, 8.5, 11.5, 15, 20];
  const far = [-14, -6, 0, 3, 7, 14];
  const swell = [-13, 0, 13];
  const lines = [...nearest];
  for (let u = -74; u <= -9; u += 4.6) lines.push(u);
  for (let u = 19.5; u <= 75; u += 4.6) lines.push(u);
  for (let k = 1; k <= REACH; k++) {
    for (const side of [-1, 1]) {
      lines.push(...(k === 1 ? next : far).map((u) => side * k * spacing + u));
      if (k > 1) lines.push(...swell.map((u) => side * (k - 0.5) * spacing + u));
      if (k === 1) lines.push(side * 82, side * 92, side * 102);
    }
  }
  lines.push(-900, -620, 620, 900);
  return lines.sort((a, b) => a - b);
})();

/** Which wave and which in-between swell each column belongs to never changes, so work it out once. */
const COLUMN_INFO = COLUMNS.map((u) => {
  const k = Math.round(u / spacing);
  const du = u - k * spacing; // metres in front of that wave's crest
  const m = Math.floor(u / spacing);
  const swell = Math.exp(-(((u - (m + 0.5) * spacing) / tuning.sea.betweenThickness) ** 2));
  return {
    k, du, m,
    swell: swell > 0.0005 ? swell : 0,
    onWave: Math.abs(k) <= REACH && du > -45 && du < 45, // beyond this a wave is too flat to see
    ripples: 1 - smoothstep(45, 75, Math.abs(u - 5)),
  };
});

/**
 * Random numbers for the colours, rolled once and reused. The pattern repeats
 * every 256 rows (460 m), which is further than you can see.
 */
const RANDOM_ROWS = 256;
const RANDOM = Float32Array.from({ length: RANDOM_ROWS * COLUMNS.length }, (_, i) => hash(i));

const shallowFrom = tuning.coast.shore - 130; // from here to the sand the water gets paler, and you can see the bottom

/** Cells the foam-fleck noise repeats after. Lets the scroll wrap without a jump. */
const NOISE_PERIOD = 256;

/**
 * The water. Every frame we ask `Sea` for the height at each grid point, so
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
  private waves: (Wave | undefined)[] = []; // from REACH places further out to REACH places nearer the beach
  private slices = Array.from({ length: REACH * 2 + 1 }, makeSlice); // each of them, cut along the current row
  private swells = new Float32Array(REACH * 2 + 1); // height of the swells in between
  private tint = new THREE.Color();
  private flow = { value: new THREE.Vector2() };
  private shine = { uShine: { value: new THREE.Color() }, uGlint: { value: new THREE.Color() }, uGlintFrom: { value: new THREE.Vector3() } };

  constructor(private sea: Sea) {
    for (const far of FAR_ROWS) this.rows.push(-far, far);
    for (let i = -FINE_ROWS; i <= FINE_ROWS; i++) this.rows.push(i * ROW);
    this.rows.sort((a, b) => a - b);

    const nCol = COLUMNS.length;
    const count = this.rows.length * nCol;
    this.position = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.BufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage); // the 4th is how solid it looks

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
    this.mesh.renderOrder = 1; // after the sea floor, before the foam and spray that lie on top
  }

  /** The sky and the sun in the water, most of it when the sun is low. */
  setLight(sky: Daylight) {
    (this.mesh.material as THREE.MeshLambertMaterial).color.copy(sky.water);
    const { uShine, uGlint, uGlintFrom } = this.shine;
    const dark = sky.night > 0.5;
    uGlintFrom.value.copy(dark ? sky.moon : sky.sun);
    const up = smoothstep(-0.12, 0.05, uGlintFrom.value.y); // nothing to see once it has set
    uShine.value.copy(sky.horizon).multiplyScalar(sky.shine);
    uGlint.value.copy(dark ? sky.light : sky.glow).multiplyScalar(up * (0.12 + sky.shine) * (1 - sky.storm) * (dark ? 0.55 : 0.8));
  }

  /** `lookZ` is -1..1, how much the camera faces down the line: most of the fine rows go where you look. */
  update(playerZ: number, lookZ: number) {
    const { sea, slices, waves, swells } = this;
    const { wave } = sea;
    const base = Math.floor((playerZ + lookZ * 45) / ROW) * ROW;
    const pos = this.position.array as Float32Array;
    const col = this.color.array as Float32Array;
    this.mesh.position.z = base;
    for (let k = -REACH; k <= REACH; k++) waves[k + REACH] = sea.at(k);

    let i = 0;
    let j = 0;
    for (const row of this.rows) {
      const z = base + row;
      const s = z - wave.pocketZ;
      for (let k = 0; k < waves.length; k++) {
        const w = waves[k];
        if (w) w.slice(z - w.pocketZ, slices[k]);
        swells[k] = sea.betweenHeight((k - REACH + 0.5) * spacing, z);
      }
      const shade = wave.covered(s) ? 0.55 * wave.tube : 0; // it is dark under a barrel
      const pocket = wave.pocketness(s) * (1 - slices[REACH].foam) * wave.breaking * wave.amount;

      // `& 255` wraps a row number round to 0..255.
      const random = (Math.round(z / ROW) & (RANDOM_ROWS - 1)) * COLUMNS.length;
      const rippled = Math.abs(row) < 130;
      for (let c = 0; c < COLUMNS.length; c++) {
        const u = COLUMNS[c];
        const info = COLUMN_INFO[c];
        const sl = slices[info.k + REACH];
        const w = info.onWave ? waves[info.k + REACH] : undefined;
        const own = w ? w.heightInSlice(info.du, sl) : 0;
        const between = info.swell > 0 ? info.swell * (swells[info.m + REACH] || 0) : 0;
        const h = own + between;
        const x = u + wave.x;
        // Ripples fade out where the grid gets too coarse to show them.
        const ripples = rippled ? info.ripples : 0;
        pos[i] = u;
        pos[i + 1] = h + (ripples > 0 ? sea.chop(u, z, own / (sl.crest + 0.01)) * ripples : 0);
        pos[i + 2] = row;

        // Colour: deep in the trough, bright at the crest, minty in the pocket, white when broken.
        const t = this.tint.copy(palette.waterDeep);
        const high = clamp((h + between) / wave.height0, 0, 1); // counted twice, so small swells catch the light too
        const raised = high > 0.01; // most of the sea is flat, and flat water is quick
        if (raised) t.lerp(palette.waterFace, smoothstep(0, 0.35, high));
        const shallow = x > shallowFrom ? smoothstep(shallowFrom, tuning.coast.shore, x) : 0;
        if (shallow) t.lerp(palette.waterShallow, shallow * 0.8);
        let solid = 1 - shallow * 0.55;
        if (raised) {
          const glow = info.k === 0 ? pocket : 0;
          t.lerp(palette.waterCrest, smoothstep(0.35, 1, high) * 0.8);
          if (info.du > 0) t.lerp(palette.pocketGlow, glow * smoothstep(0.05, 0.6, high) * 0.45);
          // White on top and in front. Behind it the water is already clear again.
          const white = info.onWave ? sl.foam * smoothstep(0.02, 0.2, high) * smoothstep(-7, -1, info.du) : 0;
          // A line of foam feathering along the crest near the pocket.
          const feather = Math.abs(info.du) < 0.5 ? glow * 0.9 : 0;
          // Streaks and patches, pinned to the water, so the foam seems to boil as the wave runs through it.
          const churn = white > 0 ? 0.5 + 0.5 * Math.sin(x * 1.9 + z * 0.7) * Math.sin(z * 1.3 - x * 0.6) : 0;
          t.lerp(palette.foam, Math.max(white * (0.68 + 0.27 * churn), feather));
          pos[i + 1] += white * churn * 0.35;
          solid = Math.max(solid, white, smoothstep(0.02, 0.25, high) * 0.9);
          if (shade && u > 0 && u < wave.lipThrow) t.lerp(palette.barrelDark, shade);
        }
        // Patchy brightness, fixed to the water, for the chunky low-poly look.
        t.multiplyScalar(0.92 + 0.14 * RANDOM[random + c]);
        col[j] = t.r;
        col[j + 1] = t.g;
        col[j + 2] = t.b;
        col[j + 3] = solid;
        i += 3;
        j += 4;
      }
    }
    this.position.needsUpdate = true;
    this.color.needsUpdate = true;

    // Scroll the flecks with the real water. Wrapping keeps the numbers small
    // enough for phone GPUs. x cells are 2 m, z cells are 0.5 m (see shader).
    this.flow.value.set(sea.flow % (NOISE_PERIOD * 2), base % (NOISE_PERIOD / 2));
  }

  /**
   * Standard flat-shaded material plus one addition: white foam flecks
   * stretched up the face. They are the main cue for how fast water is moving.
   */
  private makeMaterial() {
    const material = new THREE.MeshLambertMaterial({
      vertexColors: true, flatShading: true, transparent: true,
      side: THREE.DoubleSide, forceSinglePass: true, // both sides: you can dive
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uFlow = this.flow;
      Object.assign(shader.uniforms, this.shine);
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
          uniform vec3 uShine, uGlint, uGlintFrom;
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
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), fleck * fleckFade * 0.5);
          diffuseColor.a = max(diffuseColor.a, fleck * fleckFade * 0.8);
          if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.25, 0.85, 0.95), 0.6); // the sun shining through, seen from below`,
        )
        .replace(
          '#include <opaque_fragment>',
          `if (gl_FrontFacing) {
            // The flatter you look across it, the more sky you see in it. And every facet
            // that is tilted just right throws the sun in your face.
            vec3 eye = normalize(vViewPosition);
            float across = pow(1.0 - abs(dot(normal, eye)), 3.0);
            outgoingLight = mix(outgoingLight, outgoingLight * 0.35 + uShine, across * 0.6 * step(0.001, uShine.r));
            vec3 from = (viewMatrix * vec4(uGlintFrom, 0.0)).xyz;
            outgoingLight += uGlint * pow(max(dot(reflect(-eye, normal), from), 0.0), 22.0);
          }
          #include <opaque_fragment>`,
        );
    };
    return material;
  }
}
