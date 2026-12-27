import * as THREE from 'three';
import { tuning } from '../tuning';
import { hash } from '../utils/math';
import type { PropRow } from '../wave/beach';
import { groundAt } from '../wave/ground';

/**
 * An endless row of the same thing along the beach. There are only `count` of
 * them: once you pass one it hops to the front. Number `id` always gets the same
 * random look, so the beach never flickers.
 */
export class ShoreRow {
  readonly mesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private first = NaN;

  constructor(
    geometry: THREE.BufferGeometry,
    private count: number,
    private gap: number,
    /** Set position, rotation and scale. `position.z` is measured from the thing's own slot. */
    private place: (id: number, d: THREE.Object3D) => void,
    private tints?: THREE.Color[],
    material: THREE.Material | THREE.Material[] = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }),
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.frustumCulled = false;
  }

  update(shore: number, z: number) {
    this.mesh.position.x = shore;
    const first = Math.floor((z - (this.count * this.gap) / 2) / this.gap);
    if (first === this.first) return;
    this.first = first;
    const d = this.dummy;
    for (let i = 0; i < this.count; i++) {
      const id = first + i;
      d.rotation.set(0, hash(id * 5.9) * Math.PI * 2, 0);
      d.scale.setScalar(1);
      this.place(id, d);
      d.position.z += id * this.gap;
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
      if (this.tints) this.mesh.setColorAt(i, this.tints[Math.floor(hash(id * 6.7) * this.tints.length)]);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/** Things from beach.ts, standing on the sand. `pose` can tilt or turn them. */
export function propRow(geometry: THREE.BufferGeometry, count: number, row: PropRow, pose?: (id: number, d: THREE.Object3D) => void, tints?: THREE.Color[], material?: THREE.Material | THREE.Material[]) {
  return new ShoreRow(geometry, count, row.gap, (id, d) => {
    const prop = row.at(id);
    d.position.set(prop.inland, groundAt(tuning.coast.shore + prop.inland, prop.z) - 0.1, prop.z - id * row.gap);
    d.scale.setScalar(prop.scale);
    pose?.(id, d);
  }, tints, material);
}
