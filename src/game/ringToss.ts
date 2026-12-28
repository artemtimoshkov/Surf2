import { tuning } from '../tuning';
import { clamp, lerp } from '../utils/math';
import { ringsNear } from '../wave/beach';
import { Beachgoer } from './beachLife';
import { bell, isMoving, launchTo, makeThing, move, Pitch, type Place, type Swing, type Thing, type ThrowGame, type ThrowKeys, type ThrowNews, type View } from './throwing';

/**
 * THREE IN A ROW, WITH RINGS
 * ==========================
 * Noughts and crosses against Kai. Nine pegs in a square, you take turns to throw a ring. A peg belongs to whoever gets
 * a ring on it first. Three of your rings in a row, in any direction, and you win.
 *
 *   aim ----> fly ----> aim (the other one) ----> ... ----> over ----> gather ----> aim
 *                                                 somebody has three,    Maya collects
 *                                                 or all pegs are taken  the rings
 *
 * YOUR THROW: A and D pick one of the three lanes. Hold W, and a circle runs along that lane, away from you and back. It
 * shows where the ring would land if you let go now. So a throw is one decision (which peg?) and one moment (now!).
 *
 * Kai and Maya play all day long. When you join in you take Maya's place.
 *
 * The pegs are numbered row by row, starting with the one that is nearest to you on the left:
 *
 *     6 7 8
 *     3 4 5
 *     0 1 2
 *   (you, Kai)
 */
type Phase = 'aim' | 'fly' | 'over' | 'gather';
type Side = 0 | 1; // 0 = you, or Maya. 1 = Kai

export interface Ring extends Thing { side: Side; peg: number } // which peg it is on, or -1

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const PEGS = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const WORTH = [2, 1, 2, 1, 3, 1, 2, 1, 2]; // the middle is in four lines, a corner in three, the others in two
const other = (side: Side): Side => (side ? 0 : 1);
const any = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

export class RingToss implements ThrowGame {
  readonly pitch = new Pitch(1);
  readonly maya = new Beachgoer(704);
  readonly kai = new Beachgoer(703);
  /** Nine for the pegs, and the last few that missed. */
  readonly rings: Ring[] = [];
  readonly swings: Swing[] = [{ back: 0, since: 9 }, { back: 0, since: 9 }];
  /** Whose ring is on each peg, or null. */
  readonly owner: (Side | null)[] = PEGS.map(() => null);
  /** The three pegs that won. */
  row: number[] | null = null;
  joined = false;
  won = false;
  verdict = '';
  phase: Phase = 'aim';
  turn: Side = 0;
  /** The one you point at: -1 left, 0 middle, 1 right. */
  lane = 0;
  /** Metres ahead of you where the ring would land now. */
  reach = tuning.rings.sweep[0];
  /** And how far off the middle of the lane: a hand is never quite still. */
  drift = 0;

  private clock = 0; // seconds in this phase
  private playing = 0; // seconds since you joined
  private held = 0; // seconds W is down
  private ready = false; // W was up since it became your turn
  private steered = 0;
  private wind = Math.random() * 99;
  private goal: Place = { a: 0, c: 0 }; // where Kai or Maya are going to throw
  private when = 0;
  private starter: Side = 0;
  private flying: Ring | null = null;
  private picked = false;
  private news: ThrowNews[] = [];

  constructor() {
    const { thick, pool } = tuning.rings;
    for (let i = 0; i < pool; i++) this.rings.push({ ...makeThing(thick / 2), side: 0, peg: -1 });
  }

  takeNews() {
    return this.news.splice(0);
  }

  // ---------------------------------------------------------- where everything is

  /** Where a peg stands. */
  peg(i: number): Place {
    const { near, apart } = tuning.rings;
    return { a: near + Math.floor(i / 3) * apart, c: ((i % 3) - 1) * apart };
  }

  get place(): Place {
    return this.spot(0);
  }

  spot(side: Side): Place {
    return { a: 0, c: side ? -tuning.rings.players / 2 : tuning.rings.players / 2 };
  }

