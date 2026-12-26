import * as THREE from 'three';
import { tuning } from '../tuning';
import { hash, lerp } from '../utils/math';
import { spotNear, type Sea } from '../wave/sea';
import { palette } from './palette';
import { weld } from './shapes';

const PER_SPOT = 6;
const SPOTS = 3; // the nearest one and its neighbours along the coast
const SCALE = 1.3; // same toy proportions as the player

const SHIRTS = ['#ff5a36', '#7a5cff', '#37c978', '#ffffff', '#ff9a1f', '#1f7fe0'];
const BOARDS = ['#fff6dc', '#ffd21f', '#ff7ab8', '#8ff0e0', '#ffffff', '#b5e853'];
const SKINS = ['#e9a873', '#8d5a3a', '#f3c69b', '#6f4428'];

/**
 * The other surfers. They sit in the line-up at every spot along the coast, so
 * you can see where to go. For now all they do is float.
 *
 * Each person is three instanced meshes, because an instance can only have one
 * tint: board, shirt, and skin. Hair and shorts are painted on.
 */
export class Lineup {
  readonly group = new THREE.Group();
  private parts: THREE.InstancedMesh[];
  private dummy = new THREE.Object3D();
  private up = new THREE.Vector3();
  private spin = new THREE.Quaternion();
  private painted = NaN; // the spot the tints were last set for

  constructor(private sea: Sea) {
    const material = () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.parts = [makeBoard(), makeShirt(), makeSkin()].map((g) => new THREE.InstancedMesh(g, material(), PER_SPOT * SPOTS));
    for (const mesh of this.parts) {
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  /** `time` in seconds, for the bobbing. Positions are measured from the player to keep GPU numbers small. */
  update(playerZ: number, time: number) {
    const { sea, dummy } = this;
    const { spotGap, crowdX, crowdDeep, crowdWide } = tuning.coast;
    const middle = spotNear(playerZ);
    this.group.position.z = playerZ;
    let i = 0;
    for (let spot = -1; spot <= 1; spot++) {
      const spotZ = middle + spot * spotGap;
      for (let n = 0; n < PER_SPOT; n++, i++) {
        const id = Math.round(spotZ / spotGap) * PER_SPOT + n;
        const u = crowdX - hash(id * 3.7) * crowdDeep - sea.wave.x + Math.sin(time * 0.3 + n) * 0.5;
        const z = spotZ + ((n + 0.5 + (hash(id * 9.1) - 0.5) * 0.7) / PER_SPOT - 0.5) * 2 * crowdWide;
        // Lie on the water, whatever it is doing, looking out to sea for the next one.
        const e = 0.8;
        this.up.set(sea.surface(u - e, z) - sea.surface(u + e, z), 2 * e, sea.surface(u, z - e) - sea.surface(u, z + e)).normalize();
        dummy.position.set(u, sea.surface(u, z) + 0.05 + Math.sin(time * 2.1 + n * 1.9) * 0.05, z - playerZ);
        dummy.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, this.up);
        this.spin.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -Math.PI / 2 + (hash(id * 5.3) - 0.5) * 1.4 + Math.sin(time * 0.5 + n * 2) * 0.12);
        dummy.quaternion.multiply(this.spin);
        dummy.scale.setScalar(SCALE * lerp(0.92, 1.1, hash(id * 2.3)));
        dummy.updateMatrix();
        for (const mesh of this.parts) mesh.setMatrixAt(i, dummy.matrix);
      }
    }
    for (const mesh of this.parts) mesh.instanceMatrix.needsUpdate = true;
    if (this.painted !== middle) this.paint(middle);
  }

  private paint(middle: number) {
    this.painted = middle;
    const c = new THREE.Color();
    const first = (Math.round(middle / tuning.coast.spotGap) - 1) * PER_SPOT;
    [BOARDS, SHIRTS, SKINS].forEach((colors, part) => {
      const mesh = this.parts[part];
      for (let i = 0; i < mesh.count; i++) {
        // Walk through the list, so neighbours never match.
        const pick = Math.abs(first + i) * (part + 1) + Math.floor(i / PER_SPOT);
        mesh.setColorAt(i, c.set(colors[pick % colors.length]));
      }
      mesh.instanceColor!.needsUpdate = true;
    });
  }
}

// All built looking along +Z, sitting astride with the legs in the water.

function makeBoard() {
  return weld([
    [new THREE.CylinderGeometry(0.36, 0.36, 0.1, 10).scale(1, 1, 3.5).translate(0, 0.1, 0), '#ffffff'],
    [new THREE.BoxGeometry(0.07, 0.03, 2.2).translate(0, 0.16, 0), '#9a9a9a'],
  ]);
}

function makeShirt() {
  const sleeve = (x: number) => new THREE.CylinderGeometry(0.09, 0.09, 0.34, 6).rotateX(-0.6).translate(x, 0.75, 0.0);
  return weld([
    [new THREE.CylinderGeometry(0.2, 0.22, 0.52, 7).translate(0, 0.62, -0.15), '#ffffff'],
    [sleeve(-0.27), '#ffffff'],
    [sleeve(0.27), '#ffffff'],
  ]);
}

function makeSkin() {
  const forearm = (x: number) => new THREE.CylinderGeometry(0.07, 0.07, 0.4, 6).rotateX(-1).translate(x, 0.5, 0.2);
  const leg = (x: number) => new THREE.CylinderGeometry(0.1, 0.09, 0.62, 6).rotateZ(x * 1.6).translate(x, -0.05, 0.08);
  const eye = (x: number) => new THREE.IcosahedronGeometry(0.045, 1).translate(x, 1.17, 0.16);
  return weld([
    [new THREE.IcosahedronGeometry(0.27, 1).translate(0, 1.14, -0.08), '#ffffff'],
    [new THREE.IcosahedronGeometry(0.29, 1).scale(1.04, 0.95, 1).translate(0, 1.21, -0.17), palette.hair],
    [eye(-0.1), '#1b1b26'],
    [eye(0.1), '#1b1b26'],
    [forearm(-0.28), '#ffffff'],
    [forearm(0.28), '#ffffff'],
    [leg(-0.38), '#ffffff'],
    [leg(0.38), '#ffffff'],
    [new THREE.CylinderGeometry(0.23, 0.25, 0.24, 7).translate(0, 0.28, -0.12), '#2b4a6b'],
  ]);
}
