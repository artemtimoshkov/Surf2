import { tuning } from '../tuning';
import { clamp, damp, hash, lerp } from '../utils/math';
import { bump, clearStage, counterNear, courtNear, onStage, wayRound } from '../wave/beach';
import { groundAt } from '../wave/ground';
import type { Swing } from './throwing';

/**
 * LIFE ON THE BEACH
 * =================
 * People who walk about, in parties of one, two or three. The PARTY decides what to do, each
 * PERSON only walks to a place, looks at something and makes gestures. render/beachgoers.ts
 * turns that into arms and legs.
 *
 *              +--------------------------------------------------+
 *              v                                                  |
 *   strolling: walk to some place on the sand                     |
 *      |  met others on the way -----> chatting: stand in a ring, take turns to talk
 *      |  arrived, and then one of:
 *      +------------------------------> ordering: to the shack, and away with a shake
 *      +------------------------------> resting:  sit down (or stand, in a long skirt) and look at the waves
 *
 * Every one of those ends after a while, and then they stroll on. One party at every surf spot is different:
 * they came to play ball, and are `playing` for ever.
 *
 * Nobody walks through a game, or past the camera while you play one: see `wayRound` in wave/beach.ts.
 *
 * Nothing here changes how the game plays: they step out of your way, and you slide round them.
 *
 * Places are [x, z]: x = metres from the waterline up the beach, z = metres along the coast.
 * `yaw` 0 looks along +z, and a quarter turn more looks away from the sea.
 */
export type Doing = 'strolling' | 'chatting' | 'playing' | 'ordering' | 'resting';

const TO_SEA = -Math.PI / 2;
const TO_LAND = Math.PI / 2;
const any = (from: number, to: number) => lerp(from, to, Math.random());
const within = ([from, to]: number[]) => any(from, to);
const chance = (p: number) => Math.random() < p;
/** The short way round from one direction to another. */
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Gestures that start and end by themselves. The number is how many seconds are left. */
export interface Gestures { laugh: number; point: number; five: number; sip: number; flip: number }

export class Beachgoer {
  x = 0;
  z = 0;
  yaw = 0;
  speed = 0; // m/s
  // Where to be, and which way to face there.
  goX = 0;
  goZ = 0;
  face = 0;
  private walking = false;

  readonly now: Gestures = { laugh: 0, point: 0, five: 0, sip: 0, flip: 0 };
  talking = false;
  sitting = false;
  /** Hands up, the ball is coming: 0..1, and seconds since the last touch. */
  reach = 0;
  sinceHit = 9;
  /** Throwing something, see throwing.ts. */
  swing: Swing | null = null;
  /** Down to pick something up: 0..1. */
  bend = 0;
  /** Seconds the drink still lasts. */
  cup = 0;
  private nextSip = 3;
  /** Likes to be seen: every now and then she tosses her hair. */
  glamorous = false;
  private nextFlip = within(tuning.beachLife.flipEvery);
  /** Nobody sits down on the sand in a long skirt. */
  stands = false;
  /** What the eyes are on: x, height above the sand, z. */
  readonly look = { x: 0, y: 1.6, z: 0 };
  /** Said hello to you already? Seconds until they would again. */
  shy = 0;
  noticing = 0; // seconds they keep looking at you
  /** Walks round games, and not through them. Not if you take part in one. */
  passesBy = false;

  constructor(readonly index: number) {}

  /** Walk to (goX, goZ), then turn to `face`. */
  walk(dt: number, pace = tuning.beachLife.pace) {
    const dx = this.goX - this.x;
    const dz = this.goZ - this.z;
    const far = Math.hypot(dx, dz);
    // Do not shuffle about for a few centimetres.
    this.walking = far > (this.walking ? 0.12 : 0.45);
    const way = this.walking && this.passesBy ? wayRound(this.x, this.z, this.goX, this.goZ) : [dx, dz];
    if (this.walking) this.step(dt, Math.atan2(way[0], way[1]), Math.min(pace, 0.35 + far * 1.4));
    else this.step(dt, this.face, 0);
  }

  /** Turn towards `yaw` and go that way at `speed`. */
  step(dt: number, yaw: number, speed: number) {
    const b = tuning.beachLife;
    const off = turnTo(this.yaw, yaw);
    this.yaw += clamp(off * 5, -b.turnRate, b.turnRate) * dt;
    this.speed = lerp(this.speed, speed * Math.max(0, Math.cos(off)), damp(4, dt)); // first turn, then go
    this.x += Math.sin(this.yaw) * this.speed * dt;
    this.z += Math.cos(this.yaw) * this.speed * dt;
  }

