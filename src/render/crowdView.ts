import * as THREE from 'three';
import type { Crowd } from '../game/crowd';
import type { Sea } from '../wave/sea';
import { palette } from './palette';
import { type Look, Surfer } from './surfer';

const SIGHT = 340; // metres along the coast. Further away is lost in the haze

const list = (...colors: string[]) => colors.map((c) => new THREE.Color(c));
const SUITS = list('#ff5a36', '#7a5cff', '#37c978', '#ffffff', '#ff9a1f', '#1f7fe0', '#e8348b', '#1b1b26');
const BOARDS = list('#fff6dc', '#ffd21f', '#ff7ab8', '#8ff0e0', '#ffffff', '#b5e853', '#c9a7ff');
const SHORTS = list('#2b4a6b', '#1b1b26', '#ffd21f', '#37c978', '#ff5a36');
const SKINS = list('#e9a873', '#8d5a3a', '#f3c69b', '#6f4428');
const HAIRS = list('#5b2d12', '#1b1b26', '#e8c25a', '#a8401c', '#ff7ab8');

/**
 * Draws the other surfers. Each one is a full `Surfer`, with all the same moves as
 * you, but those are only used as puppets: we never put them in the scene. Instead
 * we copy where every bone ended up into instanced meshes, one per kind of bone, so
 * two dozen people cost about fifteen draw calls instead of six hundred.
 */
export class CrowdView {
  readonly group = new THREE.Group();
  private puppets: Surfer[];
  private bones: { mesh: THREE.InstancedMesh; parts: THREE.Mesh[] }[] = [];
  private shadows: THREE.InstancedMesh;
  private hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(
    private crowd: Crowd,
    sea: Sea,
  ) {
    this.puppets = crowd.buddies.map((b, i) => new Surfer(sea, b, lookOf(i)));

    // Sort the bones of everybody by shape.
    const kinds = new Map<THREE.BufferGeometry, THREE.Mesh[]>();
    for (const puppet of this.puppets) {
      puppet.group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const same = kinds.get(o.geometry);
        if (same) same.push(o);
        else kinds.set(o.geometry, [o]);
      });
    }
    for (const [geometry, parts] of kinds) {
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ flatShading: true, side: THREE.DoubleSide }), parts.length);
      parts.forEach((part, i) => mesh.setColorAt(i, (part.material as THREE.MeshLambertMaterial).color));
      this.bones.push({ mesh, parts });
    }
    this.shadows = new THREE.InstancedMesh(
      this.puppets[0].shadow.geometry,
      new THREE.MeshBasicMaterial({ color: '#04384a', transparent: true, opacity: 0.25, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
      this.puppets.length,
    );
    this.shadows.renderOrder = 2; // on top of the water
    for (const mesh of [...this.bones.map((b) => b.mesh), this.shadows]) {
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  update(dt: number, playerZ: number) {
    // Measured from the player, to keep GPU numbers small.
    this.group.position.z = playerZ;
    this.puppets.forEach((puppet, i) => {
      const b = this.crowd.buddies[i];
      const near = (puppet.group.visible = Math.abs(b.z - playerZ) < SIGHT);
      if (near) {
        b.settle();
        puppet.update(dt);
        puppet.group.position.z -= playerZ;
        puppet.group.updateMatrixWorld(true);
        puppet.shadow.position.z -= playerZ;
        puppet.shadow.updateMatrix();
      }
      this.shadows.setMatrixAt(i, near && puppet.shadow.visible ? puppet.shadow.matrix : this.hidden);
    });
    this.shadows.instanceMatrix.needsUpdate = true;
    const perPuppet = (parts: THREE.Mesh[]) => parts.length / this.puppets.length;
    for (const { mesh, parts } of this.bones) {
      const each = perPuppet(parts);
      parts.forEach((part, i) => mesh.setMatrixAt(i, this.puppets[Math.floor(i / each)].group.visible ? part.matrixWorld : this.hidden));
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

/** Walk through the lists at different paces, so no two neighbours match. */
function lookOf(i: number): Look {
  const pick = (colors: THREE.Color[], step: number) => colors[(i * step + Math.floor(i / colors.length)) % colors.length];
  return { suit: pick(SUITS, 3), board: pick(BOARDS, 2), shorts: pick(SHORTS, 2), skin: pick(SKINS, 1), hair: pick(HAIRS, 3), stripe: palette.boardStripe };
}
