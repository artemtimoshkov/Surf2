import * as THREE from 'three';

/**
 * The bones of a person. A pose says where a few things should be (hips, hands, feet...) and which way they face;
 * this works out all 25 bones from that, with arms and legs of the right length.
 *
 * People are measured standing up, facing +Z, feet on y = 0, left side at +X. `joints` holds where every bone starts then.
 */
export const BONES = [
  'pelvis', 'spine', 'chest', 'neck', 'head', 'lids', 'hair',
  'clavicleL', 'armL', 'foreL', 'handL', 'fingersL', 'thighL', 'shinL', 'footL', 'toesL',
  'clavicleR', 'armR', 'foreR', 'handR', 'fingersR', 'thighR', 'shinR', 'footR', 'toesR',
] as const;
type JointName = (typeof BONES)[number] | 'fingertipL' | 'fingertipR' | 'indexL' | 'indexR' | 'littleL' | 'littleR' | 'top';
export type Joints = Record<JointName, [number, number, number]>;

const bone = (name: (typeof BONES)[number]) => BONES.indexOf(name);
const PELVIS = bone('pelvis'), SPINE = bone('spine'), CHEST = bone('chest'), NECK = bone('neck'), HEAD = bone('head'), LIDS = bone('lids'), HAIR = bone('hair');
// From a clavicle or thigh on, the bones of a side follow each other in the list.
const SHOULDER = [bone('clavicleL'), bone('clavicleR')];
const LEG = [bone('thighL'), bone('thighR')];

const POSE = [
  'hip', 'chest', // places: between the hip joints, between the shoulders (only its direction counts)
  'belly', 'breast', 'gaze', 'crown', // directions: where hips and chest face, where the eyes look, the top of the head
  'handL', 'handR', 'footL', 'footR', // places: wrists, and the ground under the ankles
  'elbowL', 'elbowR', 'kneeL', 'kneeR', // directions: which way they point
  'toeL', 'toeR', 'soleL', 'soleR', // directions: along the foot, and from the sole up to the ankle
  'pointL', 'pointR', // directions: where the fingers go. Zero = just hang on the arm
  'palmL', 'palmR', // directions: where the palms face, like the mat they lean on. Zero = whichever way they turn
  'loose', // numbers: grip of the left hand, of the right hand (0 loose, 1 fist), and how far the back is curled (radians, + forward)
] as const;
export type PoseName = (typeof POSE)[number];

/** Everything a pose has to say. Two poses blend by blending all of it. */
export class Pose {
  readonly at = Object.fromEntries(POSE.map((name) => [name, new THREE.Vector3()])) as Record<PoseName, THREE.Vector3>;

  blend(from: Pose, to: Pose, t: number) {
    for (const name of POSE) this.at[name].lerpVectors(from.at[name], to.at[name], t);
    return this;
  }
}

const X = new THREE.Vector3(1, 0, 0);
const HEAD_LIMIT = 1.15; // radians: no owls
const EYES_SHUT = 0.62; // radians the lids turn
const FOREARM = 0.85; // radians, at most, that the forearm turns to help the hand
const KNEE = 0.09; // metres, from the middle of a knee to the outside
const STRAIGHT = 0.995; // an arm or leg is never quite straight

// Reused, so that a frame makes no garbage.
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const side = new THREE.Vector3(), front = new THREE.Vector3();
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
const m1 = new THREE.Matrix4();

/** A turn that brings +Y to `up` and +Z as close to `ahead` as it can. */
export function face(out: THREE.Quaternion, up: THREE.Vector3, ahead: THREE.Vector3) {
  side.crossVectors(up, ahead).normalize();
  front.crossVectors(side, up);
  return out.setFromRotationMatrix(m1.makeBasis(side, up, front));
}

/** A turn that brings +Y to `along` and +X to `hinge`. */
function swing(out: THREE.Quaternion, along: THREE.Vector3, hinge: THREE.Vector3) {
  front.crossVectors(hinge, along).normalize();
  side.crossVectors(along, front);
  return out.setFromRotationMatrix(m1.makeBasis(side, along, front));
}

/** An arm or a leg at rest: two lengths and how its bones are turned. */
interface Limb { upper: number; lower: number; upperTurn: THREE.Quaternion; lowerTurn: THREE.Quaternion }

export class Skeleton {
  /** Where every bone is now, and how it is turned from standing up straight. */
  readonly place = BONES.map(() => new THREE.Vector3());
  readonly turn = BONES.map(() => new THREE.Quaternion());
  /** 0 open .. 1 shut. */
  blink = 0;
  /** How the loose hair hangs, as a turn on top of the head's. */
  readonly hairTurn = new THREE.Quaternion();

