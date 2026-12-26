import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp, damp, lerp, smoothstep } from '../utils/math';
import type { Rider } from '../player/rider';
import type { Sea } from '../wave/sea';
import { palette } from './palette';
import { makeCup } from './shacks';

const SCALE = 1.3; // toy proportions: bigger than life so you read well from the camera
const DEG = Math.PI / 180;
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const OUT_TO_SEA = new THREE.Vector3(-1, 0, 0.35);
const FACE = new THREE.Vector3(0, 0, 1); // the way a flat circle faces
/** Angle left over after removing whole turns. */
const offTurn = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

const JOINTS = [
  'hip', 'chest', 'head', 'frontShoulder', 'backShoulder', 'frontHand', 'backHand', 'frontFoot', 'backFoot',
] as const;
type Joints = Record<(typeof JOINTS)[number], THREE.Vector3>;
const makeJoints = () => Object.fromEntries(JOINTS.map((name) => [name, new THREE.Vector3()])) as Joints;

/** What somebody is wearing. */
export interface Look { suit: THREE.Color; shorts: THREE.Color; skin: THREE.Color; hair: THREE.Color; board: THREE.Color; stripe: THREE.Color }
const YOU: Look = { suit: palette.suit, shorts: palette.shorts, skin: palette.skin, hair: palette.hair, board: palette.board, stripe: palette.boardStripe };

/**
 * A surfer: you, or anybody else (see crowd.ts). There are no animation files: each frame we work out where every
 * joint should be from the physics, then stretch chunky limbs between them.
 * A pose is just a list of joint positions, so blending between two is easy.
 *
 * Stance is "regular": left foot forward, chest facing the wave.
 */
