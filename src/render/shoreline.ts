import * as THREE from 'three';
import { tuning } from '../tuning';
import { damp, lerp } from '../utils/math';
import { groundAt } from '../wave/ground';
import type { Sea } from '../wave/sea';
import { foamMaterial, wrapFoam } from './foam';

const STEP = 1.5; // metres between the rows near you
const NEAR = 40; // of those, each way
const FAR = [66, 74, 84, 96, 112, 132, 160, 210, 290, 420, 640]; // and then ever wider apart
const SEARCH = 1.6; // metres per step when looking for the water's edge
const DRY = 17; // start looking this far up the sand while a wave runs up it. None gets that far
const CALM = 2; // and from here the rest of the time
const REMEMBERED = 256; // rows of sand that remember how far up they got wet
/** Corners per row, metres from the water's edge: + is up the sand. The first two sit where the last wave turned back. */
const OUT = [0.25, 0, -0.5, -1.3, -2.8, -5.5];
const COLUMNS = 2 + OUT.length;

/**
 * Where the sea meets the sand: a thin sheet of water with lace on its front runs up the
 * beach with every wave and slides back, and leaves a line of foam where it turned.
 */
export class Shoreline {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private rows: number[] = [];
  private from = DRY;
  private waited = 9; // seconds since the last time we worked it all out...
  private madeAt = 0; // ...with the reference wave here
  private position: THREE.BufferAttribute;
  private shape: THREE.BufferAttribute; // metres from the edge, metres from the old line, how fresh that line is
  /** World x of the line each row of sand remembers, and how fresh it is, 1..0. */
  private line = new Float32Array(REMEMBERED).fill(-1e6);
  private fresh = new Float32Array(REMEMBERED);

  constructor(private sea: Sea) {
    for (const far of FAR) this.rows.push(-far, far);
    for (let i = -NEAR; i <= NEAR; i++) this.rows.push(i * STEP);
    this.rows.sort((a, b) => a - b);

    const index: number[] = [];
    for (let i = 0; i < this.rows.length - 1; i++) {
      for (let k = 0; k < COLUMNS - 1; k++) {
        const a = i * COLUMNS + k;
        index.push(a, a + COLUMNS, a + 1, a + COLUMNS, a + COLUMNS + 1, a + 1);
      }
    }
    const count = this.rows.length * COLUMNS;
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.shape = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('aShape', this.shape);
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, foamMaterial(LOOK));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2; // on top of the water
  }

  update(dt: number, playerX: number, playerZ: number) {
    const { sea } = this;
    const { shore } = tuning.coast;
    // From out in the line-up it is a thin white line far away, so now and then is enough.
    this.waited += dt;
    this.mesh.position.x = this.madeAt - sea.wave.x;
    if (playerX < shore - 110 && this.waited < 0.15) return;
    dt = this.waited;
    this.waited = 0;
    this.madeAt = sea.wave.x;
    this.mesh.position.x = 0;
    const base = Math.round(playerZ / STEP) * STEP;
    this.mesh.position.z = base;
    const waveX = sea.wave.x;
    this.mesh.material.uniforms.uFrom.value.set(wrapFoam(waveX), wrapFoam(base));
    this.from = sea.waves.some((w) => w.x > shore - 25 && w.x < shore + 25) ? DRY : CALM;
    const fading = dt / tuning.spray.swashLinger;
    const settle = damp(9, dt);

    let v = 0;
    for (const row of this.rows) {
      const z = base + row;
      // Tongues of water: some reach further up the sand than others.
      const tongue = 0.55 * Math.sin(z * 0.47 + 1) * Math.sin(z * 0.19) + 0.3 * Math.sin(z * 1.13 + 2);
      const edge = this.edge(z) + 0.35 + tongue * 0.8;
      let line = edge;
      let fresh = 0;
      if (Math.abs(row) <= NEAR * STEP) {
        const id = Math.round(z / STEP) & (REMEMBERED - 1);
        if (Math.abs(this.line[id] - edge - waveX) > 25) this.line[id] = edge + waveX; // another piece of beach
        this.fresh[id] -= fading;
        if (edge + waveX > this.line[id] - 0.05 || this.fresh[id] <= 0) {
          this.fresh[id] = 1;
          this.line[id] = lerp(this.line[id], edge + waveX, settle);
        }
        line = Math.max(edge, this.line[id] - waveX);
        fresh = Math.max(0, this.fresh[id]);
      }
      this.put(v++, line + 0.5, z, row, line + 0.5 - edge, 0.5, fresh);
      this.put(v++, line - 0.4, z, row, line - 0.4 - edge, -0.4, fresh);
      for (const out of OUT) this.put(v++, edge + out, z, row, out, edge + out - line, fresh);
    }
    this.position.needsUpdate = this.shape.needsUpdate = true;
  }

  private put(v: number, u: number, z: number, row: number, fromEdge: number, fromLine: number, fresh: number) {
    this.position.setXYZ(v, u, Math.max(this.sea.surface(u, z), groundAt(u + this.sea.wave.x, z)) + 0.03, row);
    this.shape.setXYZ(v, fromEdge, fromLine, fresh);
  }

  /** Walk down the sand until our feet are wet. Returns the scene x of the water's edge. */
  private edge(z: number) {
    const { sea } = this;
    const shore = tuning.coast.shore - sea.wave.x;
    let last = -1; // how far the ground is under water, one step back
    for (let u = shore + this.from; u > shore - 8; u -= SEARCH) {
      const under = sea.surface(u, z) - groundAt(u + sea.wave.x, z);
      if (under >= 0) return u + (SEARCH * under) / (under - last);
      last = under;
    }
    return shore;
  }
}

