import * as THREE from 'three';
import { HairSpring } from './hair';
import { tuning } from '../tuning';
import { clamp, damp, lerp, smoothstep } from '../utils/math';
import { REACH } from '../game/beachBall';
import type { Chess, Rider, Toss, Volley, Yoga } from '../player/rider';
import type { Sea } from '../wave/sea';
import { DECK } from './boards';
import type { Body } from './bodies';
import { Pose, type PoseName, Skeleton } from './skeleton';
import { ThrowMotion } from './throwMotion';
import { HANDSHAKE, leanFor, LEVEL, shakes, WRIST } from './chessPlayer';
import { Yogi } from './yogi';

const DEG = Math.PI / 180;
const WORLD_UP = new THREE.Vector3(0, 1, 0);
/** The parts of a pose that are places. The others are directions, and `loose` is just numbers. */
const PLACES = new Set<PoseName>(['hip', 'chest', 'handL', 'handR', 'footL', 'footR']);
const OUT_TO_SEA = new THREE.Vector3(-1, 0, 0.35);
const GROUND = -0.045; // the sand, measured from where a walker is
const MAT = GROUND + 0.015; // and the top of a yoga mat
/** Angle left over after removing whole turns. */
const offTurn = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

/**
 * Moves one surfer: you, or anybody else (see crowd.ts). There are no animation files: each frame we work out from
 * the physics where hands, feet, hips and chest should be and which way they face, and the skeleton does the rest.
 * A pose is just a list of such places, so blending between two is easy.
 *
 * Stance is "regular": left foot forward, chest facing the wave.
 */
export class Puppet {
  /** From the poses below (in body metres, the middle of the board at the origin) to the scene. Measured from the rider's own z. */
  readonly world = new THREE.Matrix4();
  readonly boardWorld = new THREE.Matrix4();
  /** Where the rider is: (scene x, height, metres from the rider's own z). `write` leaves this out, the others have it in. */
  readonly spot = new THREE.Vector3();
  readonly skeleton: Skeleton;
  /** 1 = dripping, 0 = dry. */
  wet = 1;

  private bodyWorld = new THREE.Matrix4();
  private squeeze = new THREE.Vector3();
  private boardAt = new THREE.Vector3();
  private boardTurn = new THREE.Quaternion();

  private lean = 0;
  private crouch = 0;
  private grab = 0; // hand on the rail, in the air
  private tube = 0; // 1 = settled in the barrel
  private armSwing = 0;
  private time: number;
  private twist = 0; // spin and flip still to be straightened out, radians
  private pitch = 0;
  private squash = 0; // + = squashed flat, - = stretched tall
  private squashRate = 0;
  private strokes = 0; // paddling cycle, radians
  private stride = 0; // walking cycle, radians
  private nextBlink = 1;
  private hair = new HairSpring();

  // Reused: the board's own axes, and the poses.
  private fwd = new THREE.Vector3();
  private up = new THREE.Vector3();
  private right = new THREE.Vector3();
  private left = new THREE.Vector3();
  private spine = new THREE.Vector3(); // which way the surfer's back points
  private basis = new THREE.Matrix4();
  private tumbleTurn = new THREE.Euler();
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private turn = new THREE.Quaternion();
  private pose = new Pose();
  private lyingPose = new Pose();
  private sittingPose = new Pose();
  private walkingPose = new Pose();
  private yogi = new Yogi();
  private arm = new ThrowMotion();

  constructor(
    private sea: Sea,
    private rider: Rider,
    private body: Body,
    private seed = 0,
  ) {
    this.skeleton = new Skeleton(body.joints);
    this.time = seed * 1.7; // or two dozen people would rock and breathe as one
  }