export class Surfer {
  readonly group = new THREE.Group();
  /** Dark spot under an airborne surfer, showing where you will land. On the sand it is a soft little shadow. */
  readonly shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.1, 20),
    new THREE.MeshBasicMaterial({ color: '#04384a', transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
  );
  private board: THREE.Group;
  private limbs: Record<'frontThigh' | 'frontShin' | 'backThigh' | 'backShin' | 'torso' | 'neck' | 'frontUpper' | 'frontFore' | 'backUpper' | 'backFore', THREE.Mesh>;
  private head: THREE.Group;
  private cup?: THREE.Mesh;
  private hips: THREE.Mesh;
  private hands: THREE.Mesh[];
  private feet: THREE.Mesh[];

  private lean = 0;
  private crouch = 0;
  private armSwing = 0;
  private time = 0;
  private twist = 0; // spin and flip still to be straightened out, radians
  private pitch = 0;
  private squash = 0; // + = squashed flat, - = stretched tall
  private squashRate = 0;
  private strokes = 0; // paddling cycle, radians

  // Reused vectors: the board's own axes.
  private fwd = new THREE.Vector3();
  private up = new THREE.Vector3();
  private right = new THREE.Vector3();
  private left = new THREE.Vector3();
  private body = new THREE.Vector3(); // which way the surfer's spine points
  private basis = new THREE.Matrix4();
  private tumbleTurn = new THREE.Euler();
  private tmp = new THREE.Vector3();
  private jointsA = makeJoints();
  private jointsB = makeJoints();
  private jointsC = makeJoints();
  private jointsW = makeJoints();
  private stride = 0; // walking cycle, radians
  private carryTurn = new THREE.Quaternion();
  private carryBasis = new THREE.Matrix4();

  constructor(
    private sea: Sea,
    private player: Rider,
    look: Look = YOU,
  ) {
    const { suit, shorts, skin } = look;
    this.limbs = {
      frontThigh: limb(0.12, shorts), frontShin: limb(0.095, skin),
      backThigh: limb(0.12, shorts), backShin: limb(0.095, skin),
      torso: limb(0.21, suit), neck: limb(0.1, skin),
      frontUpper: limb(0.085, suit), frontFore: limb(0.075, skin),
      backUpper: limb(0.085, suit), backFore: limb(0.075, skin),
    };
    this.hips = blob(0.2, shorts);
    this.hands = [blob(0.115, skin), blob(0.115, skin)];
    this.feet = [blob(0.13, skin), blob(0.13, skin)];
    if (player.drinking !== undefined) {
      this.cup = new THREE.Mesh(makeCup(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
      this.cup.scale.setScalar(0.42);
      this.cup.visible = false;
      this.group.add(this.cup);
    }
    this.board = makeBoard(look);
    this.head = makeHead(look);
    this.group.add(this.board, this.head, this.hips, ...this.hands, ...this.feet, ...Object.values(this.limbs));
    this.group.scale.setScalar(SCALE);
    this.shadow.renderOrder = 2; // on top of the water
  }

  update(dt: number) {
    const p = this.player;
    const ps = tuning.pose;
    this.time += dt;

    this.lean = lerp(this.lean, p.steer * lerp(0.35, 1, p.carve) * p.stand, damp(ps.leanRate, dt));
    this.armSwing = lerp(this.armSwing, this.lean, damp(ps.leanRate * 0.45, dt)); // arms lag the body
    const tuck = p.airborne || p.inBarrel ? ps.tuck : 0;
    const wantCrouch = ps.crouchSpeed * (p.speed / tuning.speed.max) + ps.crouchCarve * p.carve + p.absorb + tuck;
    this.crouch = lerp(this.crouch, clamp(wantCrouch, 0, 1), damp(ps.leanRate, dt));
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
      const nose = (p.diving ? 1 : -1) * 4 * p.under * (1 - p.under) * tuning.pose.divePitch;
      this.pitch = lerp(offTurn(this.pitch), nose, damp(12, dt));
    }

    // Squash and stretch: a spring that `absorb` keeps pushing down.
    const step = Math.min(dt, 1 / 30); // a long frame would make the spring explode
    this.squashRate += ((p.absorb - this.squash) * ps.squashSpring - this.squashRate * ps.squashDamping) * step;
    this.squash += this.squashRate * step;
    const flat = p.tumbling ? 0 : clamp(this.squash, -1, 1) * ps.squash;
    this.group.scale.set(SCALE * (1 + flat * 0.5), SCALE * (1 - flat), SCALE * (1 + flat * 0.5));

    this.shadow.visible = p.airborne || (p.afoot > 0.5 && !p.isWet);
    if (this.shadow.visible) this.dropShadow();

    if (p.tumbling) {
      this.poseTumbling();
      return;
    }

    const bob = Math.sin(this.time * 2.6) * 0.05 * (1 - p.stand);
    const y = p.airborne || p.under > 0 ? p.y : lerp(this.sea.surface(p.u, p.z), p.y, smoothstep(0, 1, p.afoot));
    this.group.position.set(p.u, y + 0.06 + bob * (1 - p.afoot), p.z);
    this.aimBoard();
    this.standing(this.jointsA);
    if (p.stand < 0.995) {
      // The pop-up is simply a blend from the lying pose to the standing one.
      this.lying(this.jointsB);
      if (p.sit > 0.005) {
        this.sitting(this.jointsC);
        for (const name of JOINTS) this.jointsB[name].lerp(this.jointsC[name], p.sit);
      }
      const t = p.stand * p.stand * (3 - 2 * p.stand);
      for (const name of JOINTS) this.jointsA[name].lerpVectors(this.jointsB[name], this.jointsA[name], t);
    }
    if (p.afoot > 0) {
      // Stepping off is one more blend, and the board goes along with it.
      const t = smoothstep(0, 1, p.afoot);
      this.walking(this.jointsW);
      for (const name of JOINTS) this.jointsA[name].lerp(this.jointsW[name], t);
      this.carryBoard(t);
    }
    this.drawBody(this.jointsA);
    if (this.cup) {
      this.cup.visible = !!p.drinking;
      this.cup.position.copy(this.jointsA.frontHand).y -= 0.1;
    }
  }

  /** Board axes: lie flat on the water, point along the heading, bank into the turn. */
  private aimBoard() {
    const p = this.player;
    const { fwd, up, right, left, body } = this;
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
    body.copy(up); // remember the un-banked surface direction
    const rock = Math.sin(this.time * 13) * 0.22 * p.wobble;
    up.applyAxisAngle(fwd, this.lean * tuning.pose.boardBankDeg * DEG + rock);
    left.crossVectors(up, fwd);
    right.copy(left).negate();
    this.basis.makeBasis(left, up, fwd);
    this.board.quaternion.setFromRotationMatrix(this.basis);
    this.board.position.copy(up).multiplyScalar(Math.abs(this.lean) * 0.08);

    // Spine: between "square to the face" and "upright", tipped into the turn.
    const sway = Math.sin(this.time * 9) * 0.3 * p.wobble;
    // In the air there is no upright: the body goes round with the board.
    if (!p.airborne) body.lerp(WORLD_UP, tuning.pose.upright);
    body.normalize().applyAxisAngle(fwd, this.lean * tuning.pose.bodyLean + sway);
  }

  /** Set a point from the board's centre: (forward, up the spine, towards the wave). */
  private at(out: THREE.Vector3, f: number, spine: number, r: number, from?: THREE.Vector3) {
    if (from) out.copy(from);
    else out.set(0, 0, 0);
    return out.addScaledVector(this.fwd, f).addScaledVector(this.body, spine).addScaledVector(this.right, r);
  }

  private standing(j: Joints) {
    const p = this.player;
    const c = this.crouch;
    j.frontFoot.copy(this.up).multiplyScalar(0.14).addScaledVector(this.fwd, 0.42);
    j.backFoot.copy(this.up).multiplyScalar(0.14).addScaledVector(this.fwd, -0.48);
    this.at(j.hip, -0.08, lerp(0.88, 0.5, c), -0.12 * c);
    this.at(j.chest, 0.1 + 0.12 * c, lerp(0.5, 0.4, c), 0.1 + 0.22 * c, j.hip);
    this.at(j.head, 0.06, 0.38, 0.02, j.chest);
    this.at(j.frontShoulder, 0.2, 0.02, -0.02, j.chest);
    this.at(j.backShoulder, -0.2, 0.02, -0.02, j.chest);

    // Arms out for balance. They swing with the carve and jiggle with speed.
    const jiggle = Math.sin(this.time * 11) * 0.03 * (p.speed / tuning.speed.max);
    const swing = this.armSwing;
    this.at(j.frontHand, 0.5, 0.02 + swing * 0.28 + jiggle, 0.2 + Math.abs(swing) * 0.12, j.frontShoulder);
    this.at(j.backHand, -0.45, 0.22 - swing * 0.32 - jiggle, 0.02 + swing * 0.2, j.backShoulder);

    // In the barrel, trail a hand along the wave. Of course.
    if (p.inBarrel) this.at(j.backHand, -0.25, -0.05, 0.55, j.backShoulder);

    // Losing it: both arms windmill, half a turn apart.
    if (p.wobble > 0.01) {
      const spin = this.time * 15;
      const w = Math.min(1, p.wobble * 1.5);
      j.frontHand.lerp(this.at(this.tmp, 0.3, Math.sin(spin) * 0.5, Math.cos(spin) * 0.5, j.frontShoulder), w);
      j.backHand.lerp(this.at(this.tmp, -0.3, -Math.sin(spin) * 0.5, -Math.cos(spin) * 0.5, j.backShoulder), w);
    }
  }

  /** Like `at`, but "up" is straight off the deck instead of up the spine. */
  private fromDeck = (out: THREE.Vector3, f: number, u: number, r: number) =>
    out.set(0, 0, 0).addScaledVector(this.fwd, f).addScaledVector(this.up, u).addScaledVector(this.right, r);

  /** Lay the shadow flat on the wave or the sand directly below. */
  private dropShadow() {
    const p = this.player;
    const { du, dz } = p.slope;
    this.shadow.scale.setScalar(p.airborne ? 1 : 0.62);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = p.airborne ? 0.4 : 0.22;
    this.shadow.position.set(p.u, (p.airborne ? this.sea.surface(p.u, p.z) : p.y) + 0.12, p.z);
    this.shadow.quaternion.setFromUnitVectors(FACE, this.tmp.set(-du, 1, -dz).normalize());
  }

  /** Waiting: astride the board, legs in the water, hands on knees. */
  private sitting(j: Joints) {
    const put = this.fromDeck;
    const sway = Math.sin(this.time * 1.7) * 0.03;
    put(j.hip, -0.3, 0.3, 0);
    put(j.chest, -0.22 + sway, 0.8, sway);
    put(j.head, -0.16 + sway, 1.2, sway);
    put(j.frontShoulder, -0.2, 0.82, -0.23);
    put(j.backShoulder, -0.2, 0.82, 0.23);
    put(j.frontHand, 0.12, 0.42, -0.32);
    put(j.backHand, 0.12, 0.42, 0.32);
    put(j.frontFoot, 0.12 + sway, -0.35, -0.5);
    put(j.backFoot, 0.12 - sway, -0.35, 0.5);
  }

  /** On foot: legs swinging, one arm too, the other round the board. */
  private walking(j: Joints) {
    const p = this.player;
    const ps = tuning.pose;
    const effort = Math.min(1, Math.abs(p.speed) / tuning.walk.speed);
    const lean = ps.runLean * (p.speed / tuning.walk.speed);
    const bounce = Math.abs(Math.sin(this.stride)) * 0.06 * effort;
    this.at(j.hip, 0, 0.93 + bounce, 0);
    this.at(j.chest, lean, 0.5, 0, j.hip);
    this.at(j.head, 0.03 + lean * 0.4, 0.38, 0, j.chest);
    this.at(j.frontShoulder, 0, 0.02, -0.23, j.chest);
    this.at(j.backShoulder, 0, 0.02, 0.23, j.chest);
    const foot = (out: THREE.Vector3, phase: number, side: number) =>
      this.at(out, Math.sin(phase) * ps.stride * effort, 0.08 + Math.max(0, Math.cos(phase)) * ps.kneeLift * effort, side * 0.13);
    foot(j.frontFoot, this.stride, -1);
    foot(j.backFoot, this.stride + Math.PI, 1);
    const swing = Math.sin(this.stride + Math.PI) * 0.36 * effort;
    this.at(j.frontHand, 0.06 + swing, -0.46 + Math.abs(swing) * 0.35, -0.1, j.frontShoulder);
    if (p.drinking) {
      // Lift the shake, and lean back for the last of it.
      const t = p.drinking;
      j.chest.addScaledVector(this.fwd, -0.06 * t);
      j.frontHand.lerp(this.at(this.tmp, 0.36, -0.12, -0.06, j.head), t);
    }
    this.at(j.backHand, 0.05, -0.5, 0.26, j.backShoulder); // round the outside of the board
  }

  /** `t` from 0, under our feet, to 1, on its side under our arm. */
  private carryBoard(t: number) {
    const { board, fwd, right, left } = this;
    // Deck against the hip, nose forwards and a little up.
    const nose = this.tmp.copy(fwd).addScaledVector(WORLD_UP, 0.1).normalize();
    const side = left.crossVectors(right, nose).normalize();
    this.carryBasis.makeBasis(side, right, nose);
    board.quaternion.slerp(this.carryTurn.setFromRotationMatrix(this.carryBasis), t);
    const bounce = Math.abs(Math.sin(this.stride)) * 0.05 * Math.min(1, Math.abs(this.player.speed) / tuning.walk.speed);
    board.position.lerp(this.at(this.tmp, 0.1, 1.02 + bounce, 0.36), t);
  }

  /** Flat on the board, arms reaching over in turn like front crawl. */
  private lying(j: Joints) {
    const put = this.fromDeck;
    const effort = this.player.effort;
    put(j.hip, -0.3, 0.32, 0);
    put(j.chest, 0.22, 0.46, 0);
    put(j.head, 0.55, 0.72, 0);
    put(j.frontShoulder, 0.28, 0.44, -0.24);
    put(j.backShoulder, 0.28, 0.44, 0.24);
    const kick = Math.sin(this.strokes * 2) * 0.1 * effort;
    put(j.frontFoot, -1.15, 0.26 + kick, -0.13);
    put(j.backFoot, -1.15, 0.26 - kick, 0.13);
    // Each hand circles: forward over the top, back through the water.
    const stroke = (out: THREE.Vector3, phase: number, side: number) =>
      put(out, 0.35 + Math.cos(phase) * lerp(0.18, 0.5, effort), 0.2 + Math.sin(phase) * lerp(0.05, 0.42, effort), side * 0.46);
    stroke(j.frontHand, -this.strokes, -1);
    stroke(j.backHand, -this.strokes + Math.PI, 1);
  }

  /** Wipeout: a flailing starfish, with the board spinning off on its own. */
  private poseTumbling() {
    const { body: b, board: brd } = this.player;
    const { fwd, up, right, left, body } = this;
    this.group.position.set(this.player.u, b.y + 0.25, b.z);
    this.tumbleTurn.set(b.spin, b.spin * 0.35, b.spin * 0.6);
    fwd.set(0, 0, 1).applyEuler(this.tumbleTurn);
    up.set(0, 1, 0).applyEuler(this.tumbleTurn);
    body.copy(up);
    right.set(-1, 0, 0).applyEuler(this.tumbleTurn);
    left.copy(right).negate();

    const j = this.jointsA;
    const flap = Math.sin(this.time * 19) * 0.2;
    const flop = Math.cos(this.time * 16) * 0.2;
    this.at(j.hip, 0, -0.15, 0);
    this.at(j.chest, 0, 0.3, 0);
    this.at(j.head, 0.03, 0.68, 0);
    this.at(j.frontShoulder, 0, 0.32, -0.22);
    this.at(j.backShoulder, 0, 0.32, 0.22);
    this.at(j.frontHand, flap, 0.62 + flop, -0.66);
    this.at(j.backHand, -flap, 0.62 - flop, 0.66);
    this.at(j.frontFoot, -flop, -0.85, -0.5 + flap);
    this.at(j.backFoot, flop, -0.85, 0.5 + flap);
    this.drawBody(j);

    // The board is a child of our group, so place it relative to the body.
    this.board.position.set(brd.u - b.u, brd.y - b.y - 0.15, brd.z - b.z).divideScalar(SCALE);
    this.tumbleTurn.set(brd.spin, brd.spin * 0.4, 0);
    this.board.quaternion.setFromEuler(this.tumbleTurn);
  }

  /** Stretch the limbs between the joints. */
  private drawBody(j: Joints) {
    const L = this.limbs;
    const { fwd, right, body } = this;
    const { afoot } = this.player;
    const bend = (f: number, spine: number, r: number) =>
      new THREE.Vector3().addScaledVector(fwd, f).addScaledVector(body, spine).addScaledVector(right, r);
    this.bendLimb(L.frontThigh, L.frontShin, j.hip, j.frontFoot, 0.48, bend(lerp(0.35, 1, afoot), 0, 1 - afoot));
    this.bendLimb(L.backThigh, L.backShin, j.hip, j.backFoot, 0.48, bend(lerp(0.15, 1, afoot), 0, 1 - afoot)); // on foot, knees point forwards
    this.bendLimb(L.frontUpper, L.frontFore, j.frontShoulder, j.frontHand, 0.3, bend(-afoot, -1, 0.2));
    this.bendLimb(L.backUpper, L.backFore, j.backShoulder, j.backHand, 0.3, bend(0, -1, 0.2));
    stretch(L.torso, j.hip, j.chest);
    stretch(L.neck, j.chest, j.head);

    this.hips.position.copy(j.hip);
    this.hands[0].position.copy(j.frontHand);
    this.hands[1].position.copy(j.backHand);
    this.feet[0].position.copy(j.frontFoot);
    this.feet[1].position.copy(j.backFoot);

    // Head looks where the board is going and stays fairly level.
    this.head.position.copy(j.head);
    const headUp = body.clone();
    if (!this.player.tumbling && !this.player.airborne) headUp.lerp(WORLD_UP, 0.5).normalize();
    // Sitting, they look over their shoulder for the wave.
    const gaze = fwd.clone().lerp(OUT_TO_SEA, this.player.sit * 0.75);
    const headFwd = gaze.addScaledVector(headUp, -gaze.dot(headUp)).normalize();
    this.basis.makeBasis(new THREE.Vector3().crossVectors(headUp, headFwd), headUp, headFwd);
    this.head.quaternion.setFromRotationMatrix(this.basis);
  }

  /**
   * Two-bone limb from `a` to `b`, each bone `len` long. The middle joint pops
   * out towards `bend` by however much slack there is (Pythagoras).
   */
  private bendLimb(upper: THREE.Mesh, lower: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, len: number, bend: THREE.Vector3) {
    const along = b.clone().sub(a);
    const half = along.length() / 2;
    along.normalize();
    const out = bend.addScaledVector(along, -bend.dot(along)).normalize();
    const pop = Math.sqrt(Math.max(0, len * len - half * half));
    const joint = a.clone().lerp(b, 0.5).addScaledVector(out, pop);
    stretch(upper, a, joint);
    stretch(lower, joint, b);
  }
}

// ---------------------------------------------------------------- building blocks

/** Everybody has the same bones, so each shape is built once. The crowd relies on this to draw them all in one go. */
const shapes = new Map<string, THREE.BufferGeometry>();
function shared(name: string, build: () => THREE.BufferGeometry) {
  let geometry = shapes.get(name);
  if (!geometry) shapes.set(name, (geometry = build()));
  return geometry;
}

const mat = (color: THREE.Color) => new THREE.MeshLambertMaterial({ color, flatShading: true });

function blob(radius: number, color: THREE.Color) {
  return new THREE.Mesh(shared(`blob ${radius}`, () => new THREE.IcosahedronGeometry(radius, 1)), mat(color));
}

/** A one-metre rod pointing up Y. `stretch` scales it to fit between two joints. */
function limb(radius: number, color: THREE.Color) {
  return new THREE.Mesh(shared(`limb ${radius}`, () => new THREE.CylinderGeometry(radius, radius * 0.88, 1, 7)), mat(color));
}

const scratch = new THREE.Vector3();
function stretch(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
  scratch.copy(b).sub(a);
  const length = Math.max(0.01, scratch.length());
  mesh.position.copy(a).lerp(b, 0.5);
  mesh.quaternion.setFromUnitVectors(WORLD_UP, scratch.divideScalar(length));
  mesh.scale.set(1, length, 1);
}

/** Built pointing along +Z, deck facing +Y. */
function makeBoard(look: Look) {
  const half = 1.25;
  const outline = (widthScale: number, lengthScale: number) => {
    const w = 0.33 * widthScale;
    const l = half * lengthScale;
    const shape = new THREE.Shape();
    shape.moveTo(0, l);
    shape.bezierCurveTo(w * 1.0, l * 0.62, w * 1.25, -l * 0.1, w * 0.62, -l);
    shape.lineTo(-w * 0.62, -l);
    shape.bezierCurveTo(-w * 1.25, -l * 0.1, -w * 1.0, l * 0.62, 0, l);
    return shape;
  };
  const slab = (name: string, shape: THREE.Shape, thickness: number, y: number, color: THREE.Color) =>
    new THREE.Mesh(shared(name, () => slabShape(shape, thickness, y)), new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide }));
  const slabShape = (shape: THREE.Shape, thickness: number, y: number) => {
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 10 });
    geo.rotateX(Math.PI / 2); // drawn standing up in XY, now lying flat with the nose at +Z
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const nose = Math.max(0, pos.getZ(i) / half);
      pos.setY(i, pos.getY(i) + y + nose * nose * 0.22); // rocker: the nose curves up
    }
    geo.computeVertexNormals();
    return geo;
  };
  const board = new THREE.Group();
  board.add(
    slab('board', outline(1, 1), 0.1, 0.1, look.board),
    slab('stripe', outline(0.28, 0.93), 0.03, 0.125, look.stripe),
  );
  for (const x of [-0.12, 0, 0.12]) {
    const fin = new THREE.Mesh(shared('fin', () => new THREE.ConeGeometry(0.07, 0.22, 4)), mat(look.stripe));
    fin.rotation.x = Math.PI;
    fin.position.set(x, -0.08, x === 0 ? -1.1 : -0.92);
    board.add(fin);
  }
  return board;
}

/** Oversized head, looking along +Z. */
function makeHead(look: Look) {
  const head = new THREE.Group();
  const hair = blob(0.285, look.hair);
  hair.position.set(0, 0.06, -0.05);
  hair.scale.set(1.04, 0.95, 1);
  const tuft = new THREE.Mesh(shared('tuft', () => new THREE.ConeGeometry(0.11, 0.3, 5)), mat(look.hair));
  tuft.position.set(0, 0.3, -0.16);
  tuft.rotation.x = -1.0;
  head.add(blob(0.27, look.skin), hair, tuft);
  head.children[0].position.z = 0.05;
  for (const x of [-0.1, 0.1]) {
    const eye = blob(0.045, new THREE.Color('#1b1b26'));
    eye.position.set(x, 0.03, 0.29);
    head.add(eye);
  }
  return head;
}
