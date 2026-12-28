import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp, damp, lerp, smoothstep } from '../utils/math';
import type { Beachgoer } from '../game/beachLife';
import { HairSpring } from './hair';
import { AT_EASE, POSES, strikePose } from './poses';
import { type Joints, Pose, Skeleton } from './skeleton';
import { ThrowMotion } from './throwMotion';

const wave = (t: number, speed: number, seed = 0) => Math.sin(t * speed + seed);

/** Everything somebody can be doing with their body, 0..1. They blend, so nothing ever snaps. */
const PARTS = ['walk', 'sit', 'talk', 'laugh', 'point', 'five', 'sip', 'cup', 'reach', 'flip', 'hip', 'throw', 'bend'] as const;
type Part = (typeof PARTS)[number];
const QUICK: Partial<Record<Part, number>> = { sit: 2.6, five: 9, reach: 9, cup: 3, flip: 7, hip: 3, bend: 9 };

/**
 * Moves the body of one `Beachgoer`. Like in puppet.ts there are no animation files: we say where hands, feet and
 * hips should be, the skeleton does the rest. Measured in body metres, facing +Z, left is +X.
 */
export class Walker {
  readonly skeleton: Skeleton;
  readonly pose = new Pose();
  private walkPose = new Pose();
  private sitPose = new Pose();
  private on = Object.fromEntries(PARTS.map((part) => [part, 0])) as Record<Part, number>;
  private phase: number; // of the walk. A whole turn is two steps
  private time: number;
  private gaze = new THREE.Vector3(0, 0, 1);
  private tmp = new THREE.Vector3();
  private hair = new HairSpring();
  private arm = new ThrowMotion();
  private seed: number;

  constructor(
    private who: Beachgoer,
    joints: Joints,
    private size: number,
  ) {
    this.skeleton = new Skeleton(joints);
    this.seed = who.index * 2.4;
    this.phase = this.seed;
    this.time = this.seed * 3;
    strikePose(this.sitPose, who.index % 2 ? POSES.watching : POSES.leaning);
  }

  update(dt: number) {
    const { who, on, pose, seed } = this;
    this.time += dt;
    const t = this.time;
    const pace = who.speed / this.size; // as if they were of normal size
    const { now } = who;
    const want: Record<Part, number> = {
      walk: smoothstep(0.05, 0.7, pace), sit: who.sitting ? 1 : 0, talk: who.talking ? 1 : 0, laugh: +(now.laugh > 0),
      point: +(now.point > 0), five: +(now.five > 0 && now.five < 0.95), sip: +(now.sip > 0), cup: +(who.cup > 0), reach: who.reach, flip: +(now.flip > 0), throw: +(!!who.swing && pace < 0.3), bend: who.bend,
      // A hand on the hip, most of the time while standing.
      hip: +(who.glamorous && !who.sitting && who.cup <= 0 && who.sinceHit > 2 && pace < 0.3 && wave(t, 0.21, seed) > -0.4),
    };
    for (const part of PARTS) on[part] = lerp(on[part], want[part], damp(QUICK[part] ?? 6, dt));

    this.standing(t);
    if (on.walk > 0.01) pose.blend(pose, this.walking(dt, pace), on.walk);
    this.arms(t);
    if (who.swing) this.arm.update(dt, who.swing);
    if (on.throw > 0.005) this.throwing(on.throw);
    if (on.bend > 0.005) this.bending(on.bend);
    if (on.sit > 0.005) this.sit();
    this.head(dt);
    const beat = (t + seed) % tuning.people.blinkEvery;
    this.skeleton.blink = Math.max(on.laugh * 0.55, beat < tuning.people.blinkTime ? 1 : 0);
    this.skeleton.solve(pose);
    // The ends of the hair hang behind and below the head, so they swing when the head turns.
    const { headPlace, headTurn } = this.skeleton;
    this.hair.update(this.skeleton, this.tmp.set(0, -0.12, -0.16).applyQuaternion(headTurn).add(headPlace), dt);
  }