  there() {
    return !this.walking && this.speed < 0.2 && Math.hypot(this.goX - this.x, this.goZ - this.z) < 0.6;
  }

  /** Put somebody right where they were going. */
  jump() {
    this.x = this.goX;
    this.z = this.goZ;
    this.yaw = this.face;
    this.speed = 0;
    this.walking = false;
  }

  lookAt(x: number, z: number, y = 1.6 * tuning.people.size) {
    Object.assign(this.look, { x, y, z });
  }

  /** Time passes for everything that ends by itself. */
  tick(dt: number) {
    for (const key of Object.keys(this.now) as (keyof Gestures)[]) this.now[key] = Math.max(0, this.now[key] - dt);
    this.sinceHit += dt;
    this.shy = Math.max(0, this.shy - dt);
    this.noticing = Math.max(0, this.noticing - dt);
    if (this.cup > 0) {
      this.cup -= dt;
      this.nextSip -= dt;
      if (this.nextSip < 0 && !this.talking) {
        this.now.sip = 1.8;
        this.nextSip = any(5, 11);
      }
    }
    if (!this.glamorous) return;
    this.nextFlip -= dt;
    const { now } = this;
    if (this.nextFlip > 0 || this.reach > 0 || this.sinceHit < 1 || now.sip + now.five + now.point > 0) return;
    now.flip = tuning.beachLife.flipTime;
    this.nextFlip = within(tuning.beachLife.flipEvery);
  }
}

/** Just over their heads: where they touch the ball. */
const HIGH = () => tuning.people.size * 1.95;

/** A beach ball on its way from one to the next. */
export interface Ball { x: number; y: number; z: number; fromX: number; fromY: number; fromZ: number; toX: number; toZ: number; fly: number; time: number; to: number }

export class Party {
  doing: Doing = 'strolling';
  ball: Ball | null = null;
  /** You play with them. Then beachBall.ts says where to stand and what the ball does. */
  match = false;
  /** Who stands in the ring while we chat or play: us, and maybe those we met. */
  ring: Beachgoer[];
  /** The party we met. One of the two is the host and runs things for both. */
  private friends: Party | null = null;
  private host = true;
  private visiting: Party | null = null; // on our way to them
  clock = 0; // seconds left of what we are doing
  bored = 0; // seconds until we care to meet somebody again
  private x = 0; // middle of the ring, or where we walk to
  private z = 0;
  private speaker = 0;
  private speech = 0; // seconds the speaker still has
  private greeted = false;
  private served = false;

  constructor(
    readonly people: Beachgoer[],
    public home: number, // metres along the coast. They never go far from there
    readonly sporty: boolean, // came to play ball, and nothing else
  ) {
    this.ring = people;
    for (const p of people) p.passesBy = !sporty;
  }

  // ---------------------------------------------------------- choosing

  /** They have just come into the world, somewhere out of sight: in the middle of something. */
  settle(home: number) {
    this.home = home;
    for (const p of this.people) p.cup = chance(0.2) ? any(10, 60) : 0;
    this.stroll();
    [this.x, this.z] = this.freePlace(1);
    this.people.forEach((p, i) => {
      p.goX = this.x;
      p.goZ = this.z + i * 1.2;
      p.face = any(-3, 3);
      p.jump();
    });
    this.stroll();
    const dice = Math.random();
    if (this.sporty) this.play();
    else if (dice < tuning.beachLife.lazy) this.rest();
    else if (dice < tuning.beachLife.lazy + 0.2 && this.people.length > 1) this.chat();
    if (this.doing !== 'strolling') for (const p of this.people) p.jump();
    this.clock *= Math.random(); // and not all at the same moment of it
    if (this.sporty) this.serve(0); // the ball is already in the air when you see them
  }

  /** Start something. With `friends` for something that we do together, otherwise we leave whoever we were with. */
  private begin(doing: Doing, clock: number, friends: Party | null = null) {
    const old = this.friends;
    this.friends = friends;
    this.host = true;
    if (old && old !== friends) {
      old.friends = null;
      old.stroll();
    }
    this.doing = doing;
    this.clock = clock;
    this.ball = null;
    this.visiting = null;
    this.ring = friends ? [...this.people, ...friends.people] : this.people;
    for (const p of this.people) {
      p.sitting = p.talking = false;
      p.reach = 0;
    }
  }

