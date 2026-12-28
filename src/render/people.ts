import * as THREE from 'three';
import { tuning } from '../tuning';
import { hash } from '../utils/math';
import { chatters, type PropRow, shacks, sitters, sunbathers } from '../wave/beach';
import { groundAt } from '../wave/ground';
import { bodies, Bodies, type Body, Person, type Who } from './bodies';
import { makeTowels, repaint } from './boards';
import { makeCup } from './shacks';
import { Pose, type PoseName, Skeleton } from './skeleton';

const list = (...colors: string[]) => colors.map((c) => new THREE.Color(c));
const GUESTS: Who[] = ['zoe', 'sam', 'ines', 'ravi', 'kai', 'rosa'];
const CLOTHES = list('#e8502e', '#1f8fb0', '#e9b13a', '#2f9e6b', '#8a63c9', '#e2608f', '#f4ead6', '#126782');
const TOWELS = list('#e4573d', '#2a86a8', '#f1c550', '#fff3dc', '#5fb59a', '#d96a94', '#33507a');
const TOWARDS_SEA = -Math.PI / 2;
const SAND = 0.1; // things from beach.ts stand this deep in the sand
const FLOOR = 0.25; // of the shack, above the ground
const VENDOR = -1.0; // metres from the middle of the shack towards the counter
const SHAKES = 0.3; // size of the drink in somebody's hand

// ---------------------------------------------------------------- poses

type Places = Partial<Record<PoseName, [number, number, number]>>;

/** Standing at ease, facing +Z. The other poses say only what is different. */
const AT_EASE: Required<Places> = {
  hip: [0.02, 0.925, 0], chest: [0, 1.40, -0.01], belly: [0.05, 0, 1], breast: [0, 0, 1], gaze: [0, 0, 1], crown: [0, 1, 0],
  handL: [0.33, 0.92, 0.06], handR: [-0.32, 0.91, 0.08], elbowL: [0.5, 0, -1], elbowR: [-0.5, 0, -1],
  footL: [0.16, 0, 0.06], footR: [-0.12, 0, -0.04], kneeL: [0.25, 0, 1], kneeR: [-0.15, 0, 1],
  toeL: [0.35, 0, 1], toeR: [-0.2, 0, 1], soleL: [0, 1, 0], soleR: [0, 1, 0], pointL: [0, 0, 0], pointR: [0, 0, 0], loose: [0.15, 0.15, 0.03],
};

const LYING: Places = {
  hip: [0, 0.15, 0], chest: [0, 0.19, -0.47], belly: [0, 1, 0], breast: [0, 1, 0.1], gaze: [0.05, 1, 0.45], crown: [0, 0.35, -1],
  footL: [0.14, 0.09, 0.86], footR: [-0.16, 0.035, 0.44], toeL: [0.35, 0.9, 0.35], toeR: [-0.1, 0, 1], soleL: [0, 0.3, -1], soleR: [0, 1, 0],
  kneeL: [0.3, 1, 0], kneeR: [-0.15, 1, 0.2],
};

