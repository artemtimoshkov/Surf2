import * as THREE from 'three';
import { tuning } from '../tuning';
import { hash } from '../utils/math';
import { type Ball, type Beachgoer, BeachLife } from '../game/beachLife';
import type { Game } from '../game/game';
import { BOARD_BESIDE, type PropRow, shacks, sitters, sunbathers, surfers } from '../wave/beach';
import { groundAt } from '../wave/ground';
import { bodies, Bodies, type Body, Person, type Who } from './bodies';
import { makeBoards, makeTowels, repaint } from './boards';
import { makeCup } from './shacks';
import { Walker } from './beachgoers';
import { KINDS, type PoseKind, POSES, strikePose } from './poses';
import { slopeAt } from './shapes';
import { Pose, Skeleton } from './skeleton';
import { PLAYERS, TossView } from './tossView';
import { CHAMPION, ChessView } from './chessView';
import { CLASS, YogaView } from './yogaView';

const list = (...colors: string[]) => colors.map((c) => new THREE.Color(c));
/** Those on a towel, lying and sitting, in the order in which they lie along the coast. Nobody lies down in a hat. */
const LYING: Who[] = ['sofia', 'sam', 'mei', 'ines', 'rosa', 'sofia', 'ravi', 'ines', 'kai', 'mei'];
const SITTING: Who[] = ['freya', 'kai', 'ines', 'sofia', 'rosa', 'mei', 'sam', 'freya'];
/** Surfers next to their boards. */
const RESTING: Who[] = ['finn', 'lani', 'kai', 'maya', 'ravi', 'rosa', 'lani', 'sam'];
const GUESTS = [LYING, SITTING, RESTING];
const MOODS: PoseKind[][] = [['sunning', 'dozing'], ['leaning', 'watching', 'basking'], ['watching', 'leaning']];
const SURFERS = 2; // their place in those lists
/** Those who walk about, party by party: see SIZES and SPORTY in game/beachLife.ts. */
const WALKERS: Who[][] = [
  ['sofia', 'kai'], ['rosa'], ['freya'], ['mei', 'finn', 'ines'], ['sam'], ['amara', 'zoe'], ['sofia'], ['freya', 'maya'],
  ['mei', 'ravi'], ['ines'], ['otto'], ['sofia', 'kai', 'freya'], ['amara'], ['ines', 'mei'], ['zoe'], ['lani', 'finn'],
];
/** They love a bit of attention: see `glamorous` in game/beachLife.ts. */
const GLAMOROUS = new Set<Who>(['sofia', 'amara', 'freya', 'mei', 'ines', 'zoe']);
const LONG_SKIRTS = new Set<Who>(['amara', 'zoe']);
/** Poses for which you close your eyes. */
const DREAMING = new Set<PoseKind>(['sunning', 'dozing', 'basking']);
const CLOTHES = list('#e8502e', '#1f8fb0', '#e9b13a', '#2f9e6b', '#8a63c9', '#e2608f', '#f4ead6', '#126782');
const TOWELS = list('#e4573d', '#2a86a8', '#f1c550', '#fff3dc', '#5fb59a', '#d96a94', '#33507a');
const BOARDS = list('#f7efdc', '#ffcf33', '#8fdccf', '#f4f4f0', '#ff8fb8', '#5fb4e8');
const WHITE = new THREE.Color('#ffffff');
const TOWARDS_SEA = -Math.PI / 2;
const SAND = 0.1; // things from beach.ts stand this deep in the sand
const FLOOR = 0.25; // of the shack, above the ground
const VENDOR = -1.0; // metres from the middle of the shack towards the counter
const SHAKES = 0.3; // size of the drink in somebody's hand

/** Everybody in every pose, worked out once. */
function strike(who: Who[], out: Bodies) {
  const upright = new THREE.Matrix4();
  const pose = new Pose();
  who.forEach((name, i) => {
    const skeleton = new Skeleton(bodies[name].joints);
    KINDS.forEach((kind, k) => {
      skeleton.blink = DREAMING.has(kind) ? 1 : 0;
      skeleton.solve(strikePose(pose, POSES[kind]));
      skeleton.write(out.bones, out.offset(i * KINDS.length + k), upright);
    });
  });
  out.moved();
}

// ---------------------------------------------------------------- the beach

/** One kind of spot on the beach, and who may be there. They hop to the front once you have passed them, like `ShoreRow`. */
interface Spots { row: PropRow; count: number; first: number; people: Person[] }

/** Somebody who walks about: what they do, what they look like, and the bones in between. */
interface Live { who: Beachgoer; person: Person; walker: Walker; since: number }

/**
 * Everybody on the beach. Some lie or sit in the same place all day (where is decided in beach.ts): they have
 * fixed poses and breathe by themselves on the graphics chip, so they cost next to nothing. The others walk about,
 * see game/beachLife.ts. One more runs the shack. All with the same body are drawn in one go.
 */