  update(dt: number) {
    const p = this.rider;
    const ps = tuning.pose;
    this.time += dt;
    this.wet = p.afoot > 0.5 && !p.isWet ? Math.max(0, this.wet - dt / tuning.people.dryTime) : 1;

    this.lean = lerp(this.lean, p.steer * lerp(0.35, 1, p.carve) * p.stand, damp(ps.leanRate, dt));
    this.armSwing = lerp(this.armSwing, this.lean, damp(ps.leanRate * 0.45, dt)); // arms lag the body
    const tuck = p.airborne || p.inBarrel ? ps.tuck : 0;
    const wantCrouch = ps.crouchSpeed * (p.speed / tuning.speed.max) + ps.crouchCarve * p.carve + p.absorb + tuck;
    this.crouch = lerp(this.crouch, clamp(wantCrouch, 0, 1), damp(ps.leanRate, dt));
    this.grab = lerp(this.grab, p.airborne && p.stand > 0.9 ? 1 : 0, damp(7, dt));
    this.tube = lerp(this.tube, p.inBarrel ? 1 : 0, damp(ps.tubeRate, dt));
    this.strokes += p.effort * dt * ps.strokeRate;
    this.stride += ((p.speed * dt) / tuning.walk.step) * Math.PI; // two steps make a full turn

    // In the air the board shows the real rotation. After landing, whatever was
    // left over swings smoothly straight instead of snapping.
    if (p.airborne) {
      this.twist = p.spin;
      this.pitch = p.flip;
    } else {
      this.twist = lerp(offTurn(this.twist), 0, damp(9, dt));
      // Diving: nose down, then nose up.
      const nose = (p.diving ? 1 : -1) * 4 * p.under * (1 - p.under) * ps.divePitch;
      this.pitch = lerp(offTurn(this.pitch), nose, damp(12, dt));
    }

    // Squash and stretch: a spring that `absorb` keeps pushing down.
    const step = Math.min(dt, 1 / 30); // a long frame would make the spring explode
    this.squashRate += ((p.absorb - this.squash) * ps.squashSpring - this.squashRate * ps.squashDamping) * step;
    this.squash += this.squashRate * step;

    if (p.tumbling) this.tumbling();
    else this.surfing();
    if (p.yoga) this.yogi.update(dt, p.yoga.pose, p.yoga.lean);
    if (p.toss) this.arm.update(dt, p.toss.swing);
    this.skeleton.blink = Math.max(this.blinking(dt), p.yoga ? p.yoga.on * this.yogi.dreaming : 0);
    const { headPlace } = this.skeleton;
    this.hair.update(this.skeleton, this.tmp.copy(headPlace).add(this.tmp2.set(this.spot.x, this.spot.y, this.rider.z).divideScalar(tuning.people.size)), dt);
    const yoga = p.yoga?.on ?? 0;
    this.skeleton.solve(this.pose, yoga > 0.01 ? MAT - (1 - yoga) * 0.4 : undefined);
    this.toWorld(p.tumbling ? 0 : clamp(this.squash, -1, 1) * ps.squash);
  }

  /** Write the bones where the shader can read them. */
  write(out: Float32Array, offset: number) {
    this.skeleton.write(out, offset, this.bodyWorld);
  }

  /** On or with the board: a blend of standing, lying, sitting and walking. */
  private surfing() {
    const p = this.rider;
    const bob = Math.sin(this.time * 2.6) * 0.05 * (1 - p.stand);
    const y = p.airborne || p.under > 0 ? p.y : lerp(this.sea.surface(p.u, p.z), p.y, smoothstep(0, 1, p.afoot));
    const sunk = tuning.people.sitDeep * p.sit * (1 - p.afoot) * (1 - p.stand); // nobody is light enough to sit on a dry shortboard
    this.spot.set(p.u, y + 0.06 - sunk + bob * (1 - p.afoot), 0);
    this.aimBoard();
    if (p.stand > 0.005) this.standing(this.pose);
    if (p.stand < 0.995) {
      this.lying(this.lyingPose);
      if (p.sit > 0.005) this.lyingPose.blend(this.lyingPose, this.sitting(this.sittingPose), p.sit);
      this.popUp(p.stand);
    }
    if (p.afoot > 0) {
      // Stepping off is one more blend, and the board goes along with it.
      const t = smoothstep(0, 1, p.afoot);
      this.pose.blend(this.pose, this.walking(this.walkingPose), t);
      this.carryBoard(t);
    }
  }

  private toWorld(flat: number) {
    const size = tuning.people.size;
    this.squeeze.set(size * (1 + flat * 0.5), size * (1 - flat), size * (1 + flat * 0.5));
    this.world.compose(this.spot, this.turn.identity(), this.squeeze);
    this.boardWorld.compose(this.boardAt, this.boardTurn, this.tmp.set(1, 1, 1)).premultiply(this.world);
    const s = this.body.stretch;
    // Taller and shorter people all have their feet on the same deck.
    const floor = this.rider.tumbling ? 0 : lerp(DECK, GROUND, this.rider.afoot) * (1 - s);
    this.tmp.copy(this.up).multiplyScalar(floor);
    this.bodyWorld.makeScale(s, s, s).setPosition(this.tmp).premultiply(this.world);
    if (this.rider.yoga && this.rider.yoga.on > 0) this.tilt(this.rider.yoga);
    const { elements } = this.bodyWorld;
    elements[12] -= this.spot.x;
    elements[13] -= this.spot.y;
    elements[14] -= this.spot.z;
  }

  /** The mat lies on the slope of the beach: whatever is further to one side of you is a bit higher or lower with it. */
  private tilt({ on, slope }: Yoga) {
    const { basis, spot } = this;
    const [x, z] = [slope.x * on, slope.z * on];
    basis.set(1, 0, 0, 0, x, 1, z, -x * spot.x - z * spot.z, 0, 0, 1, 0, 0, 0, 0, 1);
    this.bodyWorld.premultiply(basis);
  }