  stroll() {
    this.begin('strolling', 45); // or they give up: something is in the way
    [this.x, this.z] = this.freePlace(0.8, chance(0.35) ? 3 : tuning.beachLife.low);
  }

  /** Somebody we know over there! */
  visit(others: Party) {
    this.visiting = others;
  }

  get strolls() {
    return this.doing === 'strolling' && this.bored === 0;
  }

  /** What next? */
  private choose() {
    const dice = Math.random();
    const shack = counterNear(this.z);
    const thirsty = this.people.every((p) => p.cup <= 0) && Math.abs(shack.z - this.z) < 45;
    if (thirsty && dice < 0.25) this.order(shack);
    else if (dice < 0.25 + 0.75 * tuning.beachLife.lazy) this.rest();
    else this.stroll();
  }

  private rest() {
    this.begin('resting', within(tuning.beachLife.restTime));
    [this.x, this.z] = this.freePlace(1.6);
    this.people.forEach((p, i) => this.send(p, this.x, this.z + (i - (this.people.length - 1) / 2) * 1.35, TO_SEA + any(-0.2, 0.2)));
  }

  private play() {
    this.begin('playing', Infinity);
    const { inland, z } = courtNear(this.home);
    [this.x, this.z] = [inland, z];
    this.makeRing(tuning.beachLife.throwing / 2);
  }

  /** The middle of the ring. */
  get middle() {
    return { x: this.x, z: this.z };
  }

  /** You left. Everybody back in, and go on. */
  playOn() {
    this.match = false;
    for (const p of this.people) p.reach = 0;
    this.makeRing(tuning.beachLife.throwing / 2);
    this.serve(0);
  }

  private order(shack: { x: number; z: number }) {
    this.begin('ordering', 40);
    this.served = false;
    // To one side of the counter, so that you can still get to it.
    const side = this.z < shack.z ? -1 : 1;
    this.people.forEach((p, i) => this.send(p, shack.x - tuning.coast.shore - 0.2 - Math.floor(i / 2) * 1.2, shack.z + side * (2.1 + (i % 2) * 1.15), TO_LAND));
  }

  /** Stand together and talk, among ourselves or with a party we met. */
  chat(friends: Party | null = null) {
    this.begin('chatting', within(tuning.beachLife.chatTime), friends);
    if (friends) friends.join(this);
    const { ring } = this;
    this.greeted = !friends; // those who came together need no hello
    this.speaker = Math.floor(Math.random() * ring.length);
    this.speech = 2;
    this.x = ring.reduce((sum, p) => sum + p.x, 0) / ring.length;
    this.z = ring.reduce((sum, p) => sum + p.z, 0) / ring.length;
    this.makeRing(ring.length === 2 ? 0.8 : 0.62 + ring.length * 0.2);
  }

  /** Do what `host` does. From now on they tell our people where to stand and what to look at. */
  private join(host: Party) {
    this.begin(host.doing, host.clock, host);
    this.host = false;
  }

  /** Everybody to their own place in a circle, facing the middle. Nobody has to cross it. */
  private makeRing(radius: number) {
    const ring = [...this.ring].sort((a, b) => Math.atan2(a.x - this.x, a.z - this.z) - Math.atan2(b.x - this.x, b.z - this.z));
    const first = Math.atan2(ring[0].x - this.x, ring[0].z - this.z);
    ring.forEach((p, i) => {
      const angle = first + (i / ring.length) * Math.PI * 2;
      this.send(p, this.x + Math.sin(angle) * radius, this.z + Math.cos(angle) * radius, angle + Math.PI);
    });
  }

  private send(p: Beachgoer, x: number, z: number, face: number) {
    p.goX = x;
    p.goZ = z;
    p.face = face;
  }

  /** Somewhere near home with `room` metres around it. */
  private freePlace(room: number, low: number = tuning.beachLife.low): [number, number] {
    const b = tuning.beachLife;
    const { shore } = tuning.coast;
    let x = 0;
    let z = 0;
    for (let tries = 0; tries < 12; tries++) {
      x = any(low, low < b.low ? 7 : b.high);
      z = this.home + any(-b.roam, b.roam);
      const shack = counterNear(z);
      if (Math.hypot(shore + x - shack.x, z - shack.z) < 5 + room) continue; // that is where you order
      if (onStage(x, z, 1.5 + room)) continue; // people are playing there
      const test = { x: shore + x, z };
      bump(test, room);
      if (test.z === z && test.x === shore + x) break;
    }
    return [x, z];
  }

