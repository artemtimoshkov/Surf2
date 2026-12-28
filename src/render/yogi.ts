import * as THREE from 'three';
import type { YogaPose } from '../game/yoga';
import { tuning } from '../tuning';
import { clamp, smoothstep } from '../utils/math';
import { AT_EASE, strikePose } from './poses';
import { Pose, type PoseName } from './skeleton';
import { between, YOGA } from './yogaPoses';

const PARTS = Object.keys(AT_EASE) as PoseName[];
const VIA_TIME = 0.75; // seconds a pose in between is what we aim for
const HANDS: ['handL', 'handR'] = ['handL', 'handR'];
const FEET: ['footL', 'footR'] = ['footL', 'footR'];

/**
 * A body that does yoga: you, the teacher or one of the students. Say which pose to be in, and it gets there without
 * a jerk, wherever it was before. Every part of a pose hangs on a spring that pulls it to where it should be, just
 * strong enough not to swing past it ("critically damped"):
 *
 *   pull = follow^2 * (goal - now) - 2 * follow * speed
 */
export class Yogi {
  /** In body metres, facing +Z, like everything in poses.ts. */
  readonly pose = new Pose();
  private now = strikePose(new Pose(), YOGA.mountain);
  private speed = new Pose();
  private goal = new Pose();
  private to: YogaPose = 'mountain';
  private via: ReturnType<typeof between> = null;
  private since = 0; // seconds since we were told to change
  private time: number;
  private tmp = new THREE.Vector3();

  constructor(private seed = 0) {
    this.time = seed * 3.7;
    this.pose.blend(this.now, this.now, 0);
  }

  /** 0..1: eyes shut. */
  get dreaming() {
    return this.to === 'lotus' ? smoothstep(1.5, 2.5, this.since) : 0;
  }

  /** `lean`: -1..1, out of balance to the left or right as seen from behind. */
  update(dt: number, to: YogaPose, lean = 0) {
    if (to !== this.to) {
      this.via = between(this.to, to);
      this.to = to;
      this.since = 0;
    }
    this.since += dt;
    this.time += dt;
    strikePose(this.goal, this.via && this.since < VIA_TIME ? this.via : YOGA[to]);
    const follow = tuning.yoga.follow * (to === 'fallen' ? 1.8 : 1) * (this.via ? 1.25 : 1);
    // Small steps, or a slow computer would make the springs explode.
    for (let left = Math.min(dt, 0.2); left > 0; left -= 1 / 60) this.pull(Math.min(left, 1 / 60), follow);

    const { pose, now, speed, time } = this;
    pose.blend(now, now, 0);
    const j = pose.at;
    // A foot or hand on its way to another place on the mat goes through the air.
    for (const part of [...FEET, ...HANDS]) {
      const v = speed.at[part];
      if (now.at[part].y < 0.25) j[part].y += Math.min(0.09, Math.hypot(v.x, v.z) * 0.07);
    }
    // Breathing in lifts the chest and everything that hangs on it.
    const breath = 0.007 * Math.sin(time * 1.5 + this.seed);
    if (to !== 'cobra' && to !== 'dog') for (const part of ['chest', ...HANDS] as const) j[part].y += breath;
    this.tip(j, lean);
  }

  private pull(dt: number, follow: number) {
    const { now, speed, goal, tmp } = this;
    for (const part of PARTS) {
      const v = speed.at[part];
      tmp.subVectors(goal.at[part], now.at[part]).multiplyScalar(follow * follow).addScaledVector(v, -2 * follow);
      v.addScaledVector(tmp, dt);
      now.at[part].addScaledVector(v, dt);
    }
  }

  /** Out of balance: whatever is off the ground goes over to that side, and the arms try to save you. */
  private tip(j: Pose['at'], lean: number) {
    const side = -clamp(lean, -1.2, 1.2) * tuning.yoga.lean; // left is +X
    if (Math.abs(side) < 0.002) return;
    const fright = smoothstep(0.35, 1, Math.abs(lean));
    for (const part of ['hip', 'chest', ...HANDS, ...FEET] as const) {
      const { y } = j[part];
      j[part].x += side * y * smoothstep(0.08, 0.5, y) * (part === 'hip' ? 0.55 : 0.8);
    }
    j.crown.x -= side * 0.5; // the head stays upright
    HANDS.forEach((hand, i) => {
      if (j[hand].y < 0.3) return; // that one stands on the mat
      const swing = this.time * 13 + i * Math.PI;
      j[hand].x += (i ? -0.1 : 0.1) * fright + 0.07 * fright * Math.cos(swing);
      j[hand].y += 0.12 * fright * Math.sin(swing);
    });
  }
}