  /** On one leg, then on the other. */
  private standing(t: number) {
    const { pose, seed, on } = this;
    const j = pose.at;
    strikePose(pose, AT_EASE);
    const shift = smoothstep(-0.5, 0.5, wave(t, 0.33, seed)) * 2 - 1; // + = weight on the left leg
    j.hip.x = shift * 0.045;
    j.hip.y -= 0.008;
    j.chest.x = shift * 0.012;
    j.belly.x = shift * 0.12;
    j.breast.x = -shift * 0.08;
    j.kneeR.z += shift > 0 ? 0.1 : 0;
    if (this.who.glamorous) { // tall, and one foot in front of the other
      j.chest.y += 0.01;
      j.chest.z -= 0.01;
      j.footL.set(0.09, 0, shift > 0 ? 0 : 0.14);
      j.footR.set(-0.09, 0, shift > 0 ? 0.14 : 0);
    }
    // Playing ball: knees bent, and up on the toes for the ball.
    const hit = Math.exp(-this.who.sinceHit * 5);
    const ready = Math.max(on.reach, hit);
    j.hip.y += -0.09 * on.reach * (1 - hit) + 0.03 * hit;
    j.footL.z += 0.1 * ready;
    j.footR.z -= 0.1 * ready;
  }

  /**
   * A stroll. A foot stands still on the sand for 6/10 of the time, which seen from the hips is an even slide
   * backwards. The rest of the time it swings to the front. It lands on the heel and leaves from the toes.
   */
  private walking(dt: number, pace: number) {
    const { walkPose, seed } = this;
    const j = walkPose.at;
    const stride = 0.55 + 0.6 * pace; // metres in two steps: who walks faster takes longer ones
    this.phase = (this.phase + (pace * dt) / stride) % 1;
    strikePose(walkPose, AT_EASE);
    const turn = this.phase * Math.PI * 2;
    const reach = 0.3 * stride;
    const { glamorous } = this.who; // walks along a line, like a model
    const wide = glamorous ? tuning.beachLife.modelWalk : 0.085;
    this.foot(j.footL, j.toeL, j.soleL, this.phase, reach, wide);
    this.foot(j.footR, j.toeR, j.soleR, (this.phase + 0.5) % 1, reach, -wide);
    const swing = Math.cos(turn - 0.2); // + = left foot in front
    const onLeft = Math.sin(turn); // + = standing on the left leg
    j.hip.set(onLeft * 0.028, 0.915 - 0.018 * Math.cos(turn * 2), 0);
    j.chest.set(onLeft * 0.008, 1.395 - 0.012 * Math.cos(turn * 2), glamorous ? -0.004 : 0.012);
    j.belly.set(-swing * 0.16, 0, 1);
    j.breast.set(swing * 0.13, 0, 1);
    j.crown.set(-onLeft * 0.02, 1, 0.02);
    j.kneeL.set(0.08, 0, 1);
    j.kneeR.set(-0.08, 0, 1);
    const loose = 0.17 + 0.05 * Math.sin(seed);
    j.handL.set(0.29, 0.895 + 0.03 * Math.abs(swing), 0.05 - swing * loose);
    j.handR.set(-0.29, 0.895 + 0.03 * Math.abs(swing), 0.05 + swing * loose);
    j.elbowL.set(0.35, 0, -1);
    j.elbowR.set(-0.35, 0, -1);
    j.loose.set(0.3, 0.3, 0.02);
    return walkPose;
  }

  private foot(place: THREE.Vector3, toe: THREE.Vector3, sole: THREE.Vector3, phase: number, reach: number, x: number) {
    const STAND = 0.6;
    let z: number;
    let lift = 0;
    let tip: number; // radians, + = heel up
    if (phase < STAND) {
      const p = phase / STAND;
      z = lerp(reach, -reach, p);
      tip = 0.62 * smoothstep(0.62, 1, p) - 0.3 * (1 - smoothstep(0, 0.16, p));
    } else {
      const p = (phase - STAND) / (1 - STAND);
      z = lerp(-reach, reach, p * p * (3 - 2 * p));
      lift = 0.07 * Math.sin(p * Math.PI);
      tip = lerp(0.62, -0.3, smoothstep(0.05, 0.85, p));
    }
    // The heel goes up round the ball of the foot, which is this far in front of the ankle.
    const BALL = 0.13;
    const up = Math.max(0, tip);
    place.set(x, lift + BALL * Math.sin(up), z + BALL * (1 - Math.cos(up)));
    toe.set(x > 0 ? 0.12 : -0.12, -Math.sin(tip), Math.cos(tip));
    sole.set(0, Math.cos(tip), Math.sin(tip));
  }

