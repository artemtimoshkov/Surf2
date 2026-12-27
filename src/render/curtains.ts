import * as THREE from 'three';
import sheetUrl from '../assets/spray/sheet.webp';
import { tuning } from '../tuning';
import { texture } from './assets';
import { THROUGH, waterLight } from './waterLight';

const ROWS = 8; // points from the water up to the torn edge
const CARVE = 52; // columns in the curtain behind the board
const CROWNS = 4; // splashes that can be in the air at the same time...
const CROWN = 26; // ...and the columns round each of them
const COLUMNS = CARVE + CROWNS * CROWN;

/**
 * Sheets of water: the fan a board throws up in a hard turn, and the crown round
 * something that falls in.
 *
 * A curtain is a row of columns. Each column is a spurt of water that left one place at
 * one moment, its foot slowly and its top fast. The graphics card works out where it has
 * got to by now, so all we do here is write down each spurt once. Side by side they
 * make one sheet, which tears into threads as it gets older.
 */
export class Curtains {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private from: THREE.BufferAttribute;
  private speed: THREE.BufferAttribute;
  private born: THREE.BufferAttribute; // when, how strong, metres along the sheet
  private time = 0;
  private lastBorn = -9;
  private originZ = 0;
  private clock = { value: 0 };
  private nextColumn = 0;
  private along = 0;
  private open = false; // is the board throwing a curtain right now?
  private nextCrown = 0;

  constructor() {
    const count = COLUMNS * ROWS;
    const geometry = new THREE.BufferGeometry();
    this.from = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.speed = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.born = new THREE.BufferAttribute(new Float32Array(count * 3).fill(-99), 3);
    const height = Float32Array.from({ length: count }, (_, i) => (i % ROWS) / (ROWS - 1));
    geometry.setAttribute('position', this.from);
    geometry.setAttribute('aSpeed', this.speed);
    geometry.setAttribute('aBorn', this.born);
    geometry.setAttribute('aHeight', new THREE.BufferAttribute(height, 1));
    const index: number[] = [];
    const ring = (first: number, columns: number) => {
      for (let c = 0; c < columns; c++) {
        const a = (first + c) * ROWS;
        const b = (first + ((c + 1) % columns)) * ROWS;
        for (let r = 0; r < ROWS - 1; r++) index.push(a + r, b + r, b + r + 1, a + r, b + r + 1, a + r + 1);
      }
    };
    ring(0, CARVE);
    for (let i = 0; i < CROWNS; i++) ring(CARVE + i * CROWN, CROWN);
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, material(this.clock));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  reset() {
    for (let i = 0; i < this.born.count; i++) this.born.setY(i, 0);
    this.born.needsUpdate = true;
    this.lastBorn = -9;
    this.open = false;
  }

  shift(dx: number) {
    for (let i = 0; i < this.from.count; i++) this.from.setX(i, this.from.getX(i) + dx);
    this.from.needsUpdate = true;
  }

  update(dt: number, playerZ: number) {
    this.time += dt;
    this.clock.value = this.time;
    const quiet = this.time - this.lastBorn > tuning.spray.curtainLife * 2;
    this.mesh.visible = !quiet || this.time === dt; // and once at the very start, so that the graphics card has the program ready
    // Places are measured from here, to keep the numbers small.
    if (quiet) this.originZ = playerZ;
    this.mesh.position.z = this.originZ;
  }

  /** The next column of the curtain behind the board. Call it many times a second. */
  carve(x: number, y: number, z: number, vx: number, vy: number, vz: number, strength: number, step: number) {
    if (!this.open) this.column(this.nextInCarve(), x, y, z, vx, vy, vz, 0); // a soft beginning
    this.open = true;
    this.along += step;
    this.column(this.nextInCarve(), x, y, z, vx, vy, vz, strength);
  }

  /** The turn is over. */
  endCarve() {
    if (!this.open) return;
    this.open = false;
    const last = ((this.nextColumn + CARVE - 1) % CARVE) * ROWS;
    for (let r = 0; r < ROWS; r++) this.born.setY(last + r, 0);
    this.born.needsUpdate = true;
  }

