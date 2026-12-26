import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp } from '../utils/math';
import type { Player } from '../player/player';
import type { Sea } from '../wave/sea';
import { palette } from './palette';

const POINTS = 90;
const TAIL = 1.0; // the wake starts this far behind the board's centre

interface TrailPoint {
  u: number;
  z: number;
  sideU: number; // unit vector across the wake
  sideZ: number;
  age: number;
  strength: number;
}

/** The foam line drawn on the water behind the board: a ribbon draped over the wave. */
export class Trail {
  readonly mesh: THREE.Mesh;
  private points: TrailPoint[] = []; // newest first
  private sinceLast = 0;
  private position: THREE.BufferAttribute;
  private color: THREE.BufferAttribute;

  constructor(
    private sea: Sea,
    private player: Player,
  ) {
    const geo = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.BufferAttribute(new Float32Array(POINTS * 8), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.position);
    geo.setAttribute('color', this.color);
    const index: number[] = [];
    for (let i = 0; i < POINTS - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(index);
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2; // on top of the water
  }

  reset() {
    this.points.length = 0;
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

    for (const pt of this.points) {
      pt.age += dt;
      pt.u -= drift * dt;
    }
    while (this.points.length && this.points[this.points.length - 1].age > trailLife) this.points.pop();

    if (drawing) this.extend(dt, swimming);
    this.drape();
  }

  /** The newest point is glued to the tail. Every so often we leave it behind. */
  private extend(dt: number, swimming: boolean) {
    const { trailLife } = tuning.spray;
    const p = this.player;
    const sin = Math.sin(p.heading);
    const cos = Math.cos(p.heading);
    this.sinceLast += dt;
    if (!this.points.length || this.sinceLast > trailLife / (POINTS - 2)) {
      this.sinceLast = 0;
      const recycled = this.points.length >= POINTS ? this.points.pop() : undefined;
      this.points.unshift(recycled ?? { u: 0, z: 0, sideU: 0, sideZ: 0, age: 0, strength: 0 });
    }
    const head = this.points[0];
    head.u = p.u + sin * TAIL;
    head.z = p.z - cos * TAIL;
    head.sideU = cos;
    head.sideZ = sin;
    head.age = 0;
    head.strength = swimming ? clamp(p.speed / tuning.swim.speed, 0, 1) * 0.45 : clamp(0.5 + p.carve * 0.6, 0, 1);
  }

  private drape() {
    const { trailLife, trailWidth, trailSpread } = tuning.spray;
    const p = this.player;
    const pos = this.position.array as Float32Array;
    const col = this.color.array as Float32Array;
    this.mesh.position.z = p.z;
    this.points.forEach((pt, i) => {
      const old = pt.age / trailLife;
      const half = (trailWidth + trailSpread * old) * (0.6 + pt.strength * 0.5);
      const alpha = pt.strength * (1 - old) * 0.9;
      for (const k of [0, 1]) {
        const dir = k ? 1 : -1;
        const u = pt.u + pt.sideU * half * dir;
        const z = pt.z + pt.sideZ * half * dir;
        const v = (i * 2 + k) * 3;
        pos[v] = u;
        pos[v + 1] = this.sea.surface(u, z) + 0.05;
        pos[v + 2] = z - p.z;
        const c = (i * 2 + k) * 4;
        palette.foam.toArray(col, c);
        col[c + 3] = alpha;
      }
    });
    this.mesh.geometry.setDrawRange(0, Math.max(0, this.points.length - 1) * 6);
    this.position.needsUpdate = true;
    this.color.needsUpdate = true;
  }
}