const LOOK = {
  uniforms: { uFoamy: { value: tuning.spray.swashFoam } },
  vertex: /* glsl */ `
    attribute vec3 aShape;
    varying vec3 vShape;
    varying vec2 vAt;
    void pass() {
      vShape = aShape;
      vAt = position.xz + uFrom;
    }`,
  fragment: /* glsl */ `
    uniform float uFoamy;
    varying vec3 vShape;
    varying vec2 vAt;
    void paint() {
      vec3 cloud = texture2D(uFoam, vAt / 12.0).rgb;
      float d = vShape.x + (cloud.b - 0.5) * 0.7; // ragged edge
      float water = smoothstep(0.12, -0.05, d);
      // A thick lip of bubbles at the very front, then lace that thins out towards the sea.
      float f = (d + 0.14) / 0.16; // squared by hand: pow() of a negative number may be anything
      float front = exp(-f * f);
      float behind = water * exp(d * 0.62);
      float cover = water * (front * 0.75 + behind * uFoamy * (0.45 + 0.75 * cloud.b));
      // The line the last wave left on the sand.
      float l = (vShape.y + (cloud.b - 0.5) * 0.7 + 0.1) / 0.13;
      cover = max(cover, exp(-l * l) * vShape.z * vShape.z * 0.6 * (1.0 - water));
      float foam = min(1.0, lace(vAt / 3.0, cover) * 0.8 + lace(vAt.yx / 1.6 + 0.3, cover * 0.7) * 0.4);
      foam *= smoothstep(-5.4, -3.0, vShape.x);
      // The sheet itself is as clear as glass, it only shows the sky.
      vec3 eye = normalize(vEye);
      float film = water * smoothstep(-3.5, -0.4, vShape.x) * 0.3;
      vec3 sheen = fogColor * 0.55 + uSky * 0.25;
      float alpha = foam + film * (1.0 - foam);
      gl_FragColor = vec4(mix(sheen, foamLight(0.35 + 0.65 * foam), foam / max(alpha, 0.001)), alpha);
    }`,
};
