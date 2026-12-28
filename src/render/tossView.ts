import * as THREE from 'three';
import { BeachLife, type Beachgoer } from '../game/beachLife';
import type { Petanque } from '../game/petanque';
import type { RingToss } from '../game/ringToss';
import type { Pitch, Thing, ThrowGame } from '../game/throwing';
import { tuning } from '../tuning';
import { hash } from '../utils/math';
import { Walker } from './beachgoers';
import { bodies, type Bodies, type Person, type Who } from './bodies';
import { slopeAt } from './shapes';

/** Everybody who throws something, in the order of `players` below. */
export const PLAYERS: Who[] = ['otto', 'henri', 'kai'];
const YOURS = '#ffb21e'; // boules
const HIS = '#2c6fbf';
const JACK = '#ff3d2e';
const RINGS = ['#ff4f6d', '#ffc93c', '#2fa8d8', '#3cc68a', '#b06be0'];
const WOOD = ['#a8794a', '#966a3e', '#b58656'];
const FIELD = '#e9d2a4'; // the smooth sand of the pitch
const DOTS = 7;
const UP = new THREE.Vector3(0, 1, 0);

interface Member { who: Beachgoer; person: Person; walker: Walker; since: number }

/** What pétanque and ring toss look like. The rules are in game/petanque.ts and game/ringToss.ts. */
export class TossView {
  readonly group = new THREE.Group();
  private members: Member[];
  /** The pitch with its beams, and the pegs. Built again whenever you come to another surf spot. */
  private ground = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  private boules = many(makeBoule(), 7, shiny(0.35, true));
  private rings = many(new THREE.TorusGeometry(1, 0.17, 8, 26).rotateX(Math.PI / 2), RINGS.length, shiny(0.6));
  private dots = many(new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2), DOTS, new THREE.MeshBasicMaterial({ color: '#4b1290', transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  private rolled: THREE.Quaternion[] = Array.from({ length: 7 }, () => new THREE.Quaternion());
  private shown = [NaN, NaN];
  private d = new THREE.Object3D();
  private upright = new THREE.Matrix4();
  private axis = new THREE.Vector3();
  private turn = new THREE.Quaternion();
  private palm = new THREE.Vector3();
  private shore = 0;

  /** `join` puts somebody on the beach, with a row of bones of their own. `yourPalm` is the middle of your right hand, in the scene. */
  constructor(
    private petanque: Petanque,
    private ringToss: RingToss,
    join: (who: Who) => Person,
    private yourPalm: (out: THREE.Vector3) => THREE.Vector3,
  ) {
    const players = [petanque.otto, petanque.henri, ringToss.kai];
    this.members = players.map((who, i) => {
      const person = join(PLAYERS[i]);
      return { who, person, walker: new Walker(who, bodies[PLAYERS[i]].joints, person.size), since: 0 };
    });
    petanque.boules.forEach((b, i) => this.boules.setColorAt(i, new THREE.Color(b.side ? HIS : YOURS)));
    this.boules.setColorAt(6, new THREE.Color(JACK));
    RINGS.forEach((c, i) => this.rings.setColorAt(i, new THREE.Color(c)));
    this.dots.castShadow = false;
    this.ground.frustumCulled = false;
    this.ground.castShadow = this.ground.receiveShadow = true;
    this.group.add(this.ground, this.boules, this.rings, this.dots);
  }

  /** `shore` is where the waterline is in the scene. */
  update(dt: number, shore: number, camera: THREE.Camera, all: Bodies) {
    const { petanque, ringToss } = this;
    this.shore = shore;
    if (petanque.pitch.z !== this.shown[0] || ringToss.pitch.z !== this.shown[1]) this.layOut();
    for (const m of this.members) this.move(m, dt, shore, camera, all);
    this.roll(dt);
    this.fly();
    this.line();
  }

  private move(m: Member, dt: number, shore: number, camera: THREE.Camera, all: Bodies) {
    const { who, person, walker } = m;
    person.place.set(who.x, BeachLife.ground(who.x, who.z), who.z);
    person.yaw = who.yaw;
    m.since += dt;
    const far = Math.hypot(shore + who.x - camera.position.x, who.z - camera.position.z);
    const { near } = tuning.people;
    if (dt <= 0 || m.since < (far < near * 2 ? 0 : far < near * 5 ? 1 / 30 : 1 / 12)) return;
    walker.update(m.since);
    walker.skeleton.write(all.bones, all.offset(person.row), this.upright);
    slopeAt(person.slope, tuning.coast.shore + who.x, who.z);
    m.since = 0;
  }

  /** Where the right hand of whoever throws is. */
  private handOf(game: ThrowGame, member: Member) {
    // Your hand is known in the scene, theirs on the beach.
    if (game.joined && member.who.swing === null) {
      this.yourPalm(this.palm).x -= this.shore;
      return this.palm;
    }
    const { person, walker } = member;
    return walker.skeleton.palm(this.palm, 1).multiplyScalar(person.size).applyAxisAngle(UP, person.yaw).add(person.place);
  }

  private roll(dt: number) {
    const { petanque, d, boules } = this;
    const { size, jackSize } = tuning.petanque;
    [...petanque.boules, petanque.jack].forEach((thing, i) => {
      const across = i === 6 ? jackSize : size;
      const turn = this.rolled[i];
      const speed = Math.hypot(thing.va, thing.vc);
      if (speed > 0.01) {
        // It rolls about the line that is level and square to where it goes.
        const { x, z } = heading(petanque.pitch, thing);
        turn.premultiply(this.turn.setFromAxisAngle(this.axis.set(z, 0, -x).normalize(), (speed * dt) / (across / 2))).normalize();
      }
      if (thing.state === 'hand') d.position.copy(this.handOf(petanque, this.members[petanque.turn]));
      else this.put(petanque.pitch, thing);
      d.quaternion.copy(turn);
      d.scale.setScalar(thing.state === 'gone' ? 0 : across);
      d.updateMatrix();
      boules.setMatrixAt(i, d.matrix);
    });
    boules.instanceMatrix.needsUpdate = true;
  }

  private fly() {
    const { ringToss, d, rings } = this;
    const { inner, outer } = tuning.rings;
    ringToss.rings.forEach((ring, i) => {
      d.rotation.set(0, 0, 0);
      if (ring.state === 'hand') {
        // The hand holds its edge.
        d.position.copy(this.handOf(ringToss, this.members[2]));
        d.position.z += ringToss.pitch.dir * (inner + outer) * 0.35;
        d.position.y -= 0.05;
        d.rotation.set(0.5 * ringToss.pitch.dir, 0, 0);
      } else {
        this.put(ringToss.pitch, ring);
        // It flies nose up, and tips forward as it comes down.
        if (ring.state === 'air') d.rotation.set(-ringToss.pitch.dir * 0.06 * ring.vy, 0, 0);
      }
      d.scale.setScalar(ring.state === 'gone' ? 0 : (inner + outer) / 2);
      d.updateMatrix();
      rings.setMatrixAt(i, d.matrix);
    });
    rings.instanceMatrix.needsUpdate = true;
  }

  /** Dots on the sand: this is where you aim. */
  private line() {
    const { petanque, ringToss, dots, d } = this;
    const game = [petanque, ringToss].find((g) => g.aiming);
    dots.visible = !!game;
    if (!game) return;
    const { line, handAhead, handRight } = tuning.throwing;
    for (let i = 0; i < DOTS; i++) {
      const far = line[0] + ((line[1] - line[0]) * i) / (DOTS - 1);
      const a = game.place.a + handAhead + far * Math.cos(game.arm.aim);
      const c = game.place.c + handRight + far * Math.sin(game.arm.aim);
      const { x, z } = game.pitch.toBeach({ a, c });
      d.position.set(x, game.pitch.ground(a, c) + 0.025, z);
      d.rotation.set(0, 0, 0);
      d.scale.setScalar(0.062 - 0.004 * i);
      d.updateMatrix();
      dots.setMatrixAt(i, d.matrix);
    }
    dots.instanceMatrix.needsUpdate = true;
  }

  private put(pitch: Pitch, thing: Thing) {
    const { x, z } = pitch.toBeach(thing);
    this.d.position.set(x, thing.y, z);
  }

  // ---------------------------------------------------------- the pitch and the pegs

  private layOut() {
    const { petanque: { pitch }, ringToss } = this;
    this.shown = [pitch.z, ringToss.pitch.z];
    const b = new Builder();
    const { length, width } = tuning.petanque;
    const from = -1.2;
    const to = length - 1;
    const side = width / 2;
    b.field(pitch, from, to, side, FIELD);
    // Old railway sleepers all round, but for the end where they throw.
    const high = 0.17;
    for (const s of [-1, 1]) b.beam(pitch, from, to, 6, (t) => ({ a: t, c: s * (side + 0.09) }), high);
    b.beam(pitch, -side - 0.18, side + 0.18, 2, (t) => ({ a: to + 0.09, c: t }), high + 0.02);
    // The pegs, each on a little cross of wood.
    const { pegs, pegHigh } = tuning.rings;
    pegs.forEach(([a, c], i) => {
      const y = ringToss.pitch.ground(a, c);
      const { x, z } = ringToss.pitch.toBeach({ a, c });
      const put = (g: THREE.BufferGeometry, up: number, colour: string) => b.add(g.translate(x, y + up, z), colour);
      put(new THREE.BoxGeometry(0.5, 0.05, 0.08), 0.01, WOOD[i % 3]);
      put(new THREE.BoxGeometry(0.08, 0.05, 0.5), 0.012, WOOD[(i + 1) % 3]);
      const half = pegHigh / 2;
      put(new THREE.CylinderGeometry(0.03, 0.035, half, 10), half / 2, '#fff6e4');
      put(new THREE.CylinderGeometry(0.026, 0.03, half, 10), half * 1.5, RINGS[i]);
      put(new THREE.SphereGeometry(0.042, 10, 8), pegHigh, RINGS[i]);
    });
    this.ground.geometry.dispose();
    this.ground.geometry = b.done();
  }
}

/** Which way something goes, as x and z on the beach. */
const heading = (pitch: Pitch, { va, vc }: Thing) => ({ x: -pitch.dir * vc, z: pitch.dir * va });

/** Collects shapes in different colours, hard edges and all. */
class Builder {
  private positions: number[] = [];
  private normals: number[] = [];
  private colors: number[] = [];

  add(geometry: THREE.BufferGeometry, colour: string) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const c = new THREE.Color(colour);
    this.positions.push(...flat.attributes.position.array);
    this.normals.push(...flat.attributes.normal.array);
    for (let i = 0; i < flat.attributes.position.count; i++) this.colors.push(c.r, c.g, c.b);
  }

  /** Smooth sand that follows the ground. */
  field(pitch: Pitch, from: number, to: number, side: number, colour: string) {
    const [long, wide] = [100, 34]; // fine enough for every bit of gravel
    const g = new THREE.PlaneGeometry(1, 1, wide, long).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = from + (p.getZ(i) + 0.5) * (to - from);
      const c = p.getX(i) * 2 * side;
      const { x, z } = pitch.toBeach({ a, c: c * -pitch.dir }); // so that its good side is up either way
      p.setXYZ(i, x, pitch.ground(a, c * -pitch.dir) + 0.012, z);
    }
    g.computeVertexNormals();
    if (g.attributes.normal.getY(0) < 0) g.setIndex([...g.index!.array].reverse()).computeVertexNormals();
    this.add(g, colour);
    // Raked: a little lighter and darker from one spot to the next.
    const { colors } = this;
    for (let i = colors.length - g.index!.count * 3; i < colors.length; i += 9) {
      const shade = 0.95 + 0.06 * hash(i * 0.13) + 0.02 * Math.sin(i * 0.004);
      for (let k = 0; k < 9; k++) colors[i + k] *= shade;
    }
  }