export class People {
  readonly group = new THREE.Group();
  private people: Person[] = [];
  private spots: Spots[] = [];
  private live: Live[];
  private bodies: Bodies;
  private cast: Who[] = [...new Set([...GUESTS, ...WALKERS, CLASS, PLAYERS, CHAMPION].flat()), 'moana'];
  private vendors: Person[] = [];
  private life: BeachLife;
  private yoga: YogaView;
  private toss: TossView;
  readonly chess: ChessView;
  private towels: THREE.InstancedMesh;
  private boards: THREE.InstancedMesh; // of the surfers who take a break
  private cups: THREE.InstancedMesh;
  private balls: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private upright = new THREE.Matrix4();
  private onSlope = new THREE.Matrix4();
  private side = new THREE.Vector3();
  private ahead = new THREE.Vector3();

  /** `yourPalm`: the middle of your right hand in the scene, for what you throw. */
  constructor({ beach: life, yoga, petanque, rings, chess }: Game, yourPalm: (out: THREE.Vector3) => THREE.Vector3) {
    this.life = life;
    this.spots.push(this.spot(sunbathers, 38), this.spot(sitters, 18), this.spot(surfers, 26));
    for (let i = 0; i < 2; i++) this.vendors.push(this.join('moana', 'serving'));
    const fixed = this.cast.length * KINDS.length; // so many rows of bones never change
    this.live = life.people.map((who, i) => this.wake(who, fixed + i));
    let row = fixed + this.live.length;
    const joinIn = (who: Who) => {
      const person = this.join(who, 'leaning');
      Object.assign(person, { row: row++, sway: 0 }); // they move by themselves
      bodies[who].dyes.forEach((dye, i) => person.dyes[i].copy(dye));
      return person;
    };
    this.yoga = new YogaView(yoga, joinIn);
    this.toss = new TossView(petanque, rings, joinIn, yourPalm);
    this.chess = new ChessView(chess, joinIn);
    this.bodies = new Bodies(this.people, this.cast.map((who) => bodies[who]), row);
    strike(this.cast, this.bodies);
    this.towels = makeTowels(this.spots[0].count + this.spots[1].count);
    this.boards = makeBoards(this.spots[SURFERS].people.map((_, i) => ({ design: i % 3, first: WHITE, second: WHITE })));
    this.cups = props(makeCup(), this.live.length);
    this.balls = props(makeBall(), life.parties.length);
    this.group.add(this.bodies.group, this.yoga.mats, this.toss.group, this.chess.group, this.towels, this.boards, this.cups, this.balls);
  }

  update(shore: number, dt: number, time: number, camera: THREE.Camera) {
    this.group.position.x = shore;
    const { z } = camera.position;
    this.spots.forEach((spots, kind) => {
      const first = Math.floor((z - (spots.count * spots.row.gap) / 2) / spots.row.gap);
      if (first === spots.first) return;
      spots.first = first;
      for (let i = 0; i < spots.count; i++) this.fill(spots, kind, first + i, i);
      (kind === SURFERS ? this.boards : this.towels).instanceMatrix.needsUpdate = true;
    });
    this.serve(z, time);
    this.live.forEach((one, i) => this.move(one, i, dt, camera));
    this.yoga.update(dt, shore, camera, this.bodies);
    this.toss.update(dt, shore, camera, this.bodies);
    this.chess.update(dt, shore, camera, this.bodies);
    this.life.parties.forEach((party, i) => this.play(party.ball, i, time));
    for (const list of [this.cups, this.balls]) list.instanceMatrix.needsUpdate = true;
    this.bodies.moved();
    // Camera far up the coast? Then so are they: positions are measured from the shore's own z = 0.
    this.bodies.update(camera, this.group.position);
  }

  /** Somebody who walks about, dressed for the beach. */
  private wake(who: Beachgoer, row: number): Live {
    const all = WALKERS.flat();
    const name = all[who.index % all.length];
    who.glamorous = GLAMOROUS.has(name);
    who.stands = LONG_SKIRTS.has(name);
    const person = this.join(name, 'leaning');
    person.row = row;
    person.sway = 0; // they move by themselves
    return { who, person, walker: new Walker(who, bodies[name].joints, person.size), since: 0 };
  }

  private move(one: Live, i: number, dt: number, camera: THREE.Camera) {
    const { who, person, walker } = one;
    const ground = BeachLife.ground(who.x, who.z);
    person.place.set(who.x, ground, who.z);
    person.yaw = who.yaw;
    // From far away nobody can tell that they move in small jerks.
    const far = Math.hypot(this.group.position.x + who.x - camera.position.x, who.z - camera.position.z);
    one.since += dt;
    const { near } = tuning.people;
    if (one.since >= (far < near * 2 ? 0 : far < near * 5 ? 1 / 30 : 1 / 12)) {
      walker.update(one.since);
      walker.skeleton.write(this.bodies.bones, this.bodies.offset(person.row), this.upright);
      slopeAt(person.slope, tuning.coast.shore + who.x, who.z);
      one.since = 0;
    }
    const d = this.dummy;
    d.scale.setScalar(SHAKES * tuning.people.size * walker.holding);
    if (walker.holding > 0.01) {
      walker.palm(d.position).multiplyScalar(person.size).applyAxisAngle(THREE.Object3D.DEFAULT_UP, person.yaw).add(person.place);
      d.position.y -= 0.3 * SHAKES * person.size;
      d.rotation.set(0, person.yaw, 0);
    }
    d.updateMatrix();
    this.cups.setMatrixAt(i, d.matrix);
  }