  // ---------------------------------------------------------- doing

  update(dt: number) {
    this.bored = Math.max(0, this.bored - dt);
    if (!this.host) return;
    this.clock -= dt;
    this[this.doing](dt);
    if (this.clock < 0) this.stroll();
  }

  private strolling(dt: number) {
    const [first, ...others] = this.people;
    const { visiting } = this;
    if (visiting?.doing === 'strolling') {
      this.x = visiting.people[0].x;
      this.z = visiting.people[0].z;
    }
    const pace = tuning.beachLife.pace * (0.92 + 0.16 * hash(first.index));
    this.send(first, this.x, this.z, first.yaw);
    first.walk(dt, pace);
    // The others stay beside the first, all on the side of the land.
    const ahead = { x: Math.sin(first.yaw), z: Math.cos(first.yaw) };
    const side = ahead.z > 0 ? 1 : -1;
    others.forEach((p, i) => {
      const x = first.x + ahead.z * side * (i + 1) * 1.1;
      const z = first.z - ahead.x * side * (i + 1) * 1.1;
      const behind = (x - p.x) * ahead.x + (z - p.z) * ahead.z;
      if (first.speed < 0.3 && Math.hypot(x - p.x, z - p.z) < 1) p.step(dt, first.yaw, 0);
      else p.step(dt, Math.atan2(x + ahead.x * 2.4 - p.x, z + ahead.z * 2.4 - p.z), clamp(first.speed + behind * 1.1, 0, pace * 1.5));
    });
    this.converse(dt, others.length > 0 ? 0.7 : 0);
    if (first.there()) this.choose();
  }

  private chatting(dt: number) {
    for (const p of this.ring) p.walk(dt);
    if (!this.greeted && this.ring.every((p) => p.there())) {
      this.greeted = true;
      if (this.ring.length === 2) for (const p of this.ring) p.now.five = 1.3;
      else for (const p of this.ring) p.now.laugh = any(1, 1.8);
      this.speech = 1.4;
    }
    this.converse(dt, this.greeted ? 1 : 0);
  }

  /** Take turns to talk. The others look at whoever does. */
  private converse(dt: number, share: number) {
    const { ring } = this;
    this.speech -= dt;
    if (this.speech < 0) {
      this.speech = any(1.8, 4.5);
      // A good one! Or: look at that wave!
      const dice = Math.random();
      if (share > 0 && dice < 0.3) for (const p of ring) p.now.laugh = any(1, 2);
      else if (share === 1 && dice < 0.5) ring[this.speaker].now.point = 2.2;
      this.speaker = share > 0 && ring.length > 1 ? (this.speaker + 1 + Math.floor(Math.random() * (ring.length - 1))) % ring.length : 0;
      ring.forEach((p, i) => (p.talking = i === this.speaker && chance(share)));
    }
    const speaker = ring[this.speaker] ?? ring[0];
    const pointing = ring.find((p) => p.now.point > 0);
    ring.forEach((p, i) => {
      if (pointing) p.lookAt(p.x - 60, p.z + 15, 2);
      else if (ring.length > 1 && (p !== speaker || share === 1 || p.talking)) {
        const at = p === speaker ? ring[(i + 1) % ring.length] : speaker;
        p.lookAt(at.x, at.z);
      } else p.lookAt(p.x + Math.sin(p.yaw) * 9 - 3, p.z + Math.cos(p.yaw) * 9); // where you go, and a bit at the sea
    });
  }

  private resting(dt: number) {
    for (const p of this.people) {
      if (p.sitting) p.speed = 0;
      else p.walk(dt);
      if (p.there() && !p.stands) p.sitting = true;
      if (this.clock < 1.6) p.sitting = false; // getting up takes a moment
      p.lookAt(p.x - 40, p.z + 12 * Math.sin(this.clock * 0.13 + p.index), 1.5);
    }
    if (this.people.length < 2) return;
    this.speech -= dt;
    if (this.speech < 0) {
      this.speech = any(3, 8);
      this.speaker = Math.floor(any(0, this.people.length + 1.5)); // often nobody
      if (chance(0.25)) for (const p of this.people) p.now.laugh = any(1, 1.8);
    }
    const speaker = this.people[this.speaker];
    if (!speaker) return;
    for (const p of this.people) if (p !== speaker) p.lookAt(speaker.x, speaker.z, 1.2);
  }

