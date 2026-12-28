import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp, lerp } from '../utils/math';
import type { Player } from '../player/player';
import type { Sea } from '../wave/sea';
import { foamMaterial, FOAM_REPEAT } from './foam';

const POINTS = 96;
const APART = 0.5; // metres from one point to the next
const ACROSS = [-1, -0.7, -0.35, 0, 0.35, 0.7, 1]; // corners across the wake, so that it bends with the water
const TAIL = 0.95; // the wake starts this far behind the board's centre

/** A place the board has been. */
interface TrailPoint {
  u: number;
  z: number;
  age: number;
  along: number; // metres surfed up to here
  strength: number; // 0 where a wake begins or ends
  swim: number; // 1 = made by swimming
}

/**
 * The wake: one ragged trail of white water behind the tail, which soon breaks up into
 * lace and is gone. It is a strip draped over the water, but you never see its shape:
 * the shader decides where there is foam.
 */
export class Trail {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private points: TrailPoint[] = []; // newest first
  private spare: TrailPoint[] = Array.from({ length: POINTS }, () => ({ u: 0, z: 0, age: 0, along: 0, strength: 0, swim: 0 }));
  private along = 0;
  private drawing = false;
  private position: THREE.BufferAttribute;
  private shape: THREE.BufferAttribute; // metres from the middle, half as wide as the wake, metres along, age 0..1
  private power: THREE.BufferAttribute;

  constructor(
    private sea: Sea,
    private player: Player,
  ) {
    const geometry = new THREE.BufferGeometry();
    const n = ACROSS.length;
    const attribute = (size: number) => new THREE.BufferAttribute(new Float32Array(POINTS * n * size), size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', (this.position = attribute(3)));
    geometry.setAttribute('aShape', (this.shape = attribute(4)));
    geometry.setAttribute('aPower', (this.power = attribute(2)));
    const index: number[] = [];
    for (let i = 0; i < POINTS - 1; i++) {
      for (let k = 0; k < n - 1; k++) {
        const a = i * n + k;
        index.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
      }
    }
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, foamMaterial(LOOK));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3; // on top of the water
  }

  reset() {
    this.spare.push(...this.points);
    this.points.length = 0;
    this.drawing = false;
  }

  /** The scene moved over by `dx`: another wave is now the reference. */
  shift(dx: number) {
    for (const pt of this.points) pt.u += dx;
  }

  /** `drawing` is false when the board is not cutting the water: the old wake just fades. */
  update(dt: number, drawing: boolean, swimming: boolean) {
    const { trailLife } = tuning.spray;
    // On the face the wave draws the wake up with it. Swimming, it stays behind in the water.
    const drift = swimming ? tuning.wave.travelSpeed : tuning.spray.trailDrift;
    const { points } = this;
    for (const pt of points) {
      pt.age += dt;
      pt.u -= drift * dt;
    }
    while (points.length && points[points.length - 1].age > trailLife) this.spare.push(points.pop()!);

    if (drawing) this.extend(swimming);
    else if (this.drawing) points[0].strength = 0;
    this.drawing = drawing;
    this.mesh.visible = points.length > 1;
    if (this.mesh.visible) this.drape();
  }

  /** The newest point is glued to the tail. Every half a metre we leave it behind. */
  private extend(swimming: boolean) {
    const { points } = this;
    if (!this.drawing) this.leave().strength = 0; // a gap since the last wake: start from nothing
    const p = this.player;
    const u = p.u + Math.sin(p.heading) * TAIL;
    const z = p.z - Math.cos(p.heading) * TAIL;
    let last = points[1];
    if (!last || Math.hypot(points[0].u - last.u, points[0].z - last.z) > APART) {
      last = points[0];
      this.leave();
    }
    const head = points[0];
    head.u = u;
    head.z = z;
    head.age = 0;
    head.along = last ? last.along + Math.hypot(u - last.u, z - last.z) : this.along;
    head.swim = swimming ? 1 : 0;
    head.strength = swimming ? clamp(p.speed / tuning.swim.speed, 0, 1) * tuning.spray.swimWake : clamp(0.62 + p.carve * 0.5, 0, 1);
  }

  /** A new point at the front. */
  private leave(): TrailPoint {
    const point = this.spare.pop() ?? this.points.pop()!;
    const p = this.player;
    point.u = p.u + Math.sin(p.heading) * TAIL;
    point.z = p.z - Math.cos(p.heading) * TAIL;
    point.age = 0;
    point.along = this.points.length ? this.points[0].along : 0;
    this.points.unshift(point);
    return point;
  }