  private play(ball: Ball | null, i: number, time: number) {
    const d = this.dummy;
    d.scale.setScalar(ball ? tuning.beachLife.ballSize : 0);
    if (ball) {
      d.position.set(ball.x, BeachLife.ground(ball.x, ball.z) + ball.y, ball.z);
      d.rotation.set(time * 2.1 + i, time * 1.3, 0);
    }
    d.updateMatrix();
    this.balls.setMatrixAt(i, d.matrix);
  }

  /** Decide who is at a place, how they lie or stand, and what they wear. The same every time you come by. */
  private fill(spots: Spots, kind: number, id: number, i: number) {
    const prop = spots.row.at(id);
    const person = spots.people[i];
    person.visible = prop.scale > 0;
    if (person.visible) {
      const chance = hash(id * 3.3 + kind * 17);
      const poses = MOODS[kind];
      const guests = GUESTS[kind];
      this.dress(person, guests[((id % guests.length) + guests.length) % guests.length], poses[Math.floor(chance * poses.length)], id);
      person.place.set(prop.inland, groundAt(tuning.coast.shore + prop.inland, prop.z) + 0.08, prop.z);
      person.yaw = TOWARDS_SEA + Math.sin(id * 7.7) * 0.45;
      slopeAt(person.slope, tuning.coast.shore + prop.inland, prop.z);
    }
    if (kind === SURFERS) this.putBoard(i, person, id);
    else this.spread(kind * this.spots[0].count + i, person, id, kind === 1);
  }

  /** Next to its surfer: flat on the sand with the nose to the sea, or standing with the tail in it. */
  private putBoard(i: number, person: Person, id: number) {
    const d = this.dummy;
    const { size } = tuning.people;
    const upright = hash(id * 2.3) < 0.45;
    const [x, z] = [person.place.x + (upright ? 0.5 : 0.2), person.place.z + BOARD_BESIDE];
    d.position.set(x, groundAt(tuning.coast.shore + x, z) + (upright ? 0.8 * size : 0.13), z);
    // A board is made lying down, deck up and nose to +Z.
    if (upright) d.rotation.set(-Math.PI / 2 + 0.13, 0.12 * Math.sin(id * 3.1), TOWARDS_SEA + 0.5 * Math.sin(id * 5.3), 'YXZ');
    else d.rotation.set(0, TOWARDS_SEA + 0.3 * Math.sin(id * 4.1), 0);
    d.scale.setScalar(person.visible ? size : 0);
    d.updateMatrix();
    this.boards.setMatrixAt(i, d.matrix);
    repaint(this.boards, i, pickBy(BOARDS, id * 4.3), pickBy(TOWELS, id * 7.9));
  }

  private dress(person: Person, who: Who, kind: PoseKind, seed: number) {
    const body: Body = bodies[who];
    person.body = body;
    person.row = this.cast.indexOf(who) * KINDS.length + KINDS.indexOf(kind);
    person.size = tuning.people.size * body.stretch;
    person.sway = kind === 'serving' ? 1 : 0.25;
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

  private spot(row: PropRow, count: number): Spots {
    return { row, count, first: NaN, people: Array.from({ length: count }, () => this.join('sam', 'leaning')) };
  }
}

const pickBy = <T>(list: T[], seed: number) => list[Math.floor(hash(seed) * list.length)];

/** Many of the same small thing. */
function props(geometry: THREE.BufferGeometry, count: number) {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }), count);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  return mesh;
}

/** A beach ball, one metre across, with stripes from top to bottom. */
function makeBall() {
  const stripes = list('#ff4f6d', '#fff6e4', '#ffc93c', '#fff6e4', '#2fa8d8', '#fff6e4');
  const ball = new THREE.SphereGeometry(0.5, 24, 14).toNonIndexed();
  const { position } = ball.attributes;
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 3) {
    // Every triangle gets the colour of its middle.
    const x = position.getX(i) + position.getX(i + 1) + position.getX(i + 2);
    const z = position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2);
    const stripe = stripes[Math.floor((Math.atan2(z, x) / (Math.PI * 2) + 1) * stripes.length) % stripes.length];
    for (let k = 0; k < 3; k++) stripe.toArray(colors, (i + k) * 3);
  }
  ball.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return ball;
}