  /** What the hands have to say, on top of standing or walking. */
  private arms(t: number) {
    const { on, seed } = this;
    const j = this.pose.at;
    const { chest } = j;
    // Some talk with one hand on the hip.
    const talk = on.talk * (1 - 0.45 * on.walk);
    const beat = 0.5 + 0.5 * wave(t, 1.1, seed); // now lively, now calm
    this.hand('R', talk, -0.24 + 0.07 * wave(t, 3.1, seed), chest.y - 0.27 + 0.09 * wave(t, 4.3, seed) * beat, 0.31 + 0.05 * wave(t, 2.3, seed), [-0.7, -1, -0.4], [0.1 + 0.4 * wave(t, 3.1), 0.45, 0.8]);
    if (this.who.index % 3 === 0) this.hand('L', talk * (1 - on.walk), 0.2, 0.985, 0.0, [1, 0.1, -0.6], [-0.5, -0.5, 0.7]);
    else this.hand('L', talk, 0.24 + 0.06 * wave(t, 2.7, seed), chest.y - 0.3 + 0.08 * wave(t, 3.7, seed + 1) * beat, 0.3, [0.7, -1, -0.4], [-0.1 + 0.4 * wave(t, 2.9), 0.4, 0.8]);
    this.hand('L', on.hip * (1 - on.walk), 0.215, 0.985, 0.01, [1, 0.1, -0.5], [-0.5, -0.5, 0.7]);
    // The drink is always in the left hand.
    this.hand('L', on.cup, 0.2, chest.y - 0.25, 0.28 + 0.02 * wave(t, 1.7), [0.8, -1, -0.5], [-0.5, 0.15, 0.6]);
    this.hand('L', on.sip * on.cup, 0.045, chest.y - 0.005, 0.235, [1, -0.7, 0.1], [-0.6, 0.35, 0.3]);
    j.loose.x = lerp(j.loose.x, 0.55, on.cup);
    this.hand('R', on.point, -0.34, chest.y + 0.03, 0.55, [-0.5, -1, -0.3], [-0.2, 0.12, 1]);
    // High five: the hands meet half way to whoever we look at.
    const { look, x, z } = this.who;
    const half = clamp(Math.hypot(look.x - x, look.z - z) / 2 / this.size, 0.25, 0.6);
    this.hand('R', on.five, -0.01, chest.y + 0.12, half - 0.03, [-0.8, -1, 0], [0, 1, 0.25]);
    // The ball: both hands over the head, and a push.
    const hit = Math.exp(-this.who.sinceHit * 5);
    const high = Math.max(on.reach, hit);
    const free = high * (1 - on.cup);
    this.hand('L', free, 0.13, chest.y + 0.33 + 0.13 * hit, 0.17 + 0.05 * hit, [1, -0.3, 0.4], [-0.25, 1, 0.1]);
    this.hand('R', high, -0.13, chest.y + 0.33 + 0.13 * hit, 0.17 + 0.05 * hit, [-1, -0.3, 0.4], [0.25, 1, 0.1]);
    if (on.flip > 0.005) this.flip();
    // Laughing: back, and the shoulders shake.
    const shake = on.laugh * wave(t, 17) * 0.007;
    chest.z -= 0.045 * on.laugh;
    chest.y += shake;
    j.crown.z -= 0.16 * on.laugh;
    j.loose.z += 0.05 * on.talk * wave(t, 1.3, seed) + shake;
  }

  /** One foot in front, in the knees, and the right arm like a pendulum. */
  private throwing(much: number) {
    const j = this.pose.at;
    const { hand, low, dip } = this.arm;
    const { tmp } = this;
    j.footL.lerp(tmp.set(0.1, 0, 0.2), much);
    j.footR.lerp(tmp.set(-0.12, 0, -0.16), much);
    const deep = (0.03 + 0.08 * low) * much;
    j.hip.y -= deep;
    j.chest.y -= deep + 0.05 * low * much;
    j.chest.z += (0.06 + 0.16 * low) * much;
    this.hand('R', much, -hand.right, hand.up - dip - deep, hand.ahead, [-0.4, 0, -1], [0, -0.5 + 0.8 * hand.ahead, 0.5]);
    this.hand('L', much * (0.4 + 0.6 * low), 0.36, 0.98, 0.1 + 0.2 * low, [1, 0, -0.6], [0.3, -0.4, 0.6]);
    j.loose.y = lerp(j.loose.y, 0.6, much);
  }

  /** Down with both hands to whatever lies in front of the feet. */
  private bending(much: number) {
    const j = this.pose.at;
    const { tmp } = this;
    j.hip.lerp(tmp.set(0, 0.66, -0.2), much);
    j.chest.lerp(tmp.set(0, 0.86, 0.22), much);
    j.belly.lerp(tmp.set(0, -0.6, 1), much);
    j.breast.lerp(tmp.set(0, -0.8, 0.7), much);
    j.kneeL.lerp(tmp.set(0.3, 0.2, 1), much);
    j.kneeR.lerp(tmp.set(-0.3, 0.2, 1), much);
    this.hand('L', much, 0.13, 0.2, 0.46, [1, 0.2, -0.3], [-0.1, -1, 0.3]);
    this.hand('R', much, -0.13, 0.2, 0.46, [-1, 0.2, -0.3], [0.1, -1, 0.3]);
  }