  private rest: THREE.Vector3[];
  private hipMiddle: THREE.Vector3; // from the pelvis bone
  private arms: Limb[];
  private legs: Limb[];
  private footTurn: THREE.Quaternion[]; // undo how the foot stands at rest
  private ankle: number;
  private fist: THREE.Quaternion[]; // fingers fully curled
  private fingerWay: THREE.Vector3[]; // where the fingers point at rest
  private palmWay: THREE.Vector3[]; // and where the palms face
  private armWay: THREE.Vector3[];
  private hinge = new THREE.Vector3();
  private middle = new THREE.Vector3();

  constructor(joints: Joints) {
    const at = (name: JointName) => new THREE.Vector3(...joints[name]);
    this.rest = BONES.map(at);
    this.hipMiddle = at('thighL').add(at('thighR')).multiplyScalar(0.5).sub(at('pelvis'));
    const limb = (first: number, pole: THREE.Vector3): Limb => {
      const [a, b, c] = [this.rest[first], this.rest[first + 1], this.rest[first + 2]];
      const one = b.clone().sub(a);
      const two = c.clone().sub(b);
      const hinge = c.clone().sub(a).cross(pole).normalize();
      const undo = (along: THREE.Vector3) => swing(new THREE.Quaternion(), along.clone().normalize(), hinge).invert();
      return { upper: one.length(), lower: two.length(), upperTurn: undo(one), lowerTurn: undo(two) };
    };
    // Relaxed arms are a little bent already: the elbow points to where it sticks out from the straight line.
    this.arms = SHOULDER.map((first) => {
      const [a, b, c] = [this.rest[first + 1], this.rest[first + 2], this.rest[first + 3]];
      return limb(first + 1, b.clone().sub(a.clone().lerp(c, 0.5)));
    });
    this.legs = LEG.map((first) => limb(first, new THREE.Vector3(0, 0, 1)));
    this.footTurn = LEG.map((first) => {
      const along = this.rest[first + 3].clone().sub(this.rest[first + 2]).setY(0).normalize();
      return face(new THREE.Quaternion(), new THREE.Vector3(0, 1, 0), along).invert();
    });
    this.ankle = this.rest[LEG[0] + 2].y;
    this.armWay = SHOULDER.map((first) => this.rest[first + 3].clone().sub(this.rest[first + 1]).normalize());
    const s = ['L', 'R'] as const;
    this.fingerWay = s.map((s) => at(`fingertip${s}`).sub(at(`hand${s}`)).normalize());
    this.palmWay = s.map((s, i) => at(`little${s}`).sub(at(`index${s}`)).cross(this.fingerWay[i]).normalize().multiplyScalar(i === 0 ? 1 : -1));
    this.fist = s.map((s, i) => {
      const knuckles = at(`little${s}`).sub(at(`index${s}`)).normalize();
      return new THREE.Quaternion().setFromAxisAngle(knuckles, i === 0 ? 1.5 : -1.5);
    });
  }

  /** Work out every bone. Knees stay above `floor`, for those who go down on it. */
  solve({ at }: Pose, floor = -Infinity) {
    const { place, turn } = this;
    // The back: hips one way, chest the other, the middle in between.
    const spine = v1.copy(at.chest).sub(at.hip).normalize();
    this.lean(turn[PELVIS], spine, at.belly, -at.loose.z);
    this.lean(turn[CHEST], spine, at.breast, at.loose.z);
    turn[SPINE].slerpQuaternions(turn[PELVIS], turn[CHEST], 0.5);
    this.keepHeadOn(face(turn[HEAD], v2.copy(at.crown).normalize(), v3.copy(at.gaze).normalize()));
    turn[NECK].slerpQuaternions(turn[CHEST], turn[HEAD], 0.45);

    place[PELVIS].copy(this.hipMiddle).applyQuaternion(turn[PELVIS]).negate().add(at.hip);
    this.reachDown(at);
    if (floor > -Infinity) this.kneel(at, floor);
    this.follow(SPINE, PELVIS);
    this.follow(CHEST, SPINE);
    this.follow(NECK, CHEST);
    this.follow(HEAD, NECK);
    this.follow(LIDS, HEAD);
    this.follow(HAIR, HEAD);
    turn[LIDS].copy(turn[HEAD]).multiply(q1.setFromAxisAngle(X, this.blink * EYES_SHUT));
    turn[HAIR].copy(turn[HEAD]).multiply(this.hairTurn);

    this.arm(0, at.handL, at.elbowL, at.pointL, at.palmL, at.loose.x);
    this.arm(1, at.handR, at.elbowR, at.pointR, at.palmR, at.loose.y);
    this.leg(0, at.footL, at.kneeL, at.toeL, at.soleL);
    this.leg(1, at.footR, at.kneeR, at.toeR, at.soleR);
  }