  /** A ring of water thrown up and out. */
  crown(x: number, y: number, z: number, out: number, up: number, strength: number) {
    const first = CARVE + this.nextCrown * CROWN;
    this.nextCrown = (this.nextCrown + 1) % CROWNS;
    const turn = Math.random() * 6;
    for (let c = 0; c < CROWN; c++) {
      const a = (c / CROWN) * Math.PI * 2 + turn;
      const wild = 0.75 + 0.5 * Math.random();
      this.along = (c / CROWN) * 4.4; // whole pictures round the ring, so there is no seam
      this.column(first + c, x + Math.cos(a) * 0.25, y, z + Math.sin(a) * 0.25, Math.cos(a) * out * wild, up * wild, Math.sin(a) * out * wild, strength);
    }
  }

  private nextInCarve() {
    const c = this.nextColumn;
    this.nextColumn = (c + 1) % CARVE;
    return c;
  }

  private column(c: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, strength: number) {
    this.lastBorn = this.time;
    for (let i = c * ROWS; i < (c + 1) * ROWS; i++) {
      this.from.setXYZ(i, x, y, z - this.originZ);
      this.speed.setXYZ(i, vx, vy, vz);
      this.born.setXYZ(i, this.time, strength, this.along);
    }
    this.from.needsUpdate = this.speed.needsUpdate = this.born.needsUpdate = true;
  }
}

function material(clock: { value: number }) {
  const sp = tuning.spray;
  return new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...waterLight, uClock: clock, uSheet: { value: texture(sheetUrl) },
      uFall: { value: new THREE.Vector2(sp.curtainLife, sp.curtainGravity) },
    },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      ${THROUGH}
      attribute vec3 aSpeed, aBorn;
      attribute float aHeight;
      uniform float uClock;
      uniform vec2 uFall;
      varying vec2 vUv;
      varying float vAge, vHeight, vStrength, vThrough;
      void main() {
        float t = clamp(uClock - aBorn.x, 0.0, uFall.x);
        float carried = (1.0 - exp(-1.1 * t)) / 1.1; // the air slows it down
        // The edge is ragged: here and there a finger of water got away faster than the rest.
        float finger = 0.86 + 0.16 * sin(aBorn.z * 5.3) + 0.12 * sin(aBorn.z * 13.7 + 1.0);
        vec3 transformed = position + aSpeed * pow(aHeight, 0.85) * mix(1.0, finger, aHeight) * carried;
        transformed.y -= 0.5 * uFall.y * t * t * mix(0.25, 1.0, aHeight);
        #include <project_vertex>
        #include <fog_vertex>
        vUv = vec2(aBorn.z / 2.2, aHeight * 0.62 + aBorn.z * 0.03);
        vAge = t / uFall.x;
        vHeight = aHeight;
        vStrength = aBorn.y;
        vThrough = shinesThrough(mvPosition.xyz, mat3(modelViewMatrix) * uSun);
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D uSheet;
      uniform vec3 uKey, uRim, uSky;
      varying vec2 vUv;
      varying float vAge, vHeight, vStrength, vThrough;
      void main() {
        if (vAge >= 1.0 || vStrength <= 0.0) discard;
        vec3 water = texture2D(uSheet, vUv).rgb;
        // How much of the sheet is still whole. Its edge tears first, and then all of it.
        float whole = vStrength * (1.4 - vHeight * 0.8) * (1.0 - vAge * 0.5) - vAge * 0.42;
        float thick = smoothstep(1.0 - whole, 1.32 - whole, water.r);
        float fine = smoothstep(0.86 - 0.1 * vStrength, 0.97, water.g) * smoothstep(0.1, 0.5, vHeight) * vStrength * 0.8;
        float alpha = max(thick * 0.86, fine) * smoothstep(0.0, 0.06, vAge + 0.02) * smoothstep(1.0, 0.6, vAge) * smoothstep(1.0, 0.86, vHeight);
        if (alpha < 0.004) discard;
        vec3 light = uKey * (0.55 + 0.5 * water.b * thick) + uSky * (0.75 + 0.35 * thick);
        light += uRim * vThrough * (1.1 - 0.7 * thick);
        gl_FragColor = vec4(light * mix(vec3(0.72, 0.9, 0.95), vec3(0.95, 0.98, 1.0), thick), alpha);
        #include <fog_fragment>
      }`,
  });
}
