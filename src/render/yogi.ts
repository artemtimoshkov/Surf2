import * as THREE from 'three';
import type { YogaPose } from '../game/yoga';
import { tuning } from '../tuning';
import { clamp, damp, lerp, smoothstep } from '../utils/math';
import { strikePose } from './poses';
import { Pose, type PoseName } from './skeleton';
import { backTurn, LIMBS, Pole, rootOf, TIPS, tipTurn, Turning } from './turning';
import { between, YOGA } from './yogaPoses';

const PLACES: PoseName[] = ['hip', 'chest', 'belly', 'breast', 'handL', 'handR', 'footL', 'footR', 'loose'];
const VIA_TIME = 0.75; // seconds a pose in between is what we aim for
const HANDS: ['handL', 'handR'] = ['handL', 'handR'];
const FEET: ['footL', 'footR'] = ['footL', 'footR'];
const BODY = 0.16; // how thick somebody is round the spine: no hand goes in there
const HEAD = 0.25; // from the shoulders to the middle of the head
const SWING = 0.4; // how far an arm swings out at most. All in metres

/** Everything about a pose that is a turn: of the back, of arms and legs, of head, hands and feet. */
class Turns {
  readonly back = new THREE.Quaternion();
  readonly limbs = LIMBS.map(() => new Pole());
  readonly tips = TIPS.map(() => new THREE.Quaternion());

  /** What the head, a hand or a foot is fixed to. */
  base(tip: number) {
    const { on } = TIPS[tip];
    return on === 'back' ? this.back : this.limbs[LIMBS.findIndex((l) => l.end === on)].turn;
  }
}

/**
 * A body that does yoga: you, the teacher or one of the students. Say which pose to be in, and it gets there without
 * a jerk, wherever it was before. Every part of a pose hangs on a spring that pulls it to where it should be, just
 * strong enough not to swing past it ("critically damped"):
 *
 *   pull = follow^2 * (goal - now) - 2 * follow * speed
 *
 * Places are simple. For everything that turns see turning.ts.
 */
export class Yogi {
  /** In body metres, facing +Z, like everything in poses.ts. The mat is y = 0, and nothing goes below it. */
  readonly pose = new Pose();
  private now = strikePose(new Pose(), YOGA.mountain);
  private speed = new Pose();
  private goal = new Pose();
  private turns = new Turns();
  private wanted = new Turns();
  private springs = TIPS.map(() => new Turning());
  private to: YogaPose = 'mountain';
  private via: ReturnType<typeof between> = null;
  private since = 0; // seconds since we were told to change
  private time: number;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private root = new THREE.Vector3();
  private swing = [0, 0]; // metres each hand is in front of its straight way
  private spine = new THREE.Vector3();
  private front = new THREE.Vector3();
  private hips = new THREE.Quaternion();

  constructor(private seed = 0) {
    this.time = seed * 3.7;
    this.pose.blend(this.now, this.now, 0);
    this.measure(this.turns, this.now.at);
    this.springs.forEach((s, i) => s.now.copy(this.turns.tips[i]));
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
    this.measure(this.wanted, this.goal.at);
    const follow = tuning.yoga.follow * (to === 'fallen' ? 1.8 : 1) * (this.via ? 1.25 : 1);
    // Small steps, or a slow computer would make the springs explode.
    for (let left = Math.min(dt, 0.2); left > 0; left -= 1 / 60) {
      const step = Math.min(left, 1 / 60);
      this.pull(step, follow);
      this.travel(step);
      this.turn(step, follow);
    }
    const j = this.pose.at;
    // Breathing in lifts the chest and everything that hangs on it.
    const breath = 0.007 * Math.sin(this.time * 1.5 + this.seed);
    if (to !== 'cobra' && to !== 'dog') for (const part of ['chest', ...HANDS] as const) j[part].y += breath;
    this.stayUp(j);
    this.tip(j, lean);
  }