  /** Write the bones as 3 rows of 4 numbers each, for the shader: standing up straight -> now -> `world`. */
  write(out: Float32Array, offset: number, world: THREE.Matrix4) {
    const w = world.elements;
    for (let b = 0; b < BONES.length; b++) {
      const { x, y, z } = this.rest[b];
      const p = this.place[b];
      const e = m1.makeRotationFromQuaternion(this.turn[b]).elements;
      const tx = p.x - (e[0] * x + e[4] * y + e[8] * z);
      const ty = p.y - (e[1] * x + e[5] * y + e[9] * z);
      const tz = p.z - (e[2] * x + e[6] * y + e[10] * z);
      for (let row = 0; row < 3; row++) {
        const [a, b2, c, d] = [w[row], w[row + 4], w[row + 8], w[row + 12]];
        const i = offset + b * 12 + row * 4;
        out[i] = a * e[0] + b2 * e[1] + c * e[2];
        out[i + 1] = a * e[4] + b2 * e[5] + c * e[6];
        out[i + 2] = a * e[8] + b2 * e[9] + c * e[10];
        out[i + 3] = a * tx + b2 * ty + c * tz + d;
      }
    }
  }

  /** The middle of a palm: 0 left, 1 right. */
  palm(out: THREE.Vector3, which: number) {
    return out.lerpVectors(this.place[SHOULDER[which] + 3], this.place[SHOULDER[which] + 4], 0.8);
  }

  /** Where the mouth is. */
  mouth(out: THREE.Vector3) {
    const eyes = this.rest[LIDS];
    out.set(0, eyes.y - 0.075, eyes.z + 0.005).sub(this.rest[HEAD]);
    return out.applyQuaternion(this.turn[HEAD]).add(this.place[HEAD]);
  }

  get headTurn() {
    return this.turn[HEAD];
  }

  get headPlace() {
    return this.place[HEAD];
  }

  /** A part of the back: along the spine, bent by `curl` towards where it faces. */
  private lean(out: THREE.Quaternion, spine: THREE.Vector3, facing: THREE.Vector3, curl: number) {
    face(out, spine, facing);
    out.multiply(q1.setFromAxisAngle(X, curl));
  }

  /** Heads turn only so far. */
  private keepHeadOn(head: THREE.Quaternion) {
    const angle = this.turn[CHEST].angleTo(head);
    if (angle > HEAD_LIMIT) head.slerp(this.turn[CHEST], 1 - HEAD_LIMIT / angle);
  }

  /** Put a bone where its parent takes it. */
  private follow(child: number, parent: number) {
    this.place[child].copy(this.rest[child]).sub(this.rest[parent]).applyQuaternion(this.turn[parent]).add(this.place[parent]);
  }

  /** Feet stay where they are: if a leg is too short, the hips come down. */
  private reachDown(at: Pose['at']) {
    for (let again = 0; again < 2; again++) {
      for (let i = 0; i < 2; i++) {
        const { upper, lower } = this.legs[i];
        this.follow(LEG[i], PELVIS);
        const foot = i === 0 ? at.footL : at.footR;
        const sole = i === 0 ? at.soleL : at.soleR;
        v1.copy(foot).addScaledVector(v2.copy(sole).normalize(), this.ankle).sub(this.place[LEG[i]]);
        const tooFar = v1.length() - (upper + lower) * STRAIGHT;
        if (tooFar > 0) this.place[PELVIS].addScaledVector(v1.normalize(), tooFar);
      }
    }
  }

  /** A knee on the floor carries you: if it would go through, the hips stay up. */
  private kneel(at: Pose['at'], floor: number) {
    const { place } = this;
    for (let again = 0; again < 4; again++) {
      this.leg(0, at.footL, at.kneeL, at.toeL, at.soleL);
      this.leg(1, at.footR, at.kneeR, at.toeR, at.soleR);
      const deep = floor + KNEE - Math.min(place[LEG[0] + 1].y, place[LEG[1] + 1].y);
      if (deep < 0.002) return;
      place[PELVIS].y += deep * 1.3;
      this.reachDown(at);
    }
  }