  private ordering(dt: number) {
    const { people } = this;
    for (const p of people) {
      p.walk(dt);
      p.lookAt(p.x + 5, lerp(p.z, counterNear(p.z).z, 0.7));
    }
    if (!this.served && people.every((p) => p.there())) {
      this.served = true;
      this.clock = tuning.beachLife.orderTime + 2;
      people[0].talking = true;
    }
    if (this.served && this.clock < 2 && people[0].cup <= 0) {
      people[0].talking = false;
      for (const p of people) p.cup = within(tuning.beachLife.cupTime);
    }
  }

  private playing(dt: number) {
    const { ring } = this;
    const b = tuning.beachLife;
    for (const p of ring) p.walk(dt, b.pace * 1.6);
    if (!this.ball || this.match) return;
    const ball = this.ball;
    ball.fly += dt / ball.time;
    if (ball.fly >= 1) {
      const by = ring[ball.to];
      by.sinceHit = 0;
      if (chance(0.12)) for (const p of ring) p.now.laugh = 1.3;
      this.serve(ball.to);
    }
    const { fly } = this.ball;
    this.ball.x = lerp(this.ball.fromX, this.ball.toX, fly);
    this.ball.z = lerp(this.ball.fromZ, this.ball.toZ, fly);
    this.ball.y = lerp(this.ball.fromY, HIGH(), fly) + 4 * b.throwHeight * fly * (1 - fly);
    ring.forEach((p, i) => {
      p.reach = i === this.ball!.to ? clamp((fly - 0.35) / 0.4, 0, 1) : 0;
      p.lookAt(this.ball!.x, this.ball!.z, this.ball!.y);
      p.face = Math.atan2(this.ball!.x - p.x, this.ball!.z - p.z);
      if (Math.hypot(this.ball!.x - p.x, this.ball!.z - p.z) < 0.7) p.face = p.yaw; // straight over your head has no direction
    });
  }

  /** Number `by` sends the ball to one of the others, never quite to where they stand. */
  private serve(by: number) {
    const { ring } = this;
    const from = ring[by];
    const to = (by + 1 + Math.floor(Math.random() * (ring.length - 1))) % ring.length;
    const goal = ring[to];
    const start = this.ball ?? { x: from.x, y: HIGH(), z: from.z };
    from.sinceHit = 0;
    // They run a step for it, but the game stays where it is.
    const x = lerp(goal.x, goal.goX, 0.6) + any(-0.7, 0.7);
    const z = lerp(goal.z, goal.goZ, 0.6) + any(-0.7, 0.7);
    const angle = Math.atan2(x - this.x, z - this.z);
    const out = tuning.beachLife.throwing / 2;
    goal.goX = lerp(x, this.x + Math.sin(angle) * out, 0.3);
    goal.goZ = lerp(z, this.z + Math.cos(angle) * out, 0.3);
    this.ball = { x: start.x, y: 2, z: start.z, fromX: start.x, fromY: start.y, fromZ: start.z, toX: goal.goX + Math.sin(angle + Math.PI) * 0.3, toZ: goal.goZ + Math.cos(angle + Math.PI) * 0.3, fly: 0, time: any(1.15, 1.5), to };
  }
}

const CLEAR = 0.02; // metres per frame, for those who got into a game by accident

/** What they can see of you. */
interface You { x: number; z: number; afoot: boolean }

const SIZES = [2, 1, 1, 3, 1, 2, 1, 2]; // how many are in a party
const SPORTY = 3; // this party plays ball. There must be three of them

export class BeachLife {
  readonly people: Beachgoer[] = [];
  readonly parties: Party[] = [];
  private frame = 0;

  constructor() {
    for (let i = 0; i < tuning.beachLife.parties; i++) {
      const people = Array.from({ length: SIZES[i % SIZES.length] }, () => {
        const p = new Beachgoer(this.people.length);
        this.people.push(p);
        return p;
      });
      this.parties.push(new Party(people, NaN, i === SPORTY));
    }
  }

