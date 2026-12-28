import * as THREE from 'three';
import { face, type Pose } from './skeleton';

/**
 * TURNING LIKE A BODY
 * ===================
 * Going from one pose to another, hands and feet can travel in a straight line. Directions cannot. Half way between
 * "toes forward" and "toes backward" there is no direction at all, and that is where a foot suddenly flips over.
 *
 * So whatever has a direction is turned step by step, and two things decide which way round:
 *
 *   Pole     which side a knee or an elbow sticks out to. It goes along when the leg moves, and besides that turns
 *            about the line from hip to foot until it is where it should be.
 *   Turning  a head, a hand or a foot. There are always two ways to turn something: 100 degrees one way is 260 the
 *            other. We take the one that fits what the leg, the arm or the back is doing, because that is the one
 *            an ankle, a wrist or a neck can do.
 *
 * Both hang on a spring, see yogi.ts.
 */
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();

/** A turn as one arrow: its direction is the axis, its length the angle. */
function arrow(out: THREE.Vector3, { x, y, z, w }: THREE.Quaternion) {
  const sign = w < 0 ? -1 : 1;
  const sin = Math.hypot(x, y, z);
  if (sin < 1e-6) return out.set(0, 0, 0);
  return out.set(x, y, z).multiplyScalar((sign * 2 * Math.atan2(sin, Math.abs(w))) / sin);
}

function turnBy(q: THREE.Quaternion, by: THREE.Vector3) {
  const angle = by.length();
  if (angle > 1e-7) q.premultiply(q1.setFromAxisAngle(v3.copy(by).divideScalar(angle), angle)).normalize();
}

/** Where an arm or a leg goes, and which side its joint sticks out to. */
export class Pole {
  readonly along = new THREE.Vector3(0, -1, 0);
  readonly out = new THREE.Vector3(0, 0, 1);
  /** Both as a turn. */
  readonly turn = new THREE.Quaternion();
  private speed = 0;

  /** Exactly like this. */
  set(from: THREE.Vector3, to: THREE.Vector3, out: THREE.Vector3) {
    this.along.subVectors(to, from).normalize();
    this.out.copy(out).addScaledVector(this.along, -out.dot(this.along)).normalize();
    face(this.turn, this.along, this.out);
  }

  /** The limb goes from `from` to `to` now. Bring its joint closer to how it is in `goal`. */
  move(from: THREE.Vector3, to: THREE.Vector3, goal: Pole, dt: number, follow: number) {
    const before = v1.copy(this.along);
    this.along.subVectors(to, from).normalize();
    this.out.applyQuaternion(q1.setFromUnitVectors(before, this.along));
    const wanted = v2.copy(goal.out).applyQuaternion(q1.setFromUnitVectors(goal.along, this.along));
    const angle = Math.atan2(v3.crossVectors(this.out, wanted).dot(this.along), this.out.dot(wanted));
    this.speed += (follow * follow * angle - 2 * follow * this.speed) * dt;
    this.out.applyQuaternion(q1.setFromAxisAngle(this.along, this.speed * dt));
    this.out.addScaledVector(this.along, -this.out.dot(this.along)).normalize();
    face(this.turn, this.along, this.out);
  }
}

/** A head, a hand or a foot on a spring. */
export class Turning {
  readonly now = new THREE.Quaternion();
  private speed = new THREE.Vector3();
  private way = new THREE.Vector3();
  private hint = new THREE.Vector3();
  private local = new THREE.Quaternion();

  /** `on` is what it is fixed to: a leg, an arm or the back, now and in the end. */
  pull(goal: THREE.Quaternion, on: THREE.Quaternion, onGoal: THREE.Quaternion, dt: number, follow: number) {
    const { now, speed, way, hint, local } = this;
    arrow(way, q1.copy(now).invert().premultiply(goal));
    const angle = way.length();
    if (angle > 0.5) {
      // What the limb does, plus what the joint at its end does.
      arrow(hint, q1.copy(on).invert().premultiply(onGoal));
      local.copy(onGoal).invert().multiply(goal); // the joint in the end...
      q2.copy(on).invert().multiply(now).invert(); // ...and now, undone
      hint.add(arrow(v1, local.multiply(q2)).applyQuaternion(on));
      const other = v1.copy(way).multiplyScalar(1 - (2 * Math.PI) / angle); // the long way round
      if (other.distanceToSquared(hint) < way.distanceToSquared(hint)) way.copy(other);
    }
    speed.addScaledVector(way, follow * follow * dt).multiplyScalar(1 / (1 + 2 * follow * dt));
    turnBy(now, v2.copy(speed).multiplyScalar(dt));
  }
}

/** Everything in a pose that has a direction: which bone it hangs on, and the names of its two arrows (up, ahead). */
export const TIPS = [
  { up: 'crown', ahead: 'gaze', on: 'back' },
  { up: 'soleL', ahead: 'toeL', on: 'footL' },
  { up: 'soleR', ahead: 'toeR', on: 'footR' },
  { up: 'palmL', ahead: 'pointL', on: 'handL' },
  { up: 'palmR', ahead: 'pointR', on: 'handR' },
] as const;
export const LIMBS = [
  { end: 'footL', joint: 'kneeL', side: 1 },
  { end: 'footR', joint: 'kneeR', side: -1 },
  { end: 'handL', joint: 'elbowL', side: 1 },
  { end: 'handR', joint: 'elbowR', side: -1 },
] as const;

/** The turn of the chest, or of the hips. */
export function backTurn(out: THREE.Quaternion, at: Pose['at'], part: 'breast' | 'belly') {
  return face(out, v1.subVectors(at.chest, at.hip).normalize(), at[part]);
}

/** Where a limb starts: a hip or a shoulder. Near enough for our purpose. */
export function rootOf(out: THREE.Vector3, at: Pose['at'], { end, side }: (typeof LIMBS)[number], back: THREE.Quaternion) {
  const isLeg = end === 'footL' || end === 'footR';
  return out.set(side * (isLeg ? 0.1 : 0.19), 0, 0).applyQuaternion(back).add(isLeg ? at.hip : at.chest);
}

/** A turn from its two arrows. */
export function tipTurn(out: THREE.Quaternion, up: THREE.Vector3, ahead: THREE.Vector3) {
  // `ahead` has to be exact for a hand, so it is the one that keeps its direction.
  v2.copy(ahead).normalize();
  v3.copy(up).addScaledVector(v2, -up.dot(v2)).normalize();
  return face(out, v3.clone(), v2);
}