  private arm(i: number, hand: THREE.Vector3, elbow: THREE.Vector3, point: THREE.Vector3, palm: THREE.Vector3, grip: number) {
    const { place, turn, rest } = this;
    const clavicle = SHOULDER[i];
    const upper = clavicle + 1, fore = clavicle + 2, wrist = clavicle + 3, fingers = clavicle + 4;
    this.follow(clavicle, CHEST);
    // Reach up or forward and the shoulder comes along a bit.
    turn[clavicle].copy(turn[CHEST]);
    this.follow(upper, clavicle);
    const natural = v1.copy(this.armWay[i]).applyQuaternion(turn[CHEST]);
    const reach = v2.copy(hand).sub(place[upper]).normalize();
    const bone = v3.copy(rest[upper]).sub(rest[clavicle]).applyQuaternion(turn[CHEST]).normalize();
    const moved = v4.copy(bone).addScaledVector(reach, 0.22).addScaledVector(natural, -0.22).normalize();
    turn[clavicle].premultiply(q1.setFromUnitVectors(bone, moved));
    this.follow(upper, clavicle);

    this.bend(this.arms[i], upper, fore, wrist, hand, elbow);
    turn[wrist].copy(turn[fore]);
    if (point.lengthSq() > 0.0001) {
      const now = v1.copy(this.fingerWay[i]).applyQuaternion(turn[wrist]);
      const wanted = v2.copy(now).addScaledVector(point, 3).normalize();
      turn[wrist].premultiply(q1.setFromUnitVectors(now, wanted));
      if (palm.lengthSq() > 0.0001) this.rollHand(i, wanted, palm);
    }
    this.follow(fingers, wrist);
    turn[fingers].copy(turn[wrist]).multiply(q1.identity().slerp(this.fist[i], grip));
  }

  /** Turn a hand about its fingers until the palm faces the right way. The forearm does a good part of that, like yours. */
  private rollHand(i: number, fingers: THREE.Vector3, palm: THREE.Vector3) {
    const { turn, place } = this;
    const fore = SHOULDER[i] + 2, wrist = SHOULDER[i] + 3;
    const now = v3.copy(this.palmWay[i]).applyQuaternion(turn[wrist]);
    now.addScaledVector(fingers, -now.dot(fingers));
    const wanted = v4.copy(palm).addScaledVector(fingers, -palm.dot(fingers));
    const angle = Math.atan2(side.crossVectors(now, wanted).dot(fingers), now.dot(wanted));
    const much = Math.min(1, palm.length());
    turn[wrist].premultiply(q1.setFromAxisAngle(fingers, angle * much));
    // How far is the hand turned about the forearm? That is the twist in their difference.
    const along = v3.copy(place[wrist]).sub(place[fore]).normalize();
    const { x, y, z, w } = q1.copy(turn[wrist]).multiply(q2.copy(turn[fore]).invert());
    const sign = w < 0 ? -1 : 1;
    const twist = 2 * Math.atan2(sign * (x * along.x + y * along.y + z * along.z), Math.abs(w));
    // Half a turn could be either way round, so there the forearm does nothing, or it would jump from one to the other.
    turn[fore].premultiply(q1.setFromAxisAngle(along, Math.sin(twist) * FOREARM * much));
  }

  private leg(i: number, ground: THREE.Vector3, knee: THREE.Vector3, toe: THREE.Vector3, sole: THREE.Vector3) {
    const thigh = LEG[i];
    const shin = thigh + 1, foot = thigh + 2, toes = thigh + 3;
    this.follow(thigh, PELVIS);
    const up = v1.copy(sole).normalize();
    face(this.turn[foot], up, v2.copy(toe).normalize()).multiply(this.footTurn[i]);
    this.bend(this.legs[i], thigh, shin, foot, v3.copy(ground).addScaledVector(up, this.ankle), knee);
    this.follow(toes, foot);
    this.turn[toes].copy(this.turn[foot]);
  }

  /** Two bones from where the first one starts to `goal`. The joint between them sticks out towards `pole`. */
  private bend({ upper, lower, upperTurn, lowerTurn }: Limb, first: number, second: number, end: number, goal: THREE.Vector3, pole: THREE.Vector3) {
    const { place, turn, hinge, middle } = this;
    const start = place[first];
    const along = v1.copy(goal).sub(start);
    const far = Math.min(Math.max(along.length(), Math.abs(upper - lower) + 0.02), (upper + lower) * STRAIGHT);
    along.normalize();
    hinge.crossVectors(along, pole).normalize();
    const out = v2.crossVectors(hinge, along);
    const share = (upper * upper + far * far - lower * lower) / (2 * upper * far); // law of cosines
    middle.copy(start).addScaledVector(along, upper * share).addScaledVector(out, upper * Math.sqrt(Math.max(0, 1 - share * share)));
    place[end].copy(start).addScaledVector(along, far);
    place[second].copy(middle);
    swing(turn[first], v3.copy(middle).sub(start).normalize(), hinge).multiply(upperTurn);
    swing(turn[second], v3.copy(place[end]).sub(middle).normalize(), hinge).multiply(lowerTurn);
  }
}