  /** Board axes: lie flat on the water, point along the heading, bank into the turn. */
  private aimBoard() {
    const p = this.rider;
    const { fwd, up, right, left, spine } = this;
    const { du, dz } = p.slope;
    if (p.airborne) up.copy(WORLD_UP);
    else up.set(-du * (1 - p.under), 1, -dz * (1 - p.under)).normalize();
    const facing = p.heading + this.twist;
    fwd.set(-Math.sin(facing), 0, Math.cos(facing));
    fwd.addScaledVector(up, -fwd.dot(up)).normalize();
    // Flips turn everything about the board's sideways axis: nose over tail.
    left.crossVectors(up, fwd);
    fwd.applyAxisAngle(left, this.pitch);
    up.applyAxisAngle(left, this.pitch);
    spine.copy(up); // remember the un-banked surface direction
    const rock = Math.sin(this.time * 13) * 0.22 * p.wobble;
    up.applyAxisAngle(fwd, this.lean * tuning.pose.boardBankDeg * DEG + rock);
    left.crossVectors(up, fwd);
    right.copy(left).negate();
    this.boardTurn.setFromRotationMatrix(this.basis.makeBasis(left, up, fwd));
    this.boardAt.copy(up).multiplyScalar(Math.abs(this.lean) * 0.08);

    // Spine: between "square to the face" and "upright", tipped into the turn.
    const sway = Math.sin(this.time * 9) * 0.3 * p.wobble;
    // In the air there is no upright: the body goes round with the board.
    if (!p.airborne) spine.lerp(WORLD_UP, tuning.pose.upright);
    spine.normalize().applyAxisAngle(fwd, this.lean * tuning.pose.bodyLean + sway);
  }

  /** Set a point or a direction: (forward, up the spine, towards the wave), from the board's middle or from `from`. */
  private at(out: THREE.Vector3, f: number, spine: number, r: number, from?: THREE.Vector3) {
    if (from) out.copy(from);
    else out.set(0, 0, 0);
    return out.addScaledVector(this.fwd, f).addScaledVector(this.spine, spine).addScaledVector(this.right, r);
  }

  /** Like `at`, but "up" is straight off the deck instead of up the spine. */
  private onDeck(out: THREE.Vector3, f: number, u: number, r: number) {
    return out.set(0, 0, 0).addScaledVector(this.fwd, f).addScaledVector(this.up, u).addScaledVector(this.right, r);
  }

  /** Low and sideways, hips half open, chest turned to where you are going. */
  private standing(out: Pose) {
    const p = this.rider;
    const c = this.crouch;
    const j = out.at;
    const turn = this.armSwing;
    j.palmR.set(0, 0, 0);
    this.onDeck(j.footL, 0.43, DECK, -0.07);
    this.onDeck(j.footR, -0.46, DECK, -0.07);
    this.at(j.toeL, 0.62, 0, 1);
    this.at(j.toeR, -0.06, 0, 1);
    j.soleL.copy(this.up);
    j.soleR.copy(this.up);
    this.at(j.kneeL, 0.75, 0, 0.8);
    this.at(j.kneeR, 0.30, 0, 1);

    this.at(j.hip, -0.07, lerp(0.80, 0.52, c), -0.07 - 0.17 * c);
    this.at(j.chest, 0.08 + 0.07 * c, 0.44, 0.09 + 0.22 * c, j.hip);
    this.at(j.belly, 0.55, 0, 1);
    this.at(j.breast, 0.85 - turn * 0.5, 0, 0.8 + turn * 0.3);
    this.at(j.crown, 0.05, 1, 0);
    if (!p.airborne) j.crown.lerp(WORLD_UP, 0.5);
    this.at(j.gaze, 1, -0.12 - 0.1 * c, 0.12 + turn * 0.7);

    // Arms out for balance, elbows soft. They swing with the carve and jiggle with speed.
    const jiggle = Math.sin(this.time * 11) * 0.02 * (p.speed / tuning.speed.max);
    this.at(j.handL, 0.52, -0.25 + turn * 0.24 + jiggle, -0.10 + Math.abs(turn) * 0.1, j.chest);
    this.at(j.handR, -0.46, -0.21 - turn * 0.26 - jiggle, 0.20 + turn * 0.16, j.chest);
    this.at(j.elbowL, -0.2, -0.6, -1);
    this.at(j.elbowR, -0.3, -1, -0.5);
    this.at(j.pointL, 0.2, -0.05, 0.1);
    this.at(j.pointR, -0.2, -0.05, 0.1);
    j.loose.set(0.12, 0.12, 0.12 + 0.16 * c);

    if (this.tube > 0.01) this.barrelStance(j, this.tube);
    // In the air one hand goes for the rail.
    if (this.grab > 0.01) {
      this.onDeck(this.tmp, 0.02, DECK + 0.03, 0.29);
      j.handR.lerp(this.tmp, this.grab * 0.9);
      this.at(this.tmp, 0.32, 0.22, -0.22, j.chest);
      j.handL.lerp(this.tmp, this.grab);
      j.loose.y = lerp(j.loose.y, 0.7, this.grab);
    }
    // Losing it: both arms windmill, half a turn apart.
    if (p.wobble > 0.01) {
      const spin = this.time * 15;
      const w = Math.min(1, p.wobble * 1.5);
      j.handL.lerp(this.at(this.tmp, 0.4, Math.sin(spin) * 0.42, Math.cos(spin) * 0.42 - 0.1, j.chest), w);
      j.handR.lerp(this.at(this.tmp, -0.4, -Math.sin(spin) * 0.42, 0.1 - Math.cos(spin) * 0.42, j.chest), w);
    }
  }

