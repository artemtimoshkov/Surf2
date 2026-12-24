import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp, damp, lerp } from '../utils/math';
import type { Player } from '../player/player';
import type { Wave } from '../wave/wave';

const DEG = Math.PI / 180;

/**
 * Third-person chase camera, looking down the line.
 *
 * It follows a lagging "focus" point instead of the surfer directly, so the
 * surfer moves around the frame as they climb and drop. Only the across-wave
 * and vertical parts lag: lagging the fast down-the-line part would turn every
 * tiny frame-time wobble into visible judder.
 */
export class ChaseCamera {
  readonly camera = new THREE.PerspectiveCamera(tuning.camera.fov, 1, 0.1, 2500);
  private focusU = 0;
  private focusY = 0;
  private yaw = 0;
  private roll = 0;
  private kick = 0; // 0..1 smoothed speed, drives FOV and pull-back
  private lift = 0; // smoothed extra height needed to clear the water
  private target = new THREE.Vector3();
  private snap = true;
  private wide = 1; // 1 = pulled back for paddling, 0 = riding
  private shake = 0; // seconds of shaking left

  constructor(
    private player: Player,
    private wave: Wave,
  ) {}

  /** Jump straight to the surfer next frame, with no smoothing. */
  reset() {
    this.snap = true;
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Wipeouts only. */
  startShake() {
    this.shake = tuning.camera.shakeTime;
  }

  /** `wideShot` pulls back and turns to show the wave coming from behind. */
  update(dt: number, wideShot: boolean) {
    const c = tuning.camera;
    const p = this.player;
    const ease = (rate: number) => (this.snap ? 1 : damp(rate, dt));

    // 1. Smooth everything we follow.
    const surferY = this.wave.height(p.u, p.z);
    this.focusU = lerp(this.focusU, lerp(this.wave.faceWidth * 0.5, p.u, lerp(c.crossFollow, 1, this.wide)), ease(c.followRate));
    this.focusY = lerp(this.focusY, surferY * c.heightFollow, ease(c.followRate));
    this.wide = lerp(this.wide, wideShot ? 1 : 0, ease(c.paddleRate));
    const bias = (c.faceBiasDeg + c.paddleBiasDeg * this.wide) * DEG;
    this.yaw = lerp(this.yaw, p.heading * c.yawFollow * (1 - this.wide) + bias, ease(c.yawRate));
    this.roll = lerp(this.roll, -p.steer * p.carve * c.rollDeg * DEG, ease(c.rollRate));
    const speed01 = clamp((p.speed - tuning.steering.fullTurnSpeed) / (tuning.speed.max - tuning.steering.fullTurnSpeed), 0, 1);
    this.kick = lerp(this.kick, speed01, ease(c.fovRate));

    // 2. Ideal spot: behind, above, and a little to the beach side.
    const dirX = -Math.sin(this.yaw); // the way the camera faces, flattened
    const dirZ = Math.cos(this.yaw);
    const back = c.distance + this.kick * c.speedPullback + this.wide * c.paddleDistance;
    let x = this.focusU - dirX * back + c.side;
    const z = p.z - dirZ * back;
    let y = this.focusY + c.height + this.wide * c.paddleHeight;

    // 3. Stay in front of the falling lip, never behind that curtain of water.
    const lipReach = this.wave.lipThrow * Math.min(1, this.wave.lipProgress(z - this.wave.pocketZ) * 2);
    if (lipReach > 0 && p.u > 0) x = Math.max(x, lipReach + c.lipClearance);

    // 4. Stay above the water, both at the camera and along the view to the surfer.
    let need = 0;
    for (let i = 0; i <= 4; i++) {
      const t = i / 5; // 0 = camera, towards 1 = surfer
      const px = lerp(x, p.u, t);
      const pz = lerp(z, p.z, t);
      const lineY = lerp(y, surferY + c.lookHeight, t);
      const margin = c.clearance * (1 - t * 0.7);
      // Lifting the camera only lifts this point by (1 - t), hence the divide.
      need = Math.max(need, (this.wave.surface(px, pz) + margin - lineY) / (1 - t));
    }
    this.lift = lerp(this.lift, need, ease(c.followRate * 2));
    y += this.lift;
    // Smoothing could lag behind a rising wave, so this last rule is absolute.
    y = Math.max(y, this.wave.surface(x, z) + c.clearance * 0.6);
    this.camera.position.set(x, y, z);

    // 5. Look past the surfer, down the line.
    this.target.set(
      lerp(this.focusU, p.u, 0.5) + dirX * c.lookAhead,
      lerp(this.focusY, surferY, 0.5) + c.lookHeight,
      p.z + dirZ * c.lookAhead,
    );
    this.camera.lookAt(this.target);
    this.camera.rotateZ(this.roll);
    if (this.shake > 0) {
      this.shake -= dt;
      const size = c.shake * Math.max(0, this.shake / c.shakeTime);
      this.camera.position.x += (Math.random() - 0.5) * size;
      this.camera.position.y += Math.random() * size; // only upwards: never into the water
    }

    // Lefts: mirror the finished camera, to match the mirrored world.
    if (this.wave.spec.dir === -1) {
      this.camera.position.x *= -1;
      this.camera.quaternion.y *= -1;
      this.camera.quaternion.z *= -1;
    }

    const fov = c.fov + this.kick * c.fovSpeedKick;
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.snap = false;
  }
}
