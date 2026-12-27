import * as THREE from 'three';
import { tuning } from '../tuning';
import { hash } from '../utils/math';
import type { PropRow } from '../wave/beach';
import { groundAt } from '../wave/ground';

type Tints = THREE.Color[] | ((id: number) => THREE.Color);

interface RowOptions {
  /** Leave out the ones this near (metres): something better is drawn there. */
  notWithin?: number;
  /** Which ones belong to this row at all? */
  only?: (id: number) => boolean;
  /** Do not draw the row at all when none of it can be on screen. Give the reach: how far from the waterline it goes, and how high. */
  reach?: number;
}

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
    private tints?: Tints,
    material: THREE.Material | THREE.Material[] = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }),
    private options: RowOptions = {},
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.frustumCulled = options.reach !== undefined;
    if (options.reach !== undefined) this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), (count * gap) / 2 + options.reach);
  }

  update(shore: number, z: number) {
    const { mesh, count, gap, dummy: d, options } = this;
    mesh.position.x = shore;
    const first = Math.round(z / gap - count / 2);
    if (first === this.first) return;
    this.first = first;
    const middle = (first + count / 2) * gap;
    const skip = Math.round((options.notWithin ?? 0) / gap);
    let n = 0;
    for (let id = first; id < first + count; id++) {
      if (skip && Math.abs(id - first - count / 2 + 0.5) < skip) continue;
      if (options.only && !options.only(id)) continue;
      d.rotation.set(0, hash(id * 5.9) * Math.PI * 2, 0);
      d.scale.setScalar(1);
      this.place(id, d);
      if (d.scale.x === 0) continue;
      d.position.z += id * gap;
      d.updateMatrix();
      mesh.setMatrixAt(n, d.matrix);
      const { tints } = this;
      if (tints) mesh.setColorAt(n, typeof tints === 'function' ? tints(id) : tints[Math.floor(hash(id * 6.7) * tints.length)]);
      n++;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.boundingSphere?.center.set(20, 5, middle);
  }
}

/** Things from beach.ts, standing on the sand. `pose` can tilt or turn them. */
export function propRow(
  geometry: THREE.BufferGeometry, count: number, row: PropRow, pose?: (id: number, d: THREE.Object3D) => void,
  tints?: Tints, material?: THREE.Material | THREE.Material[], options?: RowOptions,
) {
  return new ShoreRow(geometry, count, row.gap, (id, d) => {
    const prop = row.at(id);
    d.position.set(prop.inland, groundAt(tuning.coast.shore + prop.inland, prop.z) - 0.1, prop.z - id * row.gap);
    d.scale.setScalar(prop.scale);
    pose?.(id, d);
  }, tints, material, options);
}