  /** Where your ring would land. */
  get target(): Place {
    return { a: this.reach, c: this.lane * tuning.rings.apart + this.drift };
  }

  /** The free peg your ring would go over, if you let go now. */
  get lucky() {
    const { target } = this;
    return PEGS.find((i) => this.owner[i] === null && this.far(target, this.peg(i)) < tuning.rings.inner) ?? -1;
  }

  private far(p: Place, q: Place) {
    return Math.hypot(p.a - q.a, p.c - q.c);
  }

  /** You turn to the lane that you pick. */
  get facing() {
    if (!this.joined || this.turn === 1) return 0;
    return this.towards(0, { a: this.peg(4).a, c: this.lane * tuning.rings.apart });
  }

  private towards(side: Side, { a, c }: Place) {
    const from = this.spot(side);
    return Math.atan2(c - from.c, a - from.a);
  }

  get swing() {
    return this.swings[0];
  }

  get aiming() {
    return this.joined && this.phase === 'aim' && this.turn === 0;
  }

  get standing() {
    if (this.phase !== 'aim' && this.phase !== 'fly') return '';
    return this.turn ? "Kai's turn" : '<b>Your turn</b>';
  }

  /** It stays where it is: from here you see all the pegs. */
  get view(): View {
    const { viewBack, viewUp } = tuning.rings;
    return { eye: { a: -viewBack, c: 0, up: viewUp }, at: { a: this.peg(1).a, c: 0, up: tuning.rings.viewAt } };
  }

  // ---------------------------------------------------------- coming and going

  near(x: number, z: number) {
    const at = ringsNear(z);
    return Math.hypot(tuning.coast.shore + at.inland - x, at.z - z) < tuning.rings.reach;
  }

  join(z: number) {
    this.find(z);
    this.joined = true;
    this.won = false;
    this.playing = this.lane = 0;
    this.starter = 0;
    this.news.length = 0;
    this.begin();
    this.stand();
    for (const p of [this.maya, this.kai]) p.jump(); // the picture cuts here anyway
  }

  leave() {
    if (!this.joined) return;
    this.joined = false;
    this.verdict = '';
    this.go('gather');
  }

  private find(z: number) {
    const at = ringsNear(z);
    const start = at.z - this.pitch.dir * tuning.rings.middle;
    if (start === this.pitch.z) return;
    this.pitch.x = at.inland;
    this.pitch.z = start;
    this.begin();
    this.stand();
    for (const p of [this.maya, this.kai]) p.jump();
  }

  private go(phase: Phase) {
    this.phase = phase;
    this.clock = 0;
    this.picked = false;
  }

  /** All pegs free. */
  private begin() {
    this.owner.fill(null);
    this.row = null;
    this.verdict = '';
    for (const r of this.rings) Object.assign(r, { state: 'gone', peg: -1 });
    this.next(this.starter);
  }

  // ---------------------------------------------------------- the game

  update(dt: number, z: number, keys: ThrowKeys, sway: number) {
    if (!this.joined) this.find(z);
    this.clock += dt;
    this.playing += dt;
    for (const s of this.swings) s.since += dt;
    this.stand();
    for (const p of [this.maya, this.kai]) {
      p.walk(dt);
      p.tick(dt);
    }
    this[this.phase](dt, keys, sway);
    // What it is all about, once, when you join.
    if (this.joined && this.phase !== 'over') this.verdict = this.playing < tuning.rings.introTime ? 'Get three in a row' : '';
    this.watch();
  }

  private next(side: Side) {
    this.turn = side;
    this.go('aim');
    // The next ring. If there are none left, the one that missed first.
    const ring = this.rings.find((r) => r.state === 'gone') ?? this.rings.find((r) => r.peg < 0)!;
    this.rings.push(...this.rings.splice(this.rings.indexOf(ring), 1)); // the oldest stay in front
    Object.assign(ring, { side, peg: -1, state: 'hand', va: 0, vc: 0, vy: 0 });
    this.flying = ring;
    this.held = 0;
    this.ready = false;
    this.reach = tuning.rings.sweep[0];
    if (!this.joined || side === 1) this.think(side);
  }