  /**
   * In the barrel: folded up small, the front arm low and loose towards the way out, and the other hand
   * trailing through the wall of water next to you. Of course.
   */
  private barrelStance(j: Pose['at'], t: number) {
    const { tmp, wall } = this;
    // Small, and over the front foot.
    j.hip.lerp(this.at(tmp, -0.1, 0.46, -0.2), t);
    j.chest.lerp(this.at(tmp, 0.17, 0.37, 0.32, j.hip), t);
    j.breast.lerp(this.at(tmp, 0.75, -0.1, 0.65), t);
    j.gaze.lerp(this.at(tmp, 1, 0.04, 0.02), t);
    // The front arm.
    const sway = Math.sin(this.time * 2.3) * 0.025;
    j.handL.lerp(this.at(tmp, 0.5, -0.16 + sway, -0.2, j.chest), t);
    j.elbowL.lerp(this.at(tmp, -0.1, -0.7, -0.8), t);
    j.pointL.lerp(this.at(tmp, 0.5, -0.12, 0.1), t);
    // The other one, as far as the water. It drags, so the hand is a bit behind the shoulder.
    this.reachWall(wall, j.chest);
    j.handR.lerp(wall, t);
    j.elbowR.lerp(this.at(tmp, -0.5, 0.35, -0.1), t);
    j.pointR.lerp(this.at(tmp, -0.75, -0.1, 0.45), t);
    j.palmR.lerp(this.at(tmp, 0, -0.6, 0.8), t);
    j.loose.set(lerp(j.loose.x, 0.12, t), lerp(j.loose.y, 0.05, t), lerp(j.loose.z, 0.3, t));
  }
  private wall = new THREE.Vector3();

  /** From the shoulder straight towards the wave until there is water. Too far away? Then at arm's length. */
  private reachWall(out: THREE.Vector3, chest: THREE.Vector3) {
    const { rider: p, spot, sea } = this;
    const { size } = tuning.people;
    const { arm, armDown, armBack } = tuning.pose;
    const along = this.tmp2.set(this.right.x, 0, this.right.z).normalize().addScaledVector(this.fwd, -armBack);
    along.y = -armDown;
    for (let reach = 0.2; reach <= arm; reach += 0.04) {
      out.copy(chest).addScaledVector(along, reach);
      if (sea.surface(spot.x + out.x * size, p.z + out.z * size) > spot.y + out.y * size) return;
    }
  }

  /** Waiting: astride the board, legs in the water, hands on the thighs, eyes on the horizon. */
  private sitting(out: Pose) {
    const j = out.at;
    const sway = Math.sin(this.time * 1.7) * 0.02;
    const look = Math.sin(this.time * 0.31 + this.seed) * 0.35;
    this.onDeck(j.hip, -0.26, DECK + 0.1, 0);
    this.onDeck(j.chest, -0.17 + sway, DECK + 0.56, sway);
    this.onDeck(j.belly, 1, 0, 0);
    this.onDeck(j.breast, 1, 0, look * 0.4);
    this.onDeck(j.crown, 0.05, 1, sway);
    this.onDeck(j.gaze, 1, 0.02, look).normalize().lerp(OUT_TO_SEA, this.rider.sit * 0.75);
    this.onDeck(j.handL, 0.06, DECK + 0.13, -0.19);
    this.onDeck(j.handR, 0.03, DECK + 0.13, 0.19);
    this.onDeck(j.elbowL, -0.6, -0.2, -1);
    this.onDeck(j.elbowR, -0.6, -0.2, 1);
    this.onDeck(j.pointL, 0.3, -0.1, 0.1);
    this.onDeck(j.pointR, 0.3, -0.1, -0.1);
    this.onDeck(j.footL, 0.10 + sway * 3, -0.46, -0.36);
    this.onDeck(j.footR, 0.06 - sway * 3, -0.46, 0.36);
    this.onDeck(j.toeL, 1, -0.5, -0.25);
    this.onDeck(j.toeR, 1, -0.5, 0.25);
    this.onDeck(j.soleL, 0.5, 1, 0);
    this.onDeck(j.soleR, 0.5, 1, 0);
    this.onDeck(j.kneeL, 0.6, 0.5, -0.8);
    this.onDeck(j.kneeR, 0.6, 0.5, 0.8);
    j.loose.set(0.15, 0.15, 0.1);
    return out;
  }