  update(dt: number, you: You) {
    if (dt <= 0) return;
    this.frame++;
    const { parties } = this;
    const { apart } = tuning.beachLife;
    const span = parties.length * apart;
    parties.forEach((party, i) => {
      // The coast is endless, they are not: whoever is left behind turns up again far ahead of you.
      const home = party.sporty ? courtNear(you.z).z : i * apart + Math.round((you.z - i * apart) / span) * span;
      if (home !== party.home && !party.match) party.settle(home);
      party.update(dt);
    });
    for (const p of this.people) p.tick(dt);
    this.meet();
    this.keepApart();
    this.notice(you);
  }

  /** People playing ball so close to you that you can join in. */
  ballNear(x: number, z: number) {
    const from = x - tuning.coast.shore;
    return this.parties.find(({ doing, match, middle }) => doing === 'playing' && !match && Math.hypot(middle.x - from, middle.z - z) < tuning.ball.reach) ?? null;
  }

  /** Strollers walk over to others nearby, and stop for a chat when they get there. */
  private meet() {
    const b = tuning.beachLife;
    const { parties } = this;
    // One party a frame is plenty: they walk slowly.
    const a = parties[this.frame % parties.length];
    if (!a.strolls || onStage(a.people[0].x, a.people[0].z, 3)) return; // not next to a game
    for (const other of parties) {
      if (other === a || !other.strolls) continue;
      const far = Math.hypot(a.people[0].x - other.people[0].x, a.people[0].z - other.people[0].z);
      if (far < b.seeFrom) a.visit(other);
      if (far > b.meetFrom) continue;
      a.bored = other.bored = b.meetAgain;
      a.chat(other);
      return;
    }
  }

  /** Nobody walks through anybody, or through an umbrella. */
  private keepApart() {
    const { people } = this;
    const { room } = tuning.beachLife;
    const { shore } = tuning.coast;
    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      for (let k = i + 1; k < people.length; k++) {
        const q = people[k];
        const dz = q.z - p.z;
        if (Math.abs(dz) > room) continue;
        const dx = q.x - p.x;
        const d = Math.hypot(dx, dz);
        if (d >= room || d < 0.001) continue;
        const push = ((room - d) / d) * 0.12; // a little every frame, so that nobody jumps
        const mine = p.sitting ? 0 : q.sitting ? 2 : 1;
        const theirs = q.sitting ? 0 : p.sitting ? 2 : 1;
        p.x -= dx * push * mine;
        p.z -= dz * push * mine;
        q.x += dx * push * theirs;
        q.z += dz * push * theirs;
      }
      if (p.passesBy) clearStage(p, CLEAR);
      // Asking the whole beach takes time, so they take turns.
      if ((i + this.frame) % 4 || p.speed < 0.05) continue;
      const place = { x: shore + p.x, z: p.z };
      bump(place, 0.45);
      p.x = place.x - shore;
      p.z = place.z;
    }
  }

  /** You come by: they look up for a moment, and step aside. */
  private notice(you: You) {
    if (!you.afoot) return;
    const b = tuning.beachLife;
    const x = you.x - tuning.coast.shore;
    const playing = this.parties.find((party) => party.match)?.people ?? []; // those only look at the ball
    for (const p of this.people) {
      const dx = p.x - x;
      const dz = p.z - you.z;
      const d = Math.hypot(dx, dz);
      if (d > b.noticeFrom || playing.includes(p)) continue;
      if (p.shy === 0) {
        p.shy = within(b.shyTime);
        p.noticing = any(2, 3.5);
      }
      if (p.noticing > 0 && p.reach === 0) p.lookAt(x, you.z);
      if (d < b.stepAside && d > 0.01 && p.speed > 0.3) {
        const push = ((b.stepAside - d) / d) * 0.06;
        p.x += dx * push;
        p.z += dz * push;
      }
    }
  }

  /** You cannot walk through them either. `you.u` counts from the wave, but a step aside is the same step there. */
  block(you: { x: number; u: number; z: number }) {
    const x = you.x - tuning.coast.shore;
    const reach = 0.5 + 0.35;
    for (const p of this.people) {
      const dx = x - p.x;
      const dz = you.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d >= reach || d < 0.001) continue;
      you.u += (dx * (reach - d)) / d;
      you.z += (dz * (reach - d)) / d;
    }
  }

  /** Height of the sand under somebody. */
  static ground = (x: number, z: number) => groundAt(tuning.coast.shore + x, z);
}
