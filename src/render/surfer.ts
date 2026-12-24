import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp, damp, lerp } from '../utils/math';
import type { Grab, Player } from '../player/player';
import type { Wave } from '../wave/wave';
import { palette } from './palette';

const SCALE = 1.3; // toy proportions: bigger than life so you read well from the camera
const DEG = Math.PI / 180;
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const FACE = new THREE.Vector3(0, 0, 1); // the way a flat circle faces
/** Angle left over after removing whole turns. */
const offTurn = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

const JOINTS = [
  'hip', 'chest', 'head', 'frontShoulder', 'backShoulder', 'frontHand', 'backHand', 'frontFoot', 'backFoot',
] as const;
type Joints = Record<(typeof JOINTS)[number], THREE.Vector3>;
const makeJoints = () => Object.fromEntries(JOINTS.map((name) => [name, new THREE.Vector3()])) as Joints;

/**
 * The surfer. There are no animation files: each frame we work out where every
 * joint should be from the physics, then stretch chunky limbs between them.
 * A pose is just a list of joint positions, so blending between two is easy.
 *
 * Stance is "regular": left foot forward, chest facing the wave.
 */
export class Surfer {
  readonly group = new THREE.Group();
  /** Dark spot on the water under an airborne surfer, showing where you will land. */
  readonly shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.1, 20),
    new THREE.MeshBasicMaterial({ color: '#04384a', transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
  );
  private board: THREE.Group;
  private limbs = {
    frontThigh: limb(0.12, palette.shorts), frontShin: limb(0.095, palette.skin),
    backThigh: limb(0.12, palette.shorts), backShin: limb(0.095, palette.skin),
    torso: limb(0.21, palette.suit), neck: limb(0.1, palette.skin),
    frontUpper: limb(0.085, palette.suit), frontFore: limb(0.075, palette.skin),
    backUpper: limb(0.085, palette.suit), backFore: limb(0.075, palette.skin),
  };
  private head: THREE.Group;
  private hips = blob(0.2, palette.shorts);
  private hands = [blob(0.115, palette.skin), blob(0.115, palette.skin)];
  private feet = [blob(0.13, palette.skin), blob(0.13, palette.skin)];

  private lean = 0;
  private crouch = 0;
  private armSwing = 0;
  private time = 0;
  private twist = 0; // spin and flip still to be straightened out, radians
  private pitch = 0;
  private grab: Grab = 0; // last grab, kept while its pose fades out
  private grabbing = 0; // 0..1 how far into the grab pose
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

  constructor(
    private wave: Wave,
    private player: Player,
  ) {
    this.board = makeBoard();
    this.head = makeHead();
    this.group.add(this.board, this.head, this.hips, ...this.hands, ...this.feet, ...Object.values(this.limbs));
    this.group.scale.setScalar(SCALE);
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

    // In the air the board shows the real rotation. After landing, whatever was
    // left over swings smoothly straight instead of snapping.
    if (p.airborne) {
      this.twist = p.spin;
      this.pitch = p.flip;
    } else {
      this.twist = lerp(offTurn(this.twist), 0, damp(9, dt));
      this.pitch = lerp(offTurn(this.pitch), 0, damp(12, dt));
    }
    if (p.grab && p.airborne) this.grab = p.grab;
    this.grabbing = lerp(this.grabbing, p.grab && p.airborne ? 1 : 0, damp(14, dt));

    this.shadow.visible = p.airborne;
    if (p.airborne) this.dropShadow();

    if (p.tumbling) {
      this.poseTumbling();
      return;
    }

    const bob = Math.sin(this.time * 2.6) * 0.05 * (1 - p.stand);
    const y = p.airborne ? p.y : this.wave.surface(p.u, p.z);
    this.group.position.set(p.u, y + 0.06 + bob, p.z);
    this.aimBoard();
    this.standing(this.jointsA);
    if (this.grabbing > 0.01) this.reachForGrab(this.jointsA);
    if (p.stand < 0.995) {
      // The pop-up is simply a blend from the lying pose to the standing one.
      this.lying(this.jointsB);
      const t = p.stand * p.stand * (3 - 2 * p.stand);
      for (const name of JOINTS) this.jointsA[name].lerpVectors(this.jointsB[name], this.jointsA[name], t);
    }
    this.drawBody(this.jointsA);
  }

  /** Board axes: lie flat on the water, point along the heading, bank into the turn. */
  private aimBoard() {
    const p = this.player;
    const { fwd, up, right, left, body } = this;
    const { du, dz } = p.slope;
    if (p.airborne) up.copy(WORLD_UP);
    else up.set(-du, 1, -dz).normalize();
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

  /** Bend the standing pose towards the current grab. */
  private reachForGrab(j: Joints) {
    const g = this.grabbing;
    const move = (name: keyof Joints, f: number, u: number, r: number) => j[name].lerp(this.fromDeck(this.tmp, f, u, r), g);
    if (this.grab === 1) {
      // Nose grab: fold forward, front hand on the nose, back arm flung up behind.
      move('chest', 0.35, 0.72, 0.1);
      move('head', 0.55, 1.02, 0.1);
      move('frontShoulder', 0.5, 0.7, 0);
      move('backShoulder', 0.18, 0.8, 0);
      move('frontHand', 1.02, 0.28, 0);
      move('backHand', -0.35, 1.25, 0);
    } else if (this.grab === 2) {
      // Indy: back hand on the rail between the feet, front arm to the sky.
      move('chest', 0.02, 0.72, 0.28);
      move('head', 0.12, 1.08, 0.3);
      move('frontShoulder', 0.2, 0.76, 0.26);
      move('backShoulder', -0.16, 0.66, 0.28);
      move('backHand', -0.05, 0.14, 0.34);
      move('frontHand', 0.5, 1.35, 0.1);
    } else {
      // Superman: hold the board out front and fly behind it.
      move('hip', -0.75, 0.72, 0);
      move('chest', -0.22, 0.8, 0);
      move('head', 0.08, 1.05, 0);
      move('frontShoulder', -0.12, 0.76, -0.22);
      move('backShoulder', -0.12, 0.76, 0.22);
      move('frontHand', 0.25, 0.2, -0.3);
      move('backHand', 0.25, 0.2, 0.3);
      move('frontFoot', -1.6, 0.85, -0.2);
      move('backFoot', -1.6, 0.85, 0.2);
    }
  }

  /** Lay the shadow flat on the wave directly below. */
  private dropShadow() {
    const p = this.player;
    const { du, dz } = p.slope;
    this.shadow.position.set(p.u, this.wave.surface(p.u, p.z) + 0.12, p.z);
    this.shadow.quaternion.setFromUnitVectors(FACE, this.tmp.set(-du, 1, -dz).normalize());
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
    this.group.position.set(b.u, b.y + 0.25, b.z);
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
    const bend = (f: number, spine: number, r: number) =>
      new THREE.Vector3().addScaledVector(fwd, f).addScaledVector(body, spine).addScaledVector(right, r);
    this.bendLimb(L.frontThigh, L.frontShin, j.hip, j.frontFoot, 0.48, bend(0.35, 0, 1));
    this.bendLimb(L.backThigh, L.backShin, j.hip, j.backFoot, 0.48, bend(0.15, 0, 1));
    this.bendLimb(L.frontUpper, L.frontFore, j.frontShoulder, j.frontHand, 0.3, bend(0, -1, 0.2));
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
    const headFwd = fwd.clone().addScaledVector(headUp, -fwd.dot(headUp)).normalize();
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

const mat = (color: THREE.Color) => new THREE.MeshLambertMaterial({ color, flatShading: true });

function blob(radius: number, color: THREE.Color) {
  return new THREE.Mesh(new THREE.IcosahedronGeometry(radius, 1), mat(color));
}

/** A one-metre rod pointing up Y. `stretch` scales it to fit between two joints. */
function limb(radius: number, color: THREE.Color) {
  return new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.88, 1, 7), mat(color));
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
function makeBoard() {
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
  const slab = (shape: THREE.Shape, thickness: number, y: number, color: THREE.Color) => {
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 10 });
    geo.rotateX(Math.PI / 2); // drawn standing up in XY, now lying flat with the nose at +Z
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const nose = Math.max(0, pos.getZ(i) / half);
      pos.setY(i, pos.getY(i) + y + nose * nose * 0.22); // rocker: the nose curves up
    }
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide }));
  };
  const board = new THREE.Group();
  board.add(
    slab(outline(1, 1), 0.1, 0.1, palette.board),
    slab(outline(0.28, 0.93), 0.03, 0.125, palette.boardStripe),
  );
  for (const x of [-0.12, 0, 0.12]) {
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.22, 4), mat(palette.boardStripe));
    fin.rotation.x = Math.PI;
    fin.position.set(x, -0.08, x === 0 ? -1.1 : -0.92);
    board.add(fin);
  }
  return board;
}

/** Oversized head, looking along +Z. */
function makeHead() {
  const head = new THREE.Group();
  const hair = blob(0.285, palette.hair);
  hair.position.set(0, 0.06, -0.05);
  hair.scale.set(1.04, 0.95, 1);
  const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.3, 5), mat(palette.hair));
  tuft.position.set(0, 0.3, -0.16);
  tuft.rotation.x = -1.0;
  head.add(blob(0.27, palette.skin), hair, tuft);
  head.children[0].position.z = 0.05;
  for (const x of [-0.1, 0.1]) {
    const eye = blob(0.045, new THREE.Color('#1b1b26'));
    eye.position.set(x, 0.03, 0.29);
    head.add(eye);
  }
  return head;
}
