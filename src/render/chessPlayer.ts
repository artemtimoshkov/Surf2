import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp, damp, lerp, smoothstep } from '../utils/math';
import { BOARD_TOP } from '../wave/beach';
import { HairSpring } from './hair';
import { type Places, strikePose } from './poses';
import { type Joints, Pose, type PoseName, Skeleton } from './skeleton';

/** Where two hands meet: in body metres from either seat, and above the table. And how they go up and down. */
export const HANDSHAKE = { ahead: 0.7, up: 0.2 };
/** From the fingertips to the wrist, in body metres. */
export const WRIST = { back: 0.1, up: 0.07 };
/** For the squares far away the whole back has to come along: how far, for a place so far ahead. */
export const leanFor = (ahead: number) => clamp(ahead - 0.6, 0.02, 0.3);
/** How high the table is if the sand is level, in body metres. */
export const LEVEL = BOARD_TOP / tuning.people.size;
export const shakes = (time: number) => 0.035 * Math.sin((time - 0.6) * 11) * smoothstep(0.6, 0.8, time) * (1 - smoothstep(2.2, 2.6, time));

/** Elbows on the table, chin on one hand, eyes on the board. */
const THINKING: Places = {
  hip: [0, 0.52, 0], chest: [0.03, 0.98, 0.17], belly: [0, 0, 1], breast: [0.05, -0.15, 1], gaze: [0, -0.62, 1], crown: [0.05, 1, 0.3],
  handL: [0.1, 1.05, 0.33], elbowL: [0.7, -1, 0.35], pointL: [-0.55, 0.75, -0.1], palmL: [-0.3, 0.2, -1],
  handR: [-0.16, 0.76, 0.4], elbowR: [-0.6, -1, -0.3], pointR: [1, 0, 0.35], palmR: [0, -1, 0],
  footL: [0.17, 0, 0.3], footR: [-0.15, 0, 0.42], kneeL: [0.3, 0.8, 0.6], kneeR: [-0.25, 0.8, 0.6], toeL: [0.3, 0, 1], toeR: [-0.2, 0, 1],
  loose: [0.55, 0.2, 0.2],
};
/** Sitting back a little, looking at you. */
const LOOKING_UP: Places = { ...THINKING, chest: [0, 1.01, 0.09], breast: [0, 0, 1], gaze: [0, 0.2, 1], crown: [0, 1, 0], handL: [0.2, 0.76, 0.38], elbowL: [0.6, -1, -0.3], pointL: [-1, 0, 0.35], palmL: [0, -1, 0], loose: [0.2, 0.2, 0.1] };

/** What he is doing, 0..1 each. The hand is a place in body metres: left, up, ahead. */
export interface Mood { out: number; hand: THREE.Vector3; no: number; shake: number; up: number }

/** Lars at his chess board. Like everybody else he has no animation files: poses, blended into each other. */
export class ChessPlayer {
  readonly skeleton: Skeleton;
  /** How high the table is above his feet, in body metres. */
  level = LEVEL;
  private pose = new Pose();
  private thinking = strikePose(new Pose(), THINKING);
  private looking = strikePose(new Pose(), LOOKING_UP);
  private hair = new HairSpring();
  private time = 0;
  private up = 0; // 1 = looks at you
  private no = 0;
  private shake = 0;
  private tmp = new THREE.Vector3();

  constructor(joints: Joints) {
    this.skeleton = new Skeleton(joints);
  }

  /** `clock`: seconds of the handshake. */
  update(dt: number, mood: Mood, clock: number) {
    this.time += dt;
    const { pose, time: t, tmp } = this;
    this.up = lerp(this.up, mood.up, damp(5, dt));
    this.no = lerp(this.no, mood.no, damp(9, dt));
    this.shake = lerp(this.shake, mood.shake, damp(7, dt));
    pose.blend(this.thinking, this.looking, smoothstep(0, 1, this.up));
    const j = pose.at;
    // He is never quite still: his eyes wander over the board, and he rocks a little.
    const calm = 1 - this.up;
    j.gaze.x += calm * (0.16 * Math.sin(t * 0.7) + 0.09 * Math.sin(t * 1.9));
    j.gaze.z += calm * 0.25 * Math.sin(t * 0.45);
    j.handR.y += this.level - LEVEL;
    j.handL.y += (this.level - LEVEL) * this.up;
    j.chest.x += 0.008 * Math.sin(t * 0.8);
    j.handL.x += 0.008 * Math.sin(t * 0.8) * calm;
    // No. That was not it.
    j.gaze.x += this.no * 0.55 * Math.sin(t * 10.5);
    j.crown.x += this.no * 0.05 * Math.sin(t * 10.5 + 0.5);
    this.right(mood.out, mood.hand, [0, -0.65, 0.8], [-1, -0.3, -0.4], 0.45);
    for (const part of ['handL', 'elbowL', 'pointL', 'palmL'] as const) j[part].lerp(tmp.set(...LOOKING_UP[part]!), mood.out); // the other hand leaves his chin
    j.chest.z = lerp(j.chest.z, leanFor(mood.hand.z + WRIST.back), mood.out);
    j.breast.x += 0.15 * mood.out;
    // Well done!
    this.right(this.shake, tmp.set(-0.02, this.level + HANDSHAKE.up + shakes(clock), HANDSHAKE.ahead - 0.1), [0, 0.05, 1], [-0.3, -1, -0.6], 0.42);
    j.palmR.lerp(tmp.set(1, 0, 0), this.shake);
    j.chest.z -= 0.05 * this.shake;
    j.gaze.y += this.shake * (0.06 + 0.1 * Math.sin(clock * 6) * smoothstep(0.7, 1, clock) * (1 - smoothstep(1.8, 2.2, clock))); // and a nod
    this.skeleton.blink = t % 4.1 < 0.15 ? 1 : 0;
    this.skeleton.solve(pose);
    const { headPlace, headTurn } = this.skeleton;
    this.hair.update(this.skeleton, tmp.set(0, -0.12, -0.16).applyQuaternion(headTurn).add(headPlace), dt);
  }

  private right(much: number, place: THREE.Vector3, point: THREE.Vector3Tuple, elbow: THREE.Vector3Tuple, grip: number) {
    if (much < 0.005) return;
    const j = this.pose.at;
    const go = (part: PoseName, x: number, y: number, z: number) => j[part].lerp(this.goal.set(x, y, z), much);
    j.handR.lerp(place, much);
    go('pointR', ...point);
    go('elbowR', ...elbow);
    go('palmR', 0, 0, 0);
    j.loose.y = lerp(j.loose.y, grip, much);
  }
  private goal = new THREE.Vector3();
}