  /** On foot: legs swinging, one arm too, the other round the board. */
  private walking(out: Pose) {
    const p = this.rider;
    const ps = tuning.pose;
    const j = out.at;
    const pace = p.speed / tuning.walk.speed;
    const effort = Math.min(1, Math.abs(pace));
    const lean = ps.runLean * pace;
    const swing = Math.sin(this.stride) * effort; // + = left foot in front
    const idle = Math.sin(this.time * 0.9) * (1 - effort); // shift your weight
    const bounce = Math.abs(Math.cos(this.stride)) * 0.05 * effort;
    this.at(j.hip, 0, GROUND + 0.925 - 0.05 * effort + bounce, idle * 0.02);
    this.at(j.chest, 0.02 + lean, 0.46, -idle * 0.02, j.hip);
    this.at(j.belly, 1, 0, swing * 0.16);
    this.at(j.breast, 1, 0, -swing * 0.22);
    this.at(j.crown, 0.03, 1, 0);
    this.at(j.gaze, 1, -0.06, idle * 0.25);
    this.foot(j.footL, j.toeL, j.soleL, this.stride, -1, effort);
    this.foot(j.footR, j.toeR, j.soleR, this.stride + Math.PI, 1, effort);
    this.at(j.kneeL, 1, 0, -0.12);
    this.at(j.kneeR, 1, 0, 0.12);

    this.at(j.handL, 0.10 - swing * 0.30 + 0.12 * effort, -0.47 + Math.abs(swing) * 0.08 + effort * 0.17, -0.27, j.chest);
    this.at(j.elbowL, -1, -0.2, -0.35);
    this.at(j.pointL, 0.1, 0, 0);
    // The other arm goes round the outside of the board, fingers under the rail.
    this.at(j.handR, 0.06, -0.50, 0.37, j.chest);
    this.at(j.elbowR, -0.7, 0, 1);
    this.at(j.pointR, 0, -0.4, -0.3);
    j.loose.set(0.25, 0.45, 0.04 + 0.06 * effort);
    if (p.drinking) this.drink(j, p.drinking);
    if (p.volley && p.volley.free > 0.01) this.volley(j, p.volley);
    if (p.toss && p.toss.on > 0.01) this.throwing(j, p.toss);
    if (p.yoga && p.yoga.on > 0.01) this.yoga(j, p.yoga);
    if (p.chess && p.chess.on > 0.01) this.atTheBoard(j, p.chess);
    return out;
  }

  /** One foot of a walk: forward through the air, heel up behind, and back along the ground. */
  private foot(place: THREE.Vector3, toe: THREE.Vector3, sole: THREE.Vector3, phase: number, side: number, effort: number) {
    const ps = tuning.pose;
    const lift = Math.max(0, Math.cos(phase + 0.45)) * effort;
    const push = Math.max(0, Math.cos(phase + 1.1)) * effort; // pushing off: the heel comes up first
    const land = Math.max(0, Math.sin(phase - 0.25)) * effort * 0.35; // and lands first
    this.at(place, Math.sin(phase) * ps.stride * effort + 0.02, GROUND + lift * ps.kneeLift, side * lerp(0.13, 0.08, effort));
    this.at(toe, 1, land - push * 1.3, side * 0.16);
    this.at(sole, push * 1.3 - land, 1, 0);
  }

  /** On the mat. The yogi knows where everything goes, facing +Z with left at +X. Here we only turn that to where you face. */
  private yoga(j: Pose['at'], { on }: Yoga) {
    const { tmp } = this;
    const { at } = this.yogi.pose;
    const t = smoothstep(0, 1, on);
    for (const part of Object.keys(at) as PoseName[]) {
      const { x, y, z } = at[part];
      if (part === 'loose') tmp.copy(at.loose);
      else if (PLACES.has(part)) this.at(tmp, z, MAT + y, -x);
      else this.at(tmp, z, y, -x);
      j[part].lerp(tmp, t);
    }
  }

  /** Lift the shake, and lean back for the last of it. */
  private drink(j: Pose['at'], t: number) {
    j.chest.addScaledVector(this.fwd, -0.05 * t);
    this.at(this.tmp, 0.19, -0.05, -0.15, j.chest);
    j.handL.lerp(this.tmp, t);
    j.elbowL.lerp(this.at(this.tmp, 0, -1, -0.6), t);
    j.pointL.lerp(this.at(this.tmp, 0.7, 0.1, 0.6), t);
    j.gaze.addScaledVector(WORLD_UP, 0.18 * t);
    j.loose.x = lerp(j.loose.x, 0.5, t);
  }