const POSES = {
  /** On your back, hands behind the head, one knee up. */
  sunning: {
    ...LYING, handL: [0.13, 0.19, -0.74], handR: [-0.13, 0.19, -0.74], elbowL: [1, 0.25, -0.2], elbowR: [-1, 0.25, -0.2], pointL: [-1, -0.2, -0.3], pointR: [1, -0.2, -0.3], loose: [0.2, 0.2, 0.05],
  },
  /** On your back, arms wide. */
  dozing: {
    ...LYING, handL: [0.42, 0.07, -0.08], handR: [-0.38, 0.09, 0.0], elbowL: [1, 0.3, 0], elbowR: [-1, 0.3, 0], gaze: [-0.35, 1, 0.3],
    footR: [-0.17, 0.09, 0.86], toeR: [-0.4, 0.9, 0.35], soleR: [0, 0.3, -1], loose: [0.25, 0.25, 0],
  },
  /** Leaning back on both hands, looking at the waves. */
  leaning: {
    hip: [0, 0.12, 0], chest: [0.01, 0.55, -0.17], belly: [0, 0.2, 1], breast: [0.05, 0.3, 1], gaze: [0.1, -0.02, 1], crown: [0, 1, -0.05],
    handL: [0.30, 0.045, -0.40], handR: [-0.29, 0.045, -0.42], elbowL: [0.4, 0, -1], elbowR: [-0.4, 0, -1], pointL: [0.5, -0.25, -0.8], pointR: [-0.5, -0.25, -0.8],
    footL: [0.17, 0, 0.66], footR: [-0.16, 0, 0.52], kneeL: [0.15, 1, 0.2], kneeR: [-0.1, 1, 0.2], toeL: [0.2, 0.15, 1], toeR: [-0.15, 0, 1], soleL: [0, 1, -0.15], loose: [0, 0, 0.12],
  },
  /** Arms round the knees. */
  watching: {
    hip: [0, 0.12, 0], chest: [0, 0.575, 0.06], belly: [0, 0, 1], breast: [0, -0.1, 1], gaze: [-0.15, 0, 1], crown: [0, 1, 0.1],
    handL: [-0.02, 0.37, 0.52], handR: [0.05, 0.33, 0.50], elbowL: [1, -0.4, 0], elbowR: [-1, -0.4, 0], pointL: [-1, -0.1, -0.1], pointR: [1, 0, -0.1],
    footL: [0.12, 0, 0.47], footR: [-0.12, 0, 0.51], kneeL: [0.1, 1, 0], kneeR: [-0.1, 1, 0], loose: [0.4, 0.4, 0.3],
  },
  /** Telling a story with one hand, the other on the hip. */
  telling: {
    hip: [-0.05, 0.92, 0], chest: [0, 1.39, 0], breast: [0.12, 0, 1], gaze: [0, 0.02, 1], crown: [0.08, 1, 0],
    handL: [0.31, 1.13, 0.31], elbowL: [0.5, -1, -0.5], pointL: [0.35, 0.3, 0.8], handR: [-0.21, 0.98, 0.02], elbowR: [-1, 0, -0.7], pointR: [0.6, -0.4, 0.8],
    footL: [0.20, 0, 0.10], footR: [-0.12, 0, -0.03], loose: [0.05, 0.3, 0.02],
  },
  /** Listening, with a shake in the left hand. */
  sipping: {
    hip: [0.05, 0.92, 0], chest: [0.01, 1.39, -0.02], breast: [-0.1, 0, 1], gaze: [0, 0, 1], crown: [-0.06, 1, 0.03],
    handL: [0.17, 1.14, 0.30], elbowL: [0.9, -1, -0.5], pointL: [-0.5, 0.15, 0.6], handR: [-0.31, 0.92, 0.10],
    footL: [0.12, 0, -0.02], footR: [-0.19, 0, 0.10], loose: [0.55, 0.2, 0.04],
  },
  /** Behind the counter: what will it be? */
  serving: {
    hip: [0, 0.92, -0.02], chest: [0, 1.38, 0.05], gaze: [0.05, -0.03, 1], crown: [0.07, 1, 0.02],
    handL: [0.34, 1.0, 0.36], handR: [-0.24, 1.27, 0.36], elbowL: [1, -0.4, -0.5], elbowR: [-0.7, -1, -0.4], pointL: [0, -0.3, 1], pointR: [-0.2, 0.8, 0.3], loose: [0.1, 0.05, 0.05],
  },
} satisfies Record<string, Places>;
type PoseKind = keyof typeof POSES;
const KINDS = Object.keys(POSES) as PoseKind[];

/** Everybody in every pose, worked out once. */
function strike(who: Who[], out: Bodies) {
  const upright = new THREE.Matrix4();
  const pose = new Pose();
  who.forEach((name, i) => {
    const skeleton = new Skeleton(bodies[name].joints);
    KINDS.forEach((kind, k) => {
      const places: Required<Places> = { ...AT_EASE, ...POSES[kind] };
      for (const [part, place] of Object.entries(places)) pose.at[part as PoseName].set(...place);
      skeleton.solve(pose);
      skeleton.write(out.bones, out.offset(i * KINDS.length + k), upright);
    });
  });
  out.moved();
}

