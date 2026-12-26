import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp, damp, lerp, smoothstep } from '../utils/math';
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
  private wide = 1; // 1 = pulled back for waiting and paddling, 0 = riding
  private shake = 0; // seconds of shaking left
  private air = 0; // 1 = airborne
  private show = 0; // 1 = turned to look at a barrel from outside
  /** 0 = outside, 1 = under the lip with the surfer. */
  tube = 0;

  constructor(
    private player: Player,
    private wave: Wave,
  ) {}

  /** Jump straight to the surfer next frame, with no smoothing. */
  reset() {
    this.snap = true;
  }

  private view = 0;
  get viewName() {
    return tuning.camera.views[this.view].name;
  }
  /** C: near or far. */
  nextView() {
    this.view = (this.view + 1) % tuning.camera.views.length;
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
    const surferY = p.airborne ? p.y : this.wave.height(p.u, p.z);
    this.air = lerp(this.air, p.airborne ? 1 : 0, ease(c.airRate));
    this.tube = lerp(this.tube, p.inBarrel || p.enteringBarrel ? 1 : 0, ease(c.barrelRate));
    const { tube } = this;
    const { barrelPhase, barrelClock } = this.wave;
    const barrelUp = barrelPhase === 'forming' || (barrelPhase === 'open' && barrelClock < c.showTime);
    this.show = lerp(this.show, barrelUp && !p.tubing && !p.airborne ? 1 : 0, ease(c.showRate));
    const show = this.show * (1 - tube);
    const close = Math.max(this.wide, tube); // follow the surfer exactly
    this.focusU = lerp(this.focusU, lerp(this.wave.faceWidth * 0.5, p.u, lerp(c.crossFollow, 1, close)), ease(c.followRate));
    this.focusY = lerp(this.focusY, surferY * lerp(c.heightFollow, 1, tube), ease(c.followRate));
    this.wide = lerp(this.wide, wideShot ? 1 : 0, ease(c.paddleRate));
    // Once the wave has rolled on without us, get behind it too and watch it go.
    const over = this.wide * smoothstep(0, 9, -p.u);
    const bias = (c.faceBiasDeg * (1 - tube) + c.paddleBiasDeg * this.wide + c.showBiasDeg * show) * (1 - over) * DEG;
    this.yaw = lerp(this.yaw, p.heading * c.yawFollow * (1 - this.wide) + bias, ease(c.yawRate));
    this.roll = lerp(this.roll, -p.steer * p.carve * c.rollDeg * DEG, ease(c.rollRate));
    const speed01 = clamp((p.speed - tuning.steering.fullTurnSpeed) / (tuning.speed.max - tuning.steering.fullTurnSpeed), 0, 1);
    this.kick = lerp(this.kick, speed01, ease(c.fovRate));

    // 2. Ideal spot: behind, above, and a little to the beach side.
    const dirX = -Math.sin(this.yaw); // the way the camera faces, flattened
    const dirZ = Math.cos(this.yaw);
    const view = c.views[this.view];
    const openBack = c.distance * view.distance + this.kick * c.speedPullback + this.wide * c.paddleDistance + this.air * c.airDistance + show * c.showBack;
    const back = lerp(openBack, c.barrelDistance, tube);
    let x = this.focusU - dirX * back + lerp(c.side + show * c.showSide, c.barrelSide, tube) * (1 - over);
    const z = p.z - dirZ * back + show * c.showAhead;
    let y = this.focusY + lerp(c.height * view.height + this.wide * c.paddleHeight, c.barrelHeight, tube);

    // 3. Stay in front of the falling lip, never behind that curtain of water...
    // unless we are in the barrel, where behind the curtain is the whole point.
    const lipReach = this.wave.lipThrow * Math.min(1, this.wave.lipProgress(z - this.wave.pocketZ) * 2);
    if (lipReach > 0 && p.u > 0) x = lerp(Math.max(x, lipReach + c.lipClearance), x, tube);

    // 4. Stay above the water, both at the camera and along the view to the surfer.
    const clearance = lerp(c.clearance, c.barrelClearance, tube);
    let need = 0;
    for (let i = 0; i <= 4; i++) {
      const t = i / 5; // 0 = camera, towards 1 = surfer
      const px = lerp(x, p.u, t);
      const pz = lerp(z, p.z, t);
      const lineY = lerp(y, surferY + c.lookHeight, t);
      const margin = clearance * (1 - t * 0.7);
      // Lifting the camera only lifts this point by (1 - t), hence the divide.
      need = Math.max(need, (this.wave.surface(px, pz) + margin - lineY) / (1 - t));
    }
    this.lift = lerp(this.lift, need, ease(c.followRate * 2));
    y += this.lift;
    // Smoothing could lag behind a rising wave, so this last rule is absolute.
    const floor = this.wave.surface(x, z) + clearance * 0.6;
    y = Math.max(y, floor);
    // Under the lip there is a ceiling too. In a tight squeeze, stay above water.
    if (tube > 0.5) y = Math.max(floor, Math.min(y, this.wave.roof(x, z) - clearance));
    this.camera.position.set(x, y, z);

    // 5. Look past the surfer, down the line.
    const look = lerp(c.lookAhead, c.barrelLook, tube);
    this.target.set(
      lerp(this.focusU, p.u, 0.5) + dirX * look,
      lerp(this.focusY, surferY, 0.5) + c.lookHeight,
      p.z + dirZ * look,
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

    // `fov` is top to bottom. On a phone held upright that leaves the sides very
    // narrow, so open up until we see at least `minWideFov` across.
    const tall = (2 * Math.atan(Math.tan((c.minWideFov * DEG) / 2) / this.camera.aspect)) / DEG;
    const fov = Math.min(c.maxFov, Math.max(c.fov, tall) + this.kick * c.fovSpeedKick);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.snap = false;
  }
}