  private aim(dt: number, keys: ThrowKeys, sway: number) {
    const swing = this.swings[this.turn];
    if (!this.aiming) {
      swing.back = clamp((this.clock - this.when + 0.75) / 0.7, 0, 1);
      if (this.clock > this.when && (this.joined ? this.kai.there() : this.settled)) this.shoot(this.goal);
      return;
    }
    const { fill, sweep, tremble } = tuning.rings;
    this.wind += dt;
    this.drift = tremble * sway * (Math.sin(this.wind * 1.7) + 0.6 * Math.sin(this.wind * 3.9));
    // One press, one lane.
    if (keys.steer && !this.steered && !this.held) this.lane = clamp(this.lane + Math.sign(keys.steer), -1, 1);
    this.steered = keys.steer;
    if (keys.up && this.ready) {
      this.held += dt;
      const way = (this.held / fill) % 2;
      swing.back = way < 1 ? way : 2 - way;
      this.reach = lerp(sweep[0], sweep[1], swing.back);
    } else if (!keys.up) {
      if (this.held > tuning.throwing.shortest) return this.shoot(this.target);
      this.held = 0;
      this.ready = true;
    }
  }

  private get settled() {
    return this.kai.there() && this.maya.there();
  }

  private shoot(goal: Place) {
    const { turn } = this;
    const { up, pegHigh } = tuning.rings;
    launchTo(this.flying!, goal, this.spot(turn), this.pitch, up, pegHigh);
    Object.assign(this.swings[turn], { back: 0, since: 0 });
    this.news.push('throw');
    this.go('fly');
  }

  private fly(dt: number) {
    const ring = this.flying!;
    const before = { ...ring };
    if (move(ring, this.pitch, tuning.rings.ring, dt)) this.news.push('land');
    if (ring.state === 'air' && ring.vy < 0) this.meetPegs(ring, before);
    if (ring.peg >= 0) this.slide(ring, dt);
    if (isMoving(ring) || this.clock < 1.4) return;
    // Three in a row?
    this.row = LINES.find((line) => line.every((i) => this.owner[i] === this.turn)) ?? null;
    if (this.row || !this.owner.includes(null)) return this.end();
    this.next(other(this.turn));
  }

  /** A ring counts if it comes DOWN over a free peg: when it passes the top, the peg has to be inside the ring. */
  private meetPegs(ring: Ring, before: Thing) {
    const { pegHigh, inner, outer, thick } = tuning.rings;
    for (const i of PEGS) {
      const { a, c } = this.peg(i);
      const top = this.pitch.ground(a, c) + pegHigh + (this.owner[i] === null ? 0 : thick);
      if (before.y < top || ring.y >= top) continue;
      // Exactly where it was at that height, somewhere between the last step and this one.
      const t = (before.y - top) / (before.y - ring.y);
      const d = Math.hypot(lerp(before.a, ring.a, t) - a, lerp(before.c, ring.c, t) - c);
      if (d > outer) continue;
      if (d < inner && this.owner[i] === null) {
        this.owner[i] = ring.side;
        Object.assign(ring, { peg: i, state: 'sand', va: 0, vc: 0 });
        this.news.push('on');
        if (ring.side) this.kai.now.laugh = 1.2;
      } else {
        // On the edge, or somebody was here first: it hops off.
        Object.assign(ring, { va: ring.va * 0.25, vc: (d < inner ? any([-1, 1]) : Math.sign(ring.c - c)) * 0.9, vy: 1.4 });
        this.news.push('clack');
      }
      return;
    }
  }

  /** Down the peg, onto the sand. */
  private slide(ring: Ring, dt: number) {
    const { a, c } = this.peg(ring.peg);
    ring.y = Math.max(this.pitch.ground(a, c) + tuning.rings.thick / 2, ring.y - 3.2 * dt);
    ring.a += (a - ring.a) * Math.min(1, 5 * dt);
    ring.c += (c - ring.c) * Math.min(1, 5 * dt);
  }

