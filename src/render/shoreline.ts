import * as THREE from 'three';
import { tuning } from '../tuning';
import { groundAt } from '../wave/ground';
import type { Sea } from '../wave/sea';
import { palette } from './palette';

const STEP = 4; // metres between the rows near you
const NEAR = 26; // of those, each way
const FAR = [125, 160, 210, 290, 420, 640]; // and then ever wider apart
const SEARCH = 1.6; // metres per step when looking for the water's edge
const DRY = 17; // start looking this far up the sand while a wave runs up it. None gets that far
const CALM = 2; // and from here the rest of the time

/** The white line where the sea meets the sand. It runs up and back with every wave. */
export class Shoreline {
  readonly mesh: THREE.Mesh;
  private rows: number[] = [];
  private from = DRY;
  private position: THREE.BufferAttribute;

  constructor(private sea: Sea) {
    for (const far of FAR) this.rows.push(-far, far);
    for (let i = -NEAR; i <= NEAR; i++) this.rows.push(i * STEP);
    this.rows.sort((a, b) => a - b);

    // Three points per row: just up the sand, at the edge, and fading out into the water.
    const colors: number[] = [];
    const index: number[] = [];
    const { r, g, b } = palette.foam;
    this.rows.forEach((_, i) => {
      for (const alpha of [0.35, 0.95, 0]) colors.push(r, g, b, alpha);
      if (!i) return;
      const a = i * 3;
      for (const k of [0, 1]) index.push(a + k - 3, a + k, a + k - 2, a + k, a + k + 1, a + k - 2);
    });
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(this.rows.length * 9), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2; // on top of the water
  }

  update(playerZ: number) {
    const { sea } = this;
    const base = Math.round(playerZ / STEP) * STEP;
    this.mesh.position.z = base;
    const { shore } = tuning.coast;
    this.from = sea.waves.some((w) => w.x > shore - 25 && w.x < shore + 25) ? DRY : CALM;
    this.rows.forEach((row, i) => {
      const z = base + row;
      const edge = this.edge(z);
      const width = 2.4 + Math.sin(z * 0.23) * 0.8;
      [0.5, 0, -width].forEach((dx, k) => {
        const u = edge + dx;
        this.position.setXYZ(i * 3 + k, u, Math.max(sea.surface(u, z), groundAt(u + sea.wave.x, z)) + 0.05, row);
      });
    });
    this.position.needsUpdate = true;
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