// ---------------------------------------------------------------- the beach

/** One kind of spot on the beach, and who may be there. They hop to the front once you have passed them, like `ShoreRow`. */
interface Spots { row: PropRow; count: number; wobble: number; each: number; first: number; people: Person[] }

/**
 * People chilling on the beach. Where they are is decided in beach.ts. They have fixed poses and breathe by
 * themselves on the graphics chip, so they cost next to nothing. One more runs the shack.
 */
export class People {
  readonly group = new THREE.Group();
  private people: Person[] = [];
  private spots: Spots[] = [];
  private bodies: Bodies;
  private cast: Who[] = [...GUESTS, 'moana'];
  private vendors: Person[] = [];
  private towels: THREE.InstancedMesh;
  private cups: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private palm = new THREE.Vector3();
  private onSlope = new THREE.Matrix4();
  private side = new THREE.Vector3();
  private ahead = new THREE.Vector3();

  constructor() {
    this.spots.push(this.spot(sunbathers, 38, 0.4, 1), this.spot(sitters, 18, 0.5, 1), this.spot(chatters, 6, 3, 2));
    for (let i = 0; i < 2; i++) this.vendors.push(this.join('moana', 'serving'));
    this.bodies = new Bodies(this.people, this.cast.map((who) => bodies[who]), this.cast.length * KINDS.length);
    strike(this.cast, this.bodies);
    this.towels = makeTowels(this.spots[0].count + this.spots[1].count);
    this.cups = new THREE.InstancedMesh(makeCup(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), this.spots[2].count);
    this.cups.frustumCulled = false;
    this.cups.castShadow = true;
    const holder = new Skeleton(bodies.sam.joints);
    const pose = new Pose();
    for (const [part, place] of Object.entries({ ...AT_EASE, ...POSES.sipping })) pose.at[part as PoseName].set(...(place as [number, number, number]));
    holder.solve(pose);
    holder.palm(this.palm, 0);
    this.group.add(this.bodies.group, this.towels, this.cups);
  }

  update(shore: number, time: number, camera: THREE.Camera) {
    this.group.position.x = shore;
    const { z } = camera.position;
    this.spots.forEach((spots, kind) => {
      const first = Math.floor((z - (spots.count * spots.row.gap) / 2) / spots.row.gap);
      if (first === spots.first) return;
      spots.first = first;
      for (let i = 0; i < spots.count; i++) this.fill(spots, kind, first + i, i);
      for (const props of [this.towels, this.cups]) props.instanceMatrix.needsUpdate = true;
    });
    this.serve(z, time);
    // Camera far up the coast? Then so are they: positions are measured from the shore's own z = 0.
    this.bodies.update(camera, this.group.position);
  }

  /** Decide who is at a place, how they lie or stand, and what they wear. The same every time you come by. */
  private fill(spots: Spots, kind: number, id: number, i: number) {
    const { row, wobble, each } = spots;
    const prop = row.at(id);
    const yaw = TOWARDS_SEA + Math.sin(id * 7.7) * wobble;
    const ground = groundAt(tuning.coast.shore + prop.inland, prop.z);
    for (let k = 0; k < each; k++) {
      const person = spots.people[i * each + k];
      person.visible = prop.scale > 0;
      if (!person.visible) continue;
      const chance = hash(id * 3.3 + kind * 17 + k * 0.7);
      // Friends are never twins.
      const who = (Math.floor(hash(id * 9.1 + kind * 5) * GUESTS.length) + k * (1 + Math.floor(chance * (GUESTS.length - 1)))) % GUESTS.length;
      const poses: PoseKind[] = [['sunning', 'dozing'], ['leaning', 'watching'], ['telling', 'sipping']][kind] as PoseKind[];
      this.dress(person, GUESTS[who], poses[each > 1 ? k : Math.floor(chance * 2)], id + k * 0.37);
      const side = k * 2 - 1; // the two of them stand face to face
      const apart = each > 1 ? 0.9 : 0;
      person.place.set(prop.inland + Math.cos(yaw) * side * apart, ground + (kind < 2 ? 0.08 : 0), prop.z - Math.sin(yaw) * side * apart);
      person.yaw = each > 1 ? yaw - (side * Math.PI) / 2 : yaw;
      if (kind < 2) slopeAt(person.slope, tuning.coast.shore + prop.inland, prop.z);
      else person.slope.set(0, 0);
    }
    if (kind < 2) this.spread(kind * this.spots[0].count + i, spots.people[i], id, kind === 1);
    else this.handOver(i, spots.people[i * each + 1]);
  }

