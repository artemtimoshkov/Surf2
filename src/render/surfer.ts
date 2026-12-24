import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp, damp, lerp } from '../utils/math';
import type { Player } from '../player/player';
import type { Wave } from '../wave/wave';
import { palette } from './palette';

const SCALE = 1.3; // toy proportions: bigger than life so you read well from the camera
const DEG = Math.PI / 180;
const WORLD_UP = new THREE.Vector3(0, 1, 0);

/**
 * The surfer. There are no animation files: each frame we work out where every
 * joint should be from the physics, then stretch chunky limbs between them.
 * That makes new poses (paddling, tricks, wipeouts) cheap to add later.
 *
 * Stance is "regular": left foot forward, chest facing the wave.
 */
export class Surfer {
  readonly group = new THREE.Group();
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

  // Reused vectors: the board's own axes.
  private fwd = new THREE.Vector3();
  private up = new THREE.Vector3();
  private right = new THREE.Vector3();
  private left = new THREE.Vector3();
  private body = new THREE.Vector3(); // which way the surfer's spine points
  private basis = new THREE.Matrix4();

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

    this.lean = lerp(this.lean, p.steer * lerp(0.35, 1, p.carve), damp(ps.leanRate, dt));
    this.armSwing = lerp(this.armSwing, this.lean, damp(ps.leanRate * 0.45, dt)); // arms lag the body
    const wantCrouch = ps.crouchSpeed * (p.speed / tuning.speed.max) + ps.crouchCarve * p.carve;
    this.crouch = lerp(this.crouch, clamp(wantCrouch, 0, 1), damp(ps.leanRate, dt));

    this.group.position.set(p.u, this.wave.surface(p.u, p.z) + 0.06, p.z);

    // --- Board axes: lie flat on the water, point along the heading, bank into the turn.
    const { du, dz } = p.slope;
    const { fwd, up, right, left, body } = this;
    up.set(-du, 1, -dz).normalize();
    fwd.set(-Math.sin(p.heading), 0, Math.cos(p.heading));
    fwd.addScaledVector(up, -fwd.dot(up)).normalize();
    body.copy(up); // remember the un-banked surface direction
    up.applyAxisAngle(fwd, this.lean * ps.boardBankDeg * DEG);
    left.crossVectors(up, fwd);
    right.copy(left).negate();
    this.basis.makeBasis(left, up, fwd);
    this.board.quaternion.setFromRotationMatrix(this.basis);
    this.board.position.copy(up).multiplyScalar(Math.abs(this.lean) * 0.08);

    // --- Spine: between "square to the face" and "upright", tipped into the turn.
    body.lerp(WORLD_UP, ps.upright).normalize().applyAxisAngle(fwd, this.lean * ps.bodyLean);

    // --- Joints, as offsets from the board's centre: (forward, up the spine, towards the wave).
    const at = (f: number, spine: number, r: number, from?: THREE.Vector3) => {
      const v = from ? from.clone() : new THREE.Vector3();
      return v.addScaledVector(fwd, f).addScaledVector(body, spine).addScaledVector(right, r);
    };
    const c = this.crouch;
    const deck = up.clone().multiplyScalar(0.14);
    const frontFoot = deck.clone().addScaledVector(fwd, 0.42);
    const backFoot = deck.clone().addScaledVector(fwd, -0.48);
    const hip = at(-0.08, lerp(0.88, 0.5, c), -0.12 * c);
    const chest = at(0.1 + 0.12 * c, lerp(0.5, 0.4, c), 0.1 + 0.22 * c, hip);
    const frontShoulder = at(0.2, 0.02, -0.02, chest);
    const backShoulder = at(-0.2, 0.02, -0.02, chest);

    // Arms out for balance. They swing with the carve and jiggle with speed.
    const jiggle = Math.sin(this.time * 11) * 0.03 * (p.speed / tuning.speed.max) + Math.sin(this.time * 23) * 0.12 * p.foam;
    const swing = this.armSwing;
    const frontHand = at(0.5, 0.02 + swing * 0.28 + jiggle, 0.2 + Math.abs(swing) * 0.12, frontShoulder);
    const backHand = at(-0.45, 0.22 - swing * 0.32 - jiggle, 0.02 + swing * 0.2, backShoulder);

    const L = this.limbs;
    this.bendLimb(L.frontThigh, L.frontShin, hip, frontFoot, 0.48, at(0.35, 0, 1));
    this.bendLimb(L.backThigh, L.backShin, hip, backFoot, 0.48, at(0.15, 0, 1));
    stretch(L.torso, hip, chest);
    this.bendLimb(L.frontUpper, L.frontFore, frontShoulder, frontHand, 0.3, at(0, -1, 0.2));
    this.bendLimb(L.backUpper, L.backFore, backShoulder, backHand, 0.3, at(0, -1, 0.2));

    this.hips.position.copy(hip);
    this.hands[0].position.copy(frontHand);
    this.hands[1].position.copy(backHand);
    this.feet[0].position.copy(frontFoot);
    this.feet[1].position.copy(backFoot);

    // Head looks where the board is going and stays fairly level.
    this.head.position.copy(at(0.06, 0.38, 0.02, chest));
    stretch(L.neck, chest, this.head.position);
    const headUp = body.clone().lerp(WORLD_UP, 0.5).normalize();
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