  /** `t` from 0, under our feet, to 1, on its side under our arm. */
  private carryBoard(t: number) {
    const { fwd, right } = this;
    // Deck against the hip, nose forwards and a little up.
    const nose = this.tmp.copy(fwd).addScaledVector(WORLD_UP, 0.08).normalize();
    const side = this.tmp2.crossVectors(right, nose).normalize();
    this.turn.setFromRotationMatrix(this.basis.makeBasis(side, right, nose));
    this.boardTurn.slerp(this.turn, t);
    this.boardAt.lerp(this.at(this.tmp, 0.08, 0.02, 0.19, this.walkingPose.at.hip), t);
    const yoga = this.rider.yoga?.on ?? 0;
    const down = smoothstep(0, 1, Math.max(yoga, this.rider.volley?.free ?? 0, this.rider.toss?.on ?? 0, this.rider.chess?.on ?? 0));
    if (down === 0) return;
    // Playing ball: it lies on the sand beside us. Yoga: next to the mats. Throwing and chess: behind us.
    this.left.crossVectors(WORLD_UP, fwd);
    this.boardTurn.slerp(this.turn.setFromRotationMatrix(this.basis.makeBasis(this.left, WORLD_UP, fwd)), down);
    const { toss, chess } = this.rider;
    const behind = toss && toss.on > 0 ? toss : chess && chess.on > 0 ? chess : null;
    if (behind) this.at(this.tmp, -0.75, 0.07 + behind.rise / tuning.people.size, 1.85);
    else if (yoga > 0) this.at(this.tmp, 0.2, 0.07, 3.1);
    else this.at(this.tmp, -0.5, 0.07, 1.35);
    this.boardAt.lerp(this.tmp, down);
  }

  /** Hands to where the ball is going to be, knees and hips along with them, and a push when it is there. */
  private volley(j: Pose['at'], v: Volley) {
    const { tmp } = this;
    const { right, up, front } = REACH[v.key];
    const { free, hit, cheer } = v;
    const low = v.key === 'down' ? 1 : 0;
    const out = free * Math.max(v.reach, hit);
    // Ready: feet apart, knees bent, hands in front.
    this.at(tmp, 0.1, GROUND, -0.17);
    j.footL.lerp(tmp, free);
    this.at(tmp, -0.1, GROUND, 0.17);
    j.footR.lerp(tmp, free);
    const side = right * 0.35 * out;
    const deep = free * (0.05 + out * (low ? 0.24 : 0.06) - hit * (low ? 0.1 : 0.12)) * (1 - cheer);
    j.hip.addScaledVector(WORLD_UP, -deep).addScaledVector(this.right, side);
    j.chest.addScaledVector(WORLD_UP, -deep).addScaledVector(this.right, side * 1.5).addScaledVector(this.fwd, 0.05 * free + 0.14 * low * out);
    // The middle of the ball, as seen from here. Both hands go behind and under it.
    const push = 0.1 * hit;
    for (const s of [-1, 1]) {
      const [hand, elbow, point] = s < 0 ? [j.handL, j.elbowL, j.pointL] : [j.handR, j.elbowR, j.pointR];
      this.at(tmp, 0.3, 1.12 - deep, s * 0.2);
      hand.lerp(tmp, free);
      if (low) this.at(tmp, front - 0.08 + push, up - 0.14 + push * 2, right + s * 0.07);
      else this.at(tmp, front - 0.12 + push, up - 0.13 + push, right + s * 0.14);
      hand.lerp(tmp, out);
      elbow.lerp(this.at(tmp, -0.3, low ? -0.6 : -0.8, s), free);
      point.lerp(this.at(tmp, low ? 0.9 : 0.35, low ? 0.35 : 1, -s * 0.2), free);
      // Won: both arms up, and jumping for joy.
      hand.lerp(this.at(tmp, 0.02, 0.62 + 0.05 * Math.sin(this.time * 13), s * 0.3, j.chest), cheer);
      point.lerp(this.at(tmp, 0, 1, s * 0.3), cheer);
    }
    this.jump(j, cheer);
    j.gaze.lerp(this.at(tmp, Math.max(0.35, v.look.front), v.look.up, v.look.right), free * (1 - cheer * 0.7));
    j.breast.addScaledVector(this.right, 0.3 * v.look.right * free);
  }

  /** Hooray. Only the body jumps: moving `spot` would take the board on the sand along. */
  private jump(j: Pose['at'], cheer: number) {
    const high = cheer * 0.25 * Math.abs(Math.sin(this.time * 7));
    for (const part of [j.hip, j.chest, j.handL, j.handR, j.footL, j.footR]) part.addScaledVector(WORLD_UP, high);
  }

