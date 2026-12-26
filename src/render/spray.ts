import * as THREE from 'three';
import { tuning } from '../tuning';
import { damp } from '../utils/math';
import type { Player } from '../player/player';
import { groundAt } from '../wave/ground';
import type { Sea } from '../wave/sea';
import { palette } from './palette';

/** One drop. Plain numbers in a fixed pool, so riding never allocates memory. */
interface Drop {
  life: number; // seconds left, <= 0 = free
  total: number;
  size: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
}

/** Chunky droplets thrown by the board, the lip and hard hits. */
export class Spray {
  readonly mesh: THREE.InstancedMesh;
  private drops: Drop[] = [];
  private next = 0;
  private owed = { board: 0, lip: 0, foam: 0 }; // fractions of a drop carried between frames
  private dummy = new THREE.Object3D();

  constructor(
    private sea: Sea,
    private player: Player,
  ) {
    const n = tuning.spray.maxParticles;
    this.mesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(1, 0),
      new THREE.MeshLambertMaterial({ color: palette.foam, emissive: palette.foamShade, emissiveIntensity: 0.45, flatShading: true }),
      n,
    );
    this.mesh.frustumCulled = false;
    for (let i = 0; i < n; i++) {
      this.drops.push({ life: 0, total: 1, size: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
    }
  }

  private get wave() {
    return this.sea.wave;
  }

  /** The scene moved over by `dx`: another wave is now the reference. */
  shift(dx: number) {
    for (const d of this.drops) d.x += dx;
  }

  update(dt: number, riding: boolean) {
    if (riding) this.emitFromBoard(dt);
    if (riding && this.player.stalling) this.owed.board += tuning.spray.stallRate * dt;
    for (const s of this.player.splashes) this.splash(s.u, s.z, s.size);
    this.player.splashes.length = 0;
    this.emitFromLip(dt);
    this.simulate(dt);
  }

  private emitFromBoard(dt: number) {
    const sp = tuning.spray;
    const p = this.player;
    const fast = p.speed / tuning.speed.max;
    const boost = 1 + p.pocket * sp.pocketBoost;

    this.owed.board += (sp.carveRate * p.carve * p.carve + sp.cruiseRate * fast) * boost * dt;
    this.owed.lip += sp.lipHitRate * p.lipHit * dt;

    const fwdX = -Math.sin(p.heading);
    const fwdZ = Math.cos(p.heading);
    // Water is flung to the OUTSIDE of the turn. Turning right (+) throws it left.
    const side = Math.sign(p.steer) || 1;
    const outX = fwdZ * side;
    const outZ = -fwdX * side;
    const y = this.sea.surface(p.u, p.z);

    while (this.owed.board >= 1) {
      this.owed.board--;
      const r = Math.random();
      const fan = sp.fan * (0.2 + p.carve * 1.1) * (0.4 + r);
      const along = -0.2 - Math.random() * 1.0; // from mid-board back to the tail
      this.spawn(
        p.u + fwdX * along + outX * 0.3,
        y + 0.1,
        p.z + fwdZ * along + outZ * 0.3,
        fwdX * p.speed * sp.inherit + outX * fan,
        sp.lift * (0.25 + p.carve * 0.9) * (0.4 + Math.random() * 0.8),
        fwdZ * p.speed * sp.inherit + outZ * fan,
      );
    }
    while (this.owed.lip >= 1) {
      this.owed.lip--;
      this.spawn(
        p.u - Math.random() * 0.6,
        y + 0.2,
        p.z + (Math.random() - 0.5) * 1.4,
        -2 - Math.random() * 4,
        sp.lift * (0.7 + Math.random()),
        p.speed * sp.inherit + (Math.random() - 0.5) * 6,
      );
    }
  }

  /** A ring of water thrown up and out by something falling in. */
  private splash(u: number, z: number, size: number) {
    const sp = tuning.spray;
    const y = this.sea.surface(u, z);
    for (let i = 0; i < sp.splashDrops * size; i++) {
      const angle = Math.random() * Math.PI * 2;
      const out = sp.splashSpeed * size * (0.15 + Math.random() * 0.6);
      const up = sp.splashSpeed * size * (0.5 + Math.random());
      this.spawn(u, y + 0.1, z, Math.cos(angle) * out, up, Math.sin(angle) * out);
    }
  }

  /** Mist exploding where the thrown lip hits the trough. */
  private emitFromLip(dt: number) {
    const sp = tuning.spray;
    const { tube } = this.wave;
    this.owed.foam += sp.foamRate * (1 + 2 * tube) * this.wave.breaking * this.wave.amount * dt;
    while (this.owed.foam >= 1) {
      this.owed.foam--;
      const z = this.wave.pocketZ - 8 + Math.random() * (5 + tube * (3 + tuning.barrel.fullReach));
      const u = this.wave.lipThrow + (Math.random() - 0.3) * 1.5;
      this.spawn(u, this.wave.height(u, z) + 0.2, z, 1 + Math.random() * 4, 3 + Math.random() * 5, Math.random() * 6);
    }
  }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    const d = this.drops[this.next];
    this.next = (this.next + 1) % this.drops.length; // when full, reuse the oldest
    d.total = d.life = tuning.spray.life * (0.6 + Math.random() * 0.8);
    d.size = tuning.spray.size * (0.5 + Math.random());
    d.x = x; d.y = y; d.z = z;
    d.vx = vx; d.vy = vy; d.vz = vz;
  }

  private simulate(dt: number) {
    const { dummy } = this;
    const airDrag = 1 - damp(1.2, dt);
    // Instances are stored relative to the player to keep GPU numbers small.
    this.mesh.position.z = this.player.z;
    let shown = 0;
    for (const d of this.drops) {
      if (d.life <= 0) continue;
      d.life -= dt;
      d.vy -= tuning.spray.gravity * dt;
      d.vx *= airDrag;
      d.vz *= airDrag;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.vy < 0 && d.y < Math.max(this.wave.height(d.x, d.z), groundAt(d.x + this.wave.x, d.z))) d.life = 0; // back in the water, or on the sand
      if (d.life <= 0) continue;
      dummy.position.set(d.x, d.y, d.z - this.player.z);
      dummy.rotation.set(d.life * 9, d.life * 7, 0);
      dummy.scale.setScalar(d.size * Math.sqrt(d.life / d.total));
      dummy.updateMatrix();
      this.mesh.setMatrixAt(shown++, dummy.matrix);
    }
    this.mesh.count = shown;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