  /** A toss of the hair: the head goes down to one side, the hand combs back, and up with the chin. */
  private flip() {
    const { on, pose, who } = this;
    const j = pose.at;
    const p = 1 - who.now.flip / tuning.beachLife.flipTime;
    const comb = smoothstep(0.25, 0.65, p); // the hand on its way from the temple to the back
    const dip = smoothstep(0, 0.28, p) * (1 - smoothstep(0.38, 0.55, p));
    const toss = smoothstep(0.42, 0.6, p) * (1 - smoothstep(0.75, 1, p));
    this.hand('R', on.flip, lerp(-0.11, -0.2, comb), j.chest.y + lerp(0.21, 0.17, comb), lerp(0.1, -0.07, comb), [-1, 0.25, 0.1], [0.45, 0.7, -0.5]);
    j.crown.x -= on.flip * (0.3 * dip - 0.22 * toss);
    j.crown.z += on.flip * (0.22 * dip - 0.3 * toss);
    j.breast.x += on.flip * 0.12 * toss;
  }

  /** Blend one arm towards a place. */
  private hand(side: 'L' | 'R', much: number, x: number, y: number, z: number, elbow: [number, number, number], point: [number, number, number]) {
    if (much < 0.005) return;
    const j = this.pose.at;
    j[`hand${side}`].lerp(this.tmp.set(x, y, z), much);
    j[`elbow${side}`].lerp(this.tmp.set(...elbow), much);
    j[`point${side}`].lerp(this.tmp.set(...point), much);
  }

  /** Down onto the sand. The feet stay about where they are, the rest goes back and down. */
  private sit() {
    const { on, pose, sitPose } = this;
    const s = smoothstep(0, 1, on.sit);
    const middle = Math.sin(s * Math.PI); // half way: leaning forward to keep the balance
    for (const name of Object.keys(pose.at) as (keyof Pose['at'])[]) {
      const goal = this.tmp.copy(sitPose.at[name]);
      if (name === 'handL' && on.cup > 0.5) goal.set(0.16, 0.6, 0.4);
      pose.at[name].lerp(goal, s);
    }
    pose.at.chest.z += 0.2 * middle;
    pose.at.handL.z += 0.15 * middle;
    pose.at.handR.z += 0.15 * middle;
    for (const name of ['hip', 'chest', 'handL', 'handR', 'footL', 'footR'] as const) pose.at[name].z -= 0.45 * s;
  }

  /** The eyes go to whatever they look at, and the chest follows a little. */
  private head(dt: number) {
    const { who, on, gaze, tmp } = this;
    const { breast, gaze: eyes, crown } = this.pose.at;
    const dx = who.look.x - who.x;
    const dz = who.look.z - who.z;
    const angle = clamp(Math.atan2(Math.sin(Math.atan2(dx, dz) - who.yaw), Math.cos(Math.atan2(dx, dz) - who.yaw)), -1.15, 1.15);
    const eyeLevel = lerp(1.62, 0.8, on.sit) * this.size;
    const up = clamp((who.look.y - eyeLevel) / Math.max(1, Math.hypot(dx, dz)), -0.4, 1.4);
    tmp.set(Math.sin(angle), up - 0.05 * on.talk, Math.cos(angle)).normalize();
    gaze.lerp(tmp, damp(5, dt)).normalize();
    eyes.copy(gaze);
    eyes.y += 0.06 * on.talk * wave(this.time, 3.3) + 0.22 * on.laugh - 0.1 * on.sip;
    breast.x += gaze.x * 0.3;
    if (on.flip > 0.005) {
      const p = 1 - who.now.flip / tuning.beachLife.flipTime;
      const down = smoothstep(0, 0.28, p) * (1 - smoothstep(0.38, 0.55, p));
      eyes.y -= on.flip * 0.3 * down;
      eyes.x -= on.flip * 0.45 * down;
    }
    crown.x += 0.06 * wave(this.time, 0.7, this.seed);
  }

  /** Where the drink is, in body metres. */
  palm(out: THREE.Vector3) {
    return this.skeleton.palm(out, 0);
  }

  /** 0..1, for a drink that comes and goes softly. */
  get holding() {
    return this.on.cup;
  }
}