  /** Pétanque and rings: hands free, and when it is your turn one foot in front and the right arm like a pendulum. */
  private throwing(j: Pose['at'], { on, ready, cheer }: Toss) {
    const { tmp } = this;
    const { hand, low, dip } = this.arm;
    // Waiting: arms hanging down.
    for (const s of [-1, 1]) {
      const [arm, elbow, point, foot] = s < 0 ? [j.handL, j.elbowL, j.pointL, j.footL] : [j.handR, j.elbowR, j.pointR, j.footR];
      arm.lerp(this.at(tmp, 0.05, GROUND + 0.88, s * 0.29), on);
      elbow.lerp(this.at(tmp, -1, 0, s * 0.35), on);
      point.lerp(this.at(tmp, 0.12, -1, 0), on);
      foot.lerp(this.at(tmp, lerp(0, s * -0.18, ready), GROUND, s * 0.11), on);
    }
    const much = on * ready * (1 - cheer);
    const deep = (0.03 + 0.08 * low) * much;
    j.hip.addScaledVector(WORLD_UP, -deep);
    j.chest.addScaledVector(WORLD_UP, -deep - 0.05 * low * much).addScaledVector(this.fwd, (0.05 + 0.15 * low) * much);
    j.handR.lerp(this.at(tmp, hand.ahead, GROUND + hand.up - dip - deep, hand.right), much);
    j.elbowR.lerp(this.at(tmp, -1, 0, 0.4), much);
    j.pointR.lerp(this.at(tmp, 0.5, -0.5 + 0.8 * hand.ahead, 0), much);
    j.handL.lerp(this.at(tmp, 0.1 + 0.2 * low, GROUND + 0.98, -0.36), much * (0.4 + 0.6 * low));
    j.gaze.lerp(this.at(tmp, 1, -0.22, 0), on * (1 - cheer));
    j.loose.y = lerp(j.loose.y, 0.6, much);
    for (const s of [-1, 1]) {
      (s < 0 ? j.handL : j.handR).lerp(this.at(tmp, 0.02, 0.62 + 0.05 * Math.sin(this.time * 13), s * 0.3, j.chest), cheer);
      (s < 0 ? j.pointL : j.pointR).lerp(this.at(tmp, 0, 1, s * 0.3), cheer);
    }
    this.jump(j, cheer);
  }

  /** On the stool, one arm on the table. The other hand moves the pieces, and shakes his in the end. */
  private atTheBoard(j: Pose['at'], { on, out, hand, table, shake, time }: Chess) {
    const { tmp } = this;
    const t = smoothstep(0, 1, on);
    const size = tuning.people.size * this.body.stretch;
    const level = table / size;
    const go = (part: PoseName, f: number, up: number, r: number) => j[part].lerp(this.at(tmp, f, up + (PLACES.has(part) ? GROUND : 0), r), t);
    go('hip', 0, 0.52, 0);
    go('chest', lerp(0.05, leanFor(hand.ahead / size), out), 1.0, 0);
    go('belly', 1, 0, 0);
    go('breast', 1, -0.1, -0.1 - 0.15 * Math.max(out, shake));
    go('crown', 0.12, 1, 0);
    go('gaze', 1, -0.75 + 0.6 * shake, 0);
    for (const s of [-1, 1]) {
      const side = s < 0 ? 'L' : 'R';
      go(`foot${side}`, 0.4, 0, s * 0.2);
      go(`toe${side}`, 1, 0, s * 0.25);
      go(`sole${side}`, 0, 1, 0);
      go(`knee${side}`, 0.6, 0.8, s * 0.25);
      go(`hand${side}`, 0.27, 0.64 + level - LEVEL, s * 0.2);
      go(`elbow${side}`, -0.5, -0.5, s);
      go(`point${side}`, 1, -0.2, -s * 0.5);
    }
    if (out > 0) {
      j.handR.lerp(this.at(tmp, hand.ahead / size - WRIST.back, GROUND + hand.up / size + WRIST.up, hand.right / size), out);
      j.pointR.lerp(this.at(tmp, 0.8, -0.65, 0), out);
      j.elbowR.lerp(this.at(tmp, -0.4, -0.3, 1), out);
      j.loose.y = lerp(j.loose.y, 0.45, out);
    }
    if (shake > 0.01) {
      j.handR.lerp(this.at(tmp, HANDSHAKE.ahead - 0.1, GROUND + level + HANDSHAKE.up + shakes(time), 0.02), shake);
      j.pointR.lerp(this.at(tmp, 1, 0.05, 0), shake);
      j.palmR.lerp(this.at(tmp, 0, 0, -1), shake);
      j.elbowR.lerp(this.at(tmp, -0.6, -1, 0.3), shake);
      j.loose.y = lerp(j.loose.y, 0.42, shake);
    }
    j.loose.z = lerp(j.loose.z, 0.12, t);
  }

  /** Flat on the board, chest up, arms reaching over in turn like front crawl. */
  private lying(out: Pose) {
    const j = out.at;
    const { effort } = this.rider;
    const roll = Math.sin(this.strokes) * 0.12 * effort;
    this.onDeck(j.hip, -0.20, DECK + 0.115, 0);
    this.onDeck(j.chest, 0.24, DECK + 0.225, 0);
    this.onDeck(j.belly, 0, -1, roll);
    this.onDeck(j.breast, 0.2, -1, roll * 2);
    this.onDeck(j.crown, -0.45, 1, 0);
    this.onDeck(j.gaze, 1, 0.05, roll);
    const kick = Math.sin(this.strokes * 2) * 0.07 * effort;
    this.onDeck(j.footL, -1.05, DECK + 0.17 + kick, -0.11);
    this.onDeck(j.footR, -1.05, DECK + 0.17 - kick, 0.11);
    for (const toe of [j.toeL, j.toeR]) this.onDeck(toe, -1, -0.12, 0);
    for (const sole of [j.soleL, j.soleR]) this.onDeck(sole, 0.12, -1, 0);
    for (const knee of [j.kneeL, j.kneeR]) this.onDeck(knee, 0, -1, 0);
    this.stroke(j.handL, j.elbowL, j.pointL, -this.strokes, -1);
    this.stroke(j.handR, j.elbowR, j.pointR, -this.strokes + Math.PI, 1);
    j.loose.set(0.1, 0.1, -0.42);
  }