  /** The turns of a pose that is written down. */
  private measure(out: Turns, at: Pose['at']) {
    backTurn(out.back, at, 'breast');
    backTurn(this.hips, at, 'belly');
    LIMBS.forEach((limb, i) => out.limbs[i].set(rootOf(this.root, at, limb, i < 2 ? this.hips : out.back), at[limb.end], at[limb.joint]));
    TIPS.forEach((tip, i) => tipTurn(out.tips[i], at[tip.up], at[tip.ahead]));
  }

  /** All places, one step closer. */
  private pull(dt: number, follow: number) {
    const { now, speed, goal, tmp } = this;
    for (const part of PLACES) {
      const v = speed.at[part];
      tmp.subVectors(goal.at[part], now.at[part]).multiplyScalar(follow * follow).addScaledVector(v, -2 * follow);
      v.addScaledVector(tmp, dt);
      now.at[part].addScaledVector(v, dt);
    }
  }

  /** On their way hands and feet do not go straight: through the air, and round the body. */
  private travel(dt: number) {
    const { now, speed, tmp, tmp2 } = this;
    const j = this.pose.at;
    for (const part of PLACES) j[part].copy(now.at[part]);
    for (const part of [...FEET, ...HANDS]) {
      const v = speed.at[part];
      if (now.at[part].y < 0.25) j[part].y += Math.min(0.09, Math.hypot(v.x, v.z) * 0.07);
    }
    const spine = this.spine.subVectors(j.chest, j.hip);
    const tall = spine.length();
    spine.divideScalar(tall);
    const front = this.front.copy(j.breast).addScaledVector(spine, -j.breast.dot(spine)).normalize();
    for (const hand of HANDS) {
      // An arm that goes up or down swings out in front of you, the faster the wider.
      const rise = tmp.subVectors(speed.at[hand], speed.at.chest).dot(spine);
      const i = hand === 'handL' ? 0 : 1;
      this.swing[i] = lerp(this.swing[i], Math.min(SWING, Math.abs(rise) * 0.24), damp(12, dt));
      j[hand].addScaledVector(front, this.swing[i]);
      // The body is a thick line from the hips to the top of the head.
      const off = tmp2.subVectors(j[hand], j.hip);
      off.addScaledVector(spine, -clamp(off.dot(spine), 0, tall + HEAD));
      const far = off.length();
      if (far < BODY) j[hand].addScaledVector(off.addScaledVector(front, 0.1).normalize(), BODY - far);
    }
  }

  /** Knees, elbows, head, hands and feet, one step closer. */
  private turn(dt: number, follow: number) {
    const { turns, wanted, springs, root } = this;
    const j = this.pose.at;
    backTurn(turns.back, j, 'breast');
    backTurn(this.hips, j, 'belly');
    LIMBS.forEach((limb, i) => {
      const pole = turns.limbs[i];
      pole.move(rootOf(root, j, limb, i < 2 ? this.hips : turns.back), j[limb.end], wanted.limbs[i], dt, follow);
      j[limb.joint].copy(pole.out);
    });
    TIPS.forEach((tip, i) => {
      springs[i].pull(wanted.tips[i], turns.base(i), wanted.base(i), dt, follow);
      j[tip.up].set(0, 1, 0).applyQuaternion(springs[i].now);
      j[tip.ahead].set(0, 0, 1).applyQuaternion(springs[i].now);
    });
  }

  /** Nothing goes into the mat: lift a hand or a foot until its lowest corner is on top of it. */
  private stayUp(j: Pose['at']) {
    // Wrist and fingertips.
    j.handL.y += Math.max(0, 0.055 - j.handL.y - Math.min(0, 0.21 * j.pointL.y + 0.035));
    j.handR.y += Math.max(0, 0.055 - j.handR.y - Math.min(0, 0.21 * j.pointR.y + 0.035));
    // The ankle is 7 cm over the sole. From there: the toes, the heel, and the ankle itself.
    const lowest = (sole: THREE.Vector3, toe: THREE.Vector3) => 0.074 * sole.y + Math.min(0.2 * toe.y - 0.06 * sole.y, -0.06 * toe.y - 0.074 * sole.y, -0.045);
    j.footL.y += Math.max(0, -j.footL.y - lowest(j.soleL, j.toeL));
    j.footR.y += Math.max(0, -j.footR.y - lowest(j.soleR, j.toeR));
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
