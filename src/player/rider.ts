import { tuning } from '../tuning';
import { damp, lerp } from '../utils/math';
import type { BallKey } from '../game/beachBall';
import type { Swing } from '../game/throwing';
import type { YogaPose } from '../game/yoga';
import { groundAt } from '../wave/ground';
import type { Wave } from '../wave/wave';

/** Something loose in the air or water during a wipeout. `u` is measured from the crest of the wave it fell off. */
export interface Floater {
  u: number; y: number; z: number;
  vu: number; vy: number; vz: number;
  spin: number; // how far it has rotated
  spinRate: number;
}
export const makeFloater = (): Floater => ({ u: 0, y: 0, z: 0, vu: 0, vy: 0, vz: 0, spin: 0, spinRate: 0 });

/**
 * Everything the picture of a surfer needs to know. You are one (player.ts), and
 * so is everybody else in the water (game/buddy.ts), so they all share one body.
 */
export interface Rider {
  readonly u: number; // scene x
  readonly y: number; // height, when in the air, under water or on foot
  readonly z: number;
  readonly heading: number;
  readonly speed: number;
  readonly steer: number;
  readonly carve: number;
  readonly slope: { du: number; dz: number };
  readonly effort: number;
  readonly sit: number;
  readonly stand: number;
  readonly wobble: number;
  readonly absorb: number;
  readonly afoot: number;
  readonly under: number;
  readonly diving: boolean;
  readonly airborne: boolean;
  readonly spin: number;
  readonly flip: number;
  readonly inBarrel: boolean;
  readonly tumbling: boolean;
  readonly body: Floater;
  readonly board: Floater;
  readonly isWet: boolean;
  /** 0..1, a Magic Shake at the lips. Only you do that. */
  readonly drinking?: number;
  /** You in the yoga class. */
  readonly yoga?: Yoga;
  /** Your part in the beach ball game. */
  readonly volley?: Volley;
  /** You with something to throw. */
  readonly toss?: Toss;
  /** You at the chess board. */
  readonly chess?: Chess;
}

/** What your body does in the yoga class. */
export interface Yoga {
  on: number; // 0..1, from walking about to being on your mat
  pose: YogaPose;
  lean: number; // out of balance, -1..1
  slope: { x: number; z: number }; // of the mat: up per metre along x and along z
}

/** What your body does in pétanque and ring toss. */
export interface Toss {
  on: number; // 0..1: the board is on the sand, and your hands are free
  ready: number; // 0..1: your turn
  swing: Swing;
  cheer: number;
  rise: number; // how much higher the sand is where your board lies
}

/** What your body does at the chess board. Places are in metres from where you sit: right, up from the sand, and ahead. */
export interface Chess {
  on: number; // 0..1, from standing to sitting
  out: number; // 0..1, the right hand reaches out...
  hand: { right: number; up: number; ahead: number }; // ...for this place
  table: number; // metres the board lies above the sand under you
  shake: number; // 0..1, a handshake
  time: number; // seconds of it
  rise: number; // how much higher the sand is where your board lies
}

/** What your body does while you play ball. All of it 0..1, except where you look. */
export interface Volley {
  free: number; // the board is on the sand, and your hands are free
  reach: number; // hands out for the ball...
  key: BallKey; // ...on this side
  hit: number; // the push at the end
  cheer: number;
  look: { right: number; up: number; front: number };
}

/** A fall begins: throw body and board into the air, each its own way. `vz` is the speed down the line. */
export function toss(body: Floater, board: Floater, u: number, y: number, z: number, vz: number) {
  const w = tuning.wipeout;
  Object.assign(body, { u, y: y + 0.6, z, vu: w.launchOut, vy: w.launchUp, vz, spin: 0, spinRate: w.spin });
  Object.assign(board, {
    u, y: y + 0.2, z,
    vu: w.launchOut + w.boardSide, vy: w.boardUp, vz: vz + w.boardSide,
    spin: 0, spinRate: -w.spin * 1.6,
  });
}

/** One step of a simple arc that bounces on the water of `wave` and then floats. */
export function drift(f: Floater, wave: Wave, dt: number) {
  const w = tuning.wipeout;
  f.vy -= w.gravity * dt;
  f.u += f.vu * dt;
  f.y += f.vy * dt;
  f.z += f.vz * dt;
  f.spin += f.spinRate * dt;
  const water = wave.height(f.u, f.z);
  const ground = groundAt(f.u + wave.x, f.z);
  if (f.y > Math.max(water, ground)) return;
  f.y = Math.max(water, ground);
  f.vy = Math.abs(f.vy) * w.bounce;
  // Contact with water kills the slide and the spin a little each step.
  const slow = 1 - damp(w.waterDrag * 4, dt);
  // In water it is carried along with the wave. In the shallows it runs aground and stays there.
  const aground = ground > water - 0.5 ? -tuning.wave.travelSpeed : 0;
  f.vu = lerp(aground, f.vu, slow);
  f.vz *= slow;
  f.spinRate *= slow;
}