  /** Logs in a row, each a bit different, lying on the ground. */
  beam(pitch: Pitch, from: number, to: number, logs: number, at: (t: number) => { a: number; c: number }, high: number) {
    const long = (to - from) / logs;
    for (let i = 0; i < logs; i++) {
      const ends = [from + i * long + 0.02, from + (i + 1) * long - 0.02].map((t) => {
        const place = at(t);
        const { x, z } = pitch.toBeach(place);
        return new THREE.Vector3(x, pitch.ground(place.a, place.c), z);
      });
      const along = ends[1].clone().sub(ends[0]);
      const log = new THREE.BoxGeometry(0.17, high + 0.1, along.length());
      log.applyMatrix4(new THREE.Matrix4().lookAt(ends[1], ends[0], UP));
      const middle = ends[0].lerp(ends[1], 0.5);
      this.add(log.translate(middle.x, middle.y + high / 2 - 0.05 + 0.008 * (i % 3), middle.z), WOOD[(i * 2 + logs) % 3]);
    }
  }

  done() {
    const g = new THREE.BufferGeometry();
    for (const [name, list] of [['position', this.positions], ['normal', this.normals], ['color', this.colors]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list, 3));
    return g;
  }
}

/** A ball one metre across, with two grooves so that you can see it roll. */
function makeBoule() {
  const ball = new THREE.SphereGeometry(0.5, 22, 15);
  const { position } = ball.attributes;
  const colors: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const shade = Math.abs(Math.abs(y) - 0.155) < 0.04 ? 0.25 : 1;
    colors.push(shade, shade, shade);
  }
  ball.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return ball;
}

const shiny = (roughness: number, vertexColors = false) => new THREE.MeshStandardMaterial({ roughness, vertexColors });

/** Many of the same small thing, each in its own colour. */
function many(geometry: THREE.BufferGeometry, count: number, material: THREE.Material) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
