import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp, damp, lerp } from '../utils/math';
import type { Look } from '../game/game';
import type { Player } from '../player/player';
import type { Sea } from '../wave/sea';
import { groundAt } from '../wave/ground';

const DEG = Math.PI / 180;

export type Shot = 'ride' | 'free';

/**
 * Third-person chase camera. Two ways of looking, blended into each other:
 *   ride   down the line, with the wave on one side
 *   free   swimming and walking: straight behind you, whichever way you go, even under water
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
  private free = 0; // 1 = swimming about
  /** Is the camera itself under water? */
  submerged = false;
  private shake = 0; // seconds of shaking left
  private air = 0; // 1 = airborne
  private show = 0; // 1 = turned to look at a barrel from outside
  private glance = 0; // 1 = keeping an eye on somebody paddling out
  private stage = 0; // 1 = where a game on the beach wants the camera: here, looking there. In the world, not in the scene
  private stageEye = new THREE.Vector3();
  private stageAt = new THREE.Vector3();
  /** 0 = outside, 1 = under the lip with the surfer. */
  tube = 0;

  constructor(
    private player: Player,
    private sea: Sea,
  ) {}

  private get wave() {
    return this.sea.wave;
  }

  /** The scene moved over by `dx`: another wave is now the reference. */
  shift(dx: number) {
    this.focusU += dx;
  }

  /** Jump straight to the surfer next frame, with no smoothing. */
  reset() {
    this.snap = true;
    this.lookYaw = this.lookPitch = 0;
  }

  /**
   * Looking around. The drag turns the camera round the surfer, on top of whatever
   * it was doing. Let go and it stays there while you float. Once you get moving
   * it swings back behind you.
   */
  look(drag: { yaw: number; pitch: number }, held: boolean, moving: boolean, dt: number) {
    const l = tuning.look;
    this.lookYaw += drag.yaw;
    this.lookPitch = clamp(this.lookPitch + drag.pitch, l.minPitch, l.maxPitch);
    this.sinceLook = held ? 0 : this.sinceLook + dt;
    if (!moving || this.sinceLook < l.returnAfter) return;
    const back = 1 - damp(l.returnRate, dt);
    this.lookYaw = Math.atan2(Math.sin(this.lookYaw), Math.cos(this.lookYaw)) * back; // the short way round
    this.lookPitch *= back;
  }
  private lookYaw = 0;
  private lookPitch = 0;
  private sinceLook = 0; // seconds since the mouse was let go

  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Wipeouts only. */
  startShake() {
    this.shake = tuning.camera.shakeTime;
  }

  /** How much the camera faces down the line: 1 = along +Z, 0 = out to sea or at the beach. */
  get lookZ() {
    return Math.cos(this.yaw + this.lookYaw);
  }

  /** The highest thing underneath: water or sand. */
  private top(u: number, z: number) {
    return Math.max(this.sea.surface(u, z), groundAt(u + this.wave.x, z));
  }

  /** `glance`: look a little more towards the beach, somebody is coming from there. `look`: a game on the beach wants the camera. */
  update(dt: number, shot: Shot, glance = false, look: Look | null = null) {
    const c = tuning.camera;
    const p = this.player;
    const ease = (rate: number) => (this.snap ? 1 : damp(rate, dt));

    // 1. Smooth everything we follow.
    const surferY = p.airborne ? p.y : lerp(this.sea.surface(p.u, p.z), p.y + c.walkLift, p.afoot);
    this.free = lerp(this.free, shot === 'free' ? 1 : 0, ease(c.swimRate));
    const { free } = this;
    this.air = lerp(this.air, p.airborne ? 1 : 0, ease(c.airRate));
    this.tube = lerp(this.tube, p.inBarrel || p.enteringBarrel ? 1 : 0, ease(c.barrelRate));
    const { tube } = this;
    const { barrelPhase, barrelClock } = this.wave;
    const barrelUp = barrelPhase === 'forming' || (barrelPhase === 'open' && barrelClock < c.showTime);
    this.show = lerp(this.show, barrelUp && !p.tubing && !p.airborne ? 1 : 0, ease(c.showRate));
    const show = this.show * (1 - tube);
    this.glance = lerp(this.glance, glance && !p.tubing ? 1 : 0, ease(c.glanceRate));
    const close = Math.max(tube, free); // follow the surfer exactly
    this.focusU = lerp(this.focusU, lerp(this.wave.faceWidth * 0.5, p.u, lerp(c.crossFollow, 1, close)), lerp(ease(c.followRate), 1, free * free));
    this.focusY = lerp(this.focusY, surferY * lerp(c.heightFollow, 1, Math.max(tube, free)), ease(c.followRate));
    const bias = (c.faceBiasDeg * (1 - tube) + c.showBiasDeg * show + c.glanceDeg * this.glance) * DEG;
    const wantYaw = shot === 'free' ? (p.drinking > 0 ? c.drinkDeg * DEG : p.heading + (tuning.ball.viewDeg * p.volley.free + tuning.yoga.viewDeg * p.yoga.on) * DEG) : p.heading * c.yawFollow + bias;
    // Turn the short way round.
    const turn = Math.atan2(Math.sin(wantYaw - this.yaw), Math.cos(wantYaw - this.yaw));
    this.yaw += turn * ease(shot === 'free' ? c.swimYawRate : c.yawRate);
    this.roll = lerp(this.roll, -p.steer * p.carve * c.rollDeg * DEG, ease(c.rollRate));
    const speed01 = clamp((p.speed - tuning.steering.fullTurnSpeed) / (tuning.speed.max - tuning.steering.fullTurnSpeed), 0, 1);
    this.kick = lerp(this.kick, speed01, ease(c.fovRate));

    // 2. Ideal spot: behind, above, and a little to the beach side.
    const dirX = -Math.sin(this.yaw); // the way the camera faces, flattened
    const dirZ = Math.cos(this.yaw);
    const openBack = c.distance + this.kick * c.speedPullback + this.air * c.airDistance + show * c.showBack;
    const swimBack = c.swimDistance - p.under * c.diveCloser - tuning.yoga.viewCloser * p.yoga.on;
    const back = lerp(lerp(openBack, c.barrelDistance, tube), swimBack, free);
    let x = this.focusU - dirX * back + lerp(c.side + show * c.showSide, c.barrelSide, tube) * (1 - free);
    let z = p.z - dirZ * back + show * c.showAhead;
    const above = lerp(c.height, c.barrelHeight, tube);
    let y = this.focusY + lerp(above, c.swimHeight + tuning.ball.viewUp * p.volley.free + tuning.yoga.viewUp * p.yoga.on, free);

    // 3. Stay in front of the falling lip, never behind that curtain of water...
    // unless we are in the barrel, where behind the curtain is the whole point.
    const lipReach = this.wave.lipThrow * Math.min(1, this.wave.lipProgress(z - this.wave.pocketZ) * 2);
    if (lipReach > 0 && p.u > 0) x = lerp(Math.max(x, lipReach + c.lipClearance), x, Math.max(tube, free));

    // Where we look: past the surfer, the way we face.
    const ahead = lerp(lerp(c.lookAhead, c.barrelLook, tube), c.swimLook, free);
    this.target.set(
      lerp(this.focusU, p.u, 0.5) + dirX * ahead,
      lerp(lerp(this.focusY, surferY, 0.5), p.y + c.diveLookUp, p.under) + c.lookHeight,
      p.z + dirZ * ahead,
    );
    let level = p.y + c.diveHeight; // camera height during a dive

    // Dragged with the mouse: go round the surfer, and look at them rather than past them.
    if (Math.abs(this.lookYaw) + Math.abs(this.lookPitch) > 0.001) {
      const pivotY = lerp(surferY, p.y, p.under) + c.lookHeight;
      const { target } = this;
      const turned = Math.min(1, (Math.abs(this.lookYaw) + Math.abs(this.lookPitch)) * 1.5);
      const sin = Math.sin(this.lookYaw);
      const cos = Math.cos(this.lookYaw);
      const dx = x - p.u;
      const dz = z - p.z;
      const flat = Math.hypot(dx, dz);
      const dy = lerp(y, level, p.under) - pivotY;
      const reach = Math.hypot(flat, dy);
      const tilt = clamp(Math.atan2(dy, flat) + this.lookPitch, -1.2, 1.4);
      const out = (Math.cos(tilt) * reach) / Math.max(0.01, flat);
      x = p.u + (dx * cos - dz * sin) * out;
      z = p.z + (dx * sin + dz * cos) * out;
      y = level = pivotY + Math.sin(tilt) * reach;
      const tx = (target.x - p.u) * (1 - turned);
      const tz = (target.z - p.z) * (1 - turned);
      target.set(p.u + tx * cos - tz * sin, lerp(target.y, pivotY, turned), p.z + tx * sin + tz * cos);
    }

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
      need = Math.max(need, (this.top(px, pz) + margin - lineY) / (1 - t));
    }
    this.lift = lerp(this.lift, need, ease(c.followRate * 2));
    y += this.lift;
    // Smoothing could lag behind a rising wave, so this last rule is absolute.
    const floor = this.top(x, z) + clearance * 0.6;
    y = Math.max(y, floor);
    // Diving is the one time we go under on purpose.
    if (p.under > 0) y = lerp(y, level, p.under);
    y = Math.max(y, 0.5 + groundAt(x + this.wave.x, z)); // and never through the sand
    this.submerged = y < this.sea.surface(x, z);
    // Under the lip there is a ceiling too. In a tight squeeze, stay above water.
    if (tube > 0.5) y = Math.max(floor, Math.min(y, this.wave.roof(x, z) - clearance));
    this.camera.position.set(x, y, z);
    this.watch(dt, look);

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
    let fov = Math.min(c.maxFov, Math.max(c.fov, tall) + this.kick * c.fovSpeedKick);
    if (this.stageFov) fov = lerp(fov, this.stageFov / DEG, this.stage);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.snap = false;
  }

  /** Games on the beach: first behind you, then along to where something lands. Or over your shoulder at the chess board. */
  private watch(dt: number, look: Look | null) {
    const rate = tuning.throwing.viewRate;
    const starts = this.snap || this.stage === 0;
    this.stage = this.snap ? (look ? 1 : 0) : lerp(this.stage, look ? 1 : 0, damp(rate, dt));
    if (this.stage < 0.002) this.stage = 0;
    if (look) {
      const at = this.lookAt.set(...look.at);
      const spot = this.spot.set(...look.eye);
      if (look.frame) this.aimAbove(at, spot, look.frame);
      else this.stageFov = 0;
      const ease = starts ? 1 : damp(rate, dt);
      this.stageEye.lerp(spot, ease);
      this.stageAt.lerp(at, ease);
    }
    if (!this.stage) return;
    this.camera.position.lerp(this.spot.copy(this.stageEye).setX(this.stageEye.x - this.wave.x), this.stage);
    this.target.lerp(this.spot.copy(this.stageAt).setX(this.stageAt.x - this.wave.x), this.stage);
  }

  /** From looking at the bottom edge of the picture to looking at its middle, which is half a picture further up. */
  private aimAbove(at: THREE.Vector3, eye: THREE.Vector3, { fov, wide }: NonNullable<Look['frame']>) {
    const away = at.sub(eye);
    const flat = Math.hypot(away.x, away.z);
    this.stageFov = Math.max(fov * DEG, 2 * Math.atan(wide / 2 / this.camera.aspect / away.length()));
    const down = Math.atan2(-away.y, flat) - this.stageFov / 2;
    at.set(away.x / flat, -Math.tan(down), away.z / flat).add(eye);
  }
  private stageFov = 0; // radians, 0 = the usual
  private spot = new THREE.Vector3();
  private lookAt = new THREE.Vector3();
}