  private end() {
    this.go('over');
    if (!this.joined) return;
    if (!this.row) {
      this.verdict = 'A draw. Once more!';
      return;
    }
    this.won = this.turn === 0;
    this.verdict = this.won ? 'You win!' : 'Kai wins';
    this.news.push(this.won ? 'won' : 'out');
    (this.won ? this.maya : this.kai).now.laugh = 2.5;
  }

  private over() {
    if (this.clock < tuning.rings.overTime) return;
    if (this.joined && this.row) return this.leave();
    this.starter = other(this.starter);
    this.go('gather');
  }

  /** Maya fetches the rings. */
  private gather() {
    const { maya } = this;
    if (!this.picked) {
      if (this.clock < 0.3 || (!maya.there() && this.clock < 9)) return;
      this.picked = true;
      this.clock = 0;
      return;
    }
    const t = clamp(this.clock / tuning.rings.pickTime, 0, 1);
    maya.bend = Math.min(1, Math.sin(t * Math.PI) * 1.6);
    this.rings.forEach((r, i) => {
      if (t > 0.3 + (i / this.rings.length) * 0.4) r.state = 'gone';
    });
    if (t < 1) return;
    maya.bend = 0;
    this.begin();
  }

  // ---------------------------------------------------------- how Kai thinks

  /**
   * Win if you can, stop the other one if you must, and otherwise take a good peg. Now and then somebody does not pay
   * attention. And knowing where to throw is not the same as hitting it.
   */
  private think(side: Side) {
    const { mind, miss, idleMiss } = tuning.rings;
    const free = PEGS.filter((i) => this.owner[i] === null);
    let peg = any(free);
    if (Math.random() < mind) {
      const best = Math.max(...free.map((i) => this.worth(i, side)));
      peg = any(free.filter((i) => this.worth(i, side) === best));
    }
    const [along, across] = this.joined ? miss : idleMiss;
    const { a, c } = this.peg(peg);
    this.goal = { a: a + bell() * along, c: c + bell() * across };
    this.when = lerp(1.1, 1.8, Math.random());
  }

  /** How good a free peg is. */
  private worth(peg: number, side: Side) {
    let sum = WORTH[peg];
    for (const line of LINES) {
      if (!line.includes(peg)) continue;
      const mine = line.filter((i) => this.owner[i] === side).length;
      const theirs = line.filter((i) => this.owner[i] === other(side)).length;
      if (mine === 2) sum += 1000;
      else if (theirs === 2) sum += 100;
      else if (theirs === 0) sum += mine * 4;
    }
    return sum;
  }

  // ---------------------------------------------------------- where they stand, what they look at

  private stand() {
    const { kai, maya, pitch } = this;
    const send = (p: Beachgoer, place: Place, facing: number) => {
      const { x, z } = pitch.toBeach(place);
      p.goX = x;
      p.goZ = z;
      p.face = pitch.yaw - facing;
    };
    const lane = (side: Side) => (this.phase === 'aim' && this.turn === side ? this.towards(side, this.goal) : 0);
    send(kai, this.spot(1), lane(1));
    const middle = this.peg(4);
    if (this.phase === 'gather') send(maya, { a: middle.a - 0.5, c: middle.c + 0.5 }, 0);
    else if (this.joined) send(maya, { a: middle.a, c: middle.c + tuning.rings.apart + 1.5 }, -Math.PI / 2);
    else send(maya, this.spot(0), lane(0));
  }

  private watch() {
    const { pitch, kai, maya, flying } = this;
    const up = this.phase === 'fly' && flying;
    const { x, z } = pitch.toBeach(up ? flying : this.peg(4));
    for (const p of [kai, maya]) p.lookAt(x, z, up ? Math.max(0, flying.y - pitch.ground(flying.a, flying.c)) : 0.3);
    kai.swing = this.swings[1];
    maya.swing = this.joined ? null : this.swings[0];
  }
}