  private drape() {
    const { trailLife, trailWidth, trailSpread } = tuning.spray;
    const { points } = this;
    const n = ACROSS.length;
    const baseZ = this.player.z;
    this.mesh.position.z = baseZ;
    // Count metres from a whole repeat of the picture, to keep the numbers small.
    const from = Math.floor(points[points.length - 1].along / FOAM_REPEAT) * FOAM_REPEAT;
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      const old = pt.age / trailLife;
      // Its direction, looked at over a few points: that keeps sharp turns smooth.
      const before = points[Math.max(0, i - 2)];
      const after = points[Math.min(points.length - 1, i + 2)];
      const du = before.u - after.u;
      const dz = before.z - after.z;
      const length = Math.hypot(du, dz) || 1;
      const half = (trailWidth + trailSpread * Math.sqrt(old)) * lerp(0.75 + pt.strength * 0.35, 1.1, pt.swim) + 0.25;
      // On the inside of a turn it may not be wider than the turn itself, or it would fold over.
      const bend = ((before.u - pt.u) * (pt.z - after.z) - (before.z - pt.z) * (pt.u - after.u)) / (length * length * 0.25 * length + 0.001);
      for (let k = 0; k < n; k++) {
        const inside = bend * ACROSS[k] > 0 ? 1 / (1 + Math.abs(bend) * half) : 1;
        const side = ACROSS[k] * half * inside;
        const u = pt.u + (dz / length) * side;
        const z = pt.z - (du / length) * side;
        const v = i * n + k;
        this.position.setXYZ(v, u, this.sea.surface(u, z) + 0.03, z - baseZ);
        this.shape.setXYZW(v, ACROSS[k] * half, half, pt.along - from, old);
        this.power.setXY(v, pt.strength, pt.swim);
      }
    }
    this.mesh.geometry.setDrawRange(0, (points.length - 1) * (n - 1) * 6);
    this.position.needsUpdate = this.shape.needsUpdate = this.power.needsUpdate = true;
  }
}

const LOOK = {
  uniforms: { uFoamy: { value: tuning.spray.trailFoam }, uGlow: { value: tuning.spray.trailGlow } },
  vertex: /* glsl */ `
    attribute vec4 aShape;
    attribute vec2 aPower;
    varying vec4 vShape;
    varying vec2 vPower;
    void pass() {
      vShape = aShape;
      vPower = aPower;
    }`,
  fragment: /* glsl */ `
    uniform float uFoamy, uGlow;
    varying vec4 vShape;
    varying vec2 vPower;
    void paint() {
      float old = vShape.w;
      float young = 1.0 - old;
      vec2 at = vShape.xz;
      vec3 cloud = texture2D(uFoam, at / 6.0).rgb;
      vec3 small = texture2D(uFoam, at / 2.4 + 0.3).rgb;
      // One trail of churned water. It wanders a little, and its edges are never straight.
      float middle = (cloud.b - 0.5) * (0.25 + 0.9 * old) + (small.g - 0.5) * 0.35;
      float width = vShape.y * mix(0.34, 0.55, old) * (0.7 + 0.6 * cloud.g);
      float off = (vShape.x + middle) / width;
      float body = exp(-off * off * 1.4);
      // Solid behind the fins. Soon it falls apart into patches, and those into lace.
      float patches = smoothstep(0.3, 0.75, cloud.g * 0.55 + small.b * 0.55);
      float whole = mix(1.0, patches, smoothstep(0.04, 0.4, old));
      float cover = body * whole * mix(1.0, 0.4, old) * uFoamy * vPower.x * smoothstep(1.0, 0.45, old);
      float foam = lace(at / 2.2, cover) * 0.7 + lace(at.yx / 1.1 + 0.37, cover * 0.8) * 0.4;
      foam = min(foam, 1.0) * smoothstep(0.0, 0.03, old);
      // Air under the surface makes the water there a little lighter, without an edge.
      float bubbles = exp(-off * off * 0.7) * uGlow * vPower.x * young * young * cloud.b * smoothstep(0.0, 0.08, old);
      vec3 green = (uKey * 0.9 + uSky) * vec3(0.03, 0.44, 0.4);
      float alpha = foam + bubbles * (1.0 - foam);
      gl_FragColor = vec4(mix(green, foamLight(0.45 + 0.55 * foam), foam / max(alpha, 0.001)), alpha);
    }`,
};