  private dress(person: Person, who: Who, kind: PoseKind, seed: number) {
    const body: Body = bodies[who];
    person.body = body;
    person.row = this.cast.indexOf(who) * KINDS.length + KINDS.indexOf(kind);
    person.size = tuning.people.size * body.stretch;
    person.sway = kind === 'telling' || kind === 'sipping' ? 1 : 0.25;
    person.phase = seed * 3.1;
    person.dyes[0].copy(pickBy(CLOTHES, seed * 6.7));
    person.dyes[1].copy(pickBy(CLOTHES, seed * 2.3));
  }

  /** A towel under somebody. */
  private spread(i: number, person: Person, id: number, across: boolean) {
    const d = this.dummy;
    const { size } = tuning.people;
    d.position.copy(person.place);
    d.position.y -= 0.02;
    d.rotation.set(0, person.yaw, 0);
    d.scale.set(size, size, size).multiplyScalar(person.visible ? 1 : 0);
    d.translateZ(across ? 0.25 * size : 0.02 * size);
    d.updateMatrix();
    // It lies flat on the sand, however steep that is here: every step sideways also goes up a little.
    this.onSlope.makeBasis(this.side.set(1, person.slope.x, 0), THREE.Object3D.DEFAULT_UP, this.ahead.set(0, person.slope.y, 1));
    d.matrix.setPosition(d.position.sub(person.place));
    this.towels.setMatrixAt(i, d.matrix.premultiply(this.onSlope.setPosition(person.place)));
    repaint(this.towels, i, pickBy(TOWELS, id * 4.7), pickBy(TOWELS, id * 8.3 + 1));
  }

  /** A Magic Shake for the one who listens. */
  private handOver(i: number, person: Person) {
    const d = this.dummy;
    d.position.copy(this.palm).multiplyScalar(person.size).applyAxisAngle(THREE.Object3D.DEFAULT_UP, person.yaw).add(person.place);
    d.position.y -= 0.3 * SHAKES * person.size;
    d.rotation.set(0, person.yaw, 0);
    d.scale.setScalar(person.visible ? SHAKES * tuning.people.size : 0);
    d.updateMatrix();
    this.cups.setMatrixAt(i, d.matrix);
  }

  /** The shack always has somebody behind the counter. */
  private serve(z: number, time: number) {
    const first = Math.floor(z / shacks.gap);
    this.vendors.forEach((vendor, i) => {
      const shack = shacks.at(first + i);
      vendor.place.set(shack.inland + VENDOR, groundAt(tuning.coast.shore + shack.inland, shack.z) - SAND + FLOOR, shack.z + 0.35);
      vendor.yaw = TOWARDS_SEA + Math.sin(time * 0.4 + i) * 0.12;
    });
  }

  private join(who: Who, kind: PoseKind) {
    const person = new Person(bodies[who]);
    this.dress(person, who, kind, this.people.length);
    if (who === 'moana') bodies.moana.dyes.forEach((dye, i) => person.dyes[i].copy(dye));
    this.people.push(person);
    return person;
  }

  private spot(row: PropRow, count: number, wobble: number, each: number): Spots {
    return { row, count, wobble, each, first: NaN, people: Array.from({ length: count * each }, () => this.join('sam', 'leaning')) };
  }
}

/** How steep the sand is under a towel. */
function slopeAt(out: THREE.Vector2, x: number, z: number) {
  const reach = 1.2;
  out.set(groundAt(x + reach, z) - groundAt(x - reach, z), groundAt(x, z + reach) - groundAt(x, z - reach)).divideScalar(2 * reach);
}

const pickBy = (colors: THREE.Color[], seed: number) => colors[Math.floor(hash(seed) * colors.length)];