  /** Each hand circles: forward over the top, elbow high, then back through the water. */
  private stroke(hand: THREE.Vector3, elbow: THREE.Vector3, point: THREE.Vector3, phase: number, side: number) {
    const { effort } = this.rider;
    const reach = Math.cos(phase);
    const high = Math.sin(phase);
    this.onDeck(hand, 0.36 + reach * lerp(0.20, 0.36, effort), DECK + 0.02 + high * lerp(0.03, 0.27, effort) - 0.05 * effort, side * (0.36 + 0.07 * high));
    this.onDeck(elbow, -0.2, 0.8, side);
    this.onDeck(point, 0.25, high > 0 ? -0.05 : -0.25 * effort, 0);
  }

  /** From lying to standing: push up with both hands, swing the feet under you, stand. */
  private popUp(stand: number) {
    const t = stand * stand * (3 - 2 * stand);
    const { pose, lyingPose } = this;
    pose.blend(lyingPose, pose, t);
    if (stand < 0.005) return;
    const push = smoothstep(0, 0.2, stand) * (1 - smoothstep(0.45, 0.75, stand));
    const j = pose.at;
    j.hip.addScaledVector(this.up, Math.sin(stand * Math.PI) * 0.13);
    j.handL.lerp(this.onDeck(this.tmp, 0.22, DECK + 0.04, -0.23), push);
    j.handR.lerp(this.onDeck(this.tmp, 0.18, DECK + 0.04, 0.23), push);
    const lift = Math.sin(t * Math.PI) * 0.1; // feet come through the air
    j.footL.addScaledVector(this.up, lift);
    j.footR.addScaledVector(this.up, lift * 0.6);
  }

  /** Wipeout: limp, limbs trailing behind, with the board spinning off on its own. */
  private tumbling() {
    const { body: b, board: brd } = this.rider;
    const { fwd, up, right, left, spine } = this;
    this.spot.set(this.rider.u, b.y + 0.25, b.z - this.rider.z);
    this.tumbleTurn.set(b.spin, b.spin * 0.35, b.spin * 0.6);
    fwd.set(0, 0, 1).applyEuler(this.tumbleTurn);
    up.set(0, 1, 0).applyEuler(this.tumbleTurn);
    spine.copy(up);
    right.set(-1, 0, 0).applyEuler(this.tumbleTurn);
    left.copy(right).negate();

    const j = this.pose.at;
    const flap = Math.sin(this.time * 9);
    const flop = Math.cos(this.time * 7);
    this.at(j.hip, 0, -0.1, 0);
    this.at(j.chest, 0.12 + flop * 0.05, 0.34, flap * 0.04);
    this.at(j.belly, 1, 0, 0);
    this.at(j.breast, 1, 0, 0.2 * flap);
    this.at(j.crown, 0.25, 1, 0.15 * flop);
    this.at(j.gaze, 1, -0.35, 0.2 * flap);
    this.at(j.handL, 0.12 + flap * 0.18, 0.18 + flop * 0.2, -0.42, j.chest);
    this.at(j.handR, 0.05 - flap * 0.2, 0.12 - flop * 0.22, 0.44, j.chest);
    this.at(j.elbowL, -1, -0.4, 0);
    this.at(j.elbowR, -1, -0.4, 0);
    j.pointL.set(0, 0, 0);
    j.pointR.set(0, 0, 0);
    this.at(j.footL, 0.1 - flop * 0.2, -0.78, -0.24 + flap * 0.1);
    this.at(j.footR, -0.12 + flop * 0.2, -0.72, 0.26 + flap * 0.1);
    this.at(j.kneeL, 1, 0, -0.4);
    this.at(j.kneeR, 1, 0, 0.4);
    for (const toe of [j.toeL, j.toeR]) this.at(toe, 0.7, -0.7, 0);
    for (const sole of [j.soleL, j.soleR]) this.at(sole, 0.7, 0.7, 0);
    j.loose.set(0.2, 0.2, 0.3);

    this.boardAt.set(brd.u - b.u, brd.y - b.y - 0.15, brd.z - b.z).divideScalar(tuning.people.size);
    this.boardTurn.setFromEuler(this.tumbleTurn.set(brd.spin, brd.spin * 0.4, 0));
  }

  private blinking(dt: number) {
    const { blinkEvery, blinkTime } = tuning.people;
    this.nextBlink -= dt;
    if (this.nextBlink < 0) this.nextBlink = blinkEvery * (0.4 + 1.2 * Math.abs(Math.sin(this.time * 91.7)));
    return this.nextBlink < blinkTime ? Math.sin((this.nextBlink / blinkTime) * Math.PI) : 0;
  }
}
