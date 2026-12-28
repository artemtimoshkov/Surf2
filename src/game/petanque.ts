import { tuning } from '../tuning';
import { clamp, lerp } from '../utils/math';
import { pitchNear } from '../wave/beach';
import { Beachgoer } from './beachLife';
import { Arm, behind, bell, closeTo, isMoving, launch, makeThing, move, Pitch, type Place, solve, type Swing, type Thing, type ThrowGame, type ThrowKeys, type ThrowNews, type View } from './throwing';

/**
 * PÉTANQUE
 * ========
 * Two players with three boules each, and a small wooden ball, the jack. Come as close to the jack as you can.
 *
 *   aim ----> roll ----> aim ----> ... ----> count ----> gather ----> aim
 *   whoever   until                          all six     somebody
 *   is next   it lies still                  are thrown  collects them   (or `over`: somebody has enough points)
 *
 * WHO IS NEXT: not in turns! Whoever is further from the jack throws, until they are closer or have no boules left.
 *
 * POINTS: only one player gets any. One for each of their boules that is closer than the best one of the other.
 *
 * Boules knock each other away, and the jack too. That is not bad luck, that is the game.
 *
 * Henri and Otto play all day long. When you join in you take Otto's place, and he fetches the boules.
 * How things fly and roll is in throwing.ts.
 */
type Phase = 'aim' | 'roll' | 'count' | 'gather' | 'over';
type Side = 0 | 1; // 0 = you, or Otto. 1 = Henri

export interface Boule extends Thing { side: Side }

const other = (side: Side): Side => (side ? 0 : 1);
const NAMES = ['You', 'Henri'];

export class Petanque implements ThrowGame {
  readonly pitch = new Pitch(-1);
  readonly arm = new Arm();
  readonly otto = new Beachgoer(701);
  readonly henri = new Beachgoer(702);
  readonly boules: Boule[] = [];
  readonly jack = makeThing(tuning.petanque.jackSize / 2);
  readonly swings: Swing[] = [{ back: 0, since: 9 }, { back: 0, since: 9 }];
  joined = false;
  won = false;
  verdict = '';
  points = [0, 0];
  /** Whose turn it is. */
  turn: Side = 0;
  phase: Phase = 'aim';
  /** The strengths that would be right, from and to: green on the bar. */
  sweet: [number, number] | null = null;
  readonly facing = 0;

  private clock = 0; // seconds in this phase
  private plan = { aim: 0, power: 0, at: 0 }; // what Henri or Otto are going to do, and when
  private starter: Side = 0;
  private picked = false;
  private from: Place = { a: 0, c: 0 }; // where the jack was, while it is put somewhere else
  private to: Place = { a: 0, c: 0 };
  private news: ThrowNews[] = [];

  constructor() {
    const { each, size } = tuning.petanque;
    for (let i = 0; i < each * 2; i++) this.boules.push({ ...makeThing(size / 2), side: (i % 2) as Side });
  }

  takeNews() {
    return this.news.splice(0);
  }

  // ---------------------------------------------------------- for the picture

  get place(): Place {
    return this.spot(0);
  }

  get swing() {
    return this.swings[0];
  }

  get aiming() {
    return this.joined && this.phase === 'aim' && this.turn === 0 && this.clock > 0.5;
  }

  get standing() {
    return `You <b>${this.points[0]}</b> : <b>${this.points[1]}</b> Henri`;
  }

  get view(): View {
    // After a throw the camera goes along to see where it ends up.
    const watch = this.phase === 'roll' ? this.clock > 0.25 : this.phase === 'count' || (this.phase === 'gather' && !this.picked);
    return watch ? closeTo(this.jack) : behind(this.place, this.jack.a * 0.62);
  }

  private spot(side: Side): Place {
    return { a: 0, c: side ? -tuning.petanque.apart / 2 : tuning.petanque.apart / 2 };
  }

  // ---------------------------------------------------------- coming and going

  near(x: number, z: number) {
    const at = pitchNear(z);
    return Math.abs(tuning.coast.shore + at.inland - x) < tuning.petanque.reach && Math.abs(at.z - z) < tuning.petanque.length / 2 + 1.5;
  }

  join(z: number) {
    this.find(z);
    this.joined = true;
    this.won = false;
    this.verdict = '';
    this.points = [0, 0];
    this.starter = 0;
    this.news.length = 0;
    this.begin();
    this.stand();
    for (const p of [this.otto, this.henri]) p.jump(); // the picture cuts here anyway
  }

  /** You go, and Otto takes over again. */
  leave() {
    if (!this.joined) return;
    this.joined = false;
    this.verdict = '';
    this.points = [0, 0];
    this.go('gather');
  }

  /** The pitch near you. */
  private find(z: number) {
    const at = pitchNear(z);
    const start = at.z - (this.pitch.dir * tuning.petanque.length) / 2 + this.pitch.dir;
    if (start === this.pitch.z) return;
    this.pitch.x = at.inland;
    this.pitch.z = start;
    this.begin();
    this.stand();
    for (const p of [this.otto, this.henri]) p.jump();
  }

  private go(phase: Phase) {
    this.phase = phase;
    this.clock = 0;
    this.picked = false;
  }

  /** All boules back to their owners, and the jack somewhere new. */
  private begin(jack = this.anywhere()) {
    Object.assign(this.jack, jack, { state: 'sand', va: 0, vc: 0, y: this.pitch.ground(jack.a, jack.c) + this.jack.radius });
    this.boules.forEach((b, i) => {
      const { a, c } = this.spot(b.side);
      // They wait on the sand next to your feet.
      Object.assign(b, { state: 'waiting', a: a + 0.25 + 0.27 * (i >> 1), c: c + (b.side ? -0.72 : 0.72), va: 0, vc: 0 });
      b.y = this.pitch.ground(b.a, b.c) + b.radius;
    });
    this.next(this.starter);
  }

  private anywhere(): Place {
    const { jackFrom, jackTo, jackSide } = tuning.petanque;
    return { a: lerp(jackFrom, jackTo, Math.random()), c: lerp(-jackSide, jackSide, Math.random()) };
  }

  // ---------------------------------------------------------- the game

  /** `z`: where you are along the coast. */
  update(dt: number, z: number, keys: ThrowKeys, sway: number) {
    if (!this.joined) this.find(z);
    this.clock += dt;
    for (const s of this.swings) s.since += dt;
    this.stand();
    for (const p of [this.otto, this.henri]) {
      p.walk(dt);
      p.tick(dt);
    }
    this[this.phase](dt, keys, sway);
    this.watch();
  }

  private aim(dt: number, keys: ThrowKeys, sway: number) {
    const swing = this.swings[this.turn];
    if (this.joined && this.turn === 0) {
      if (this.clock < 0.5) return;
      const threw = this.arm.update(dt, keys, sway);
      if (this.arm.swinging) swing.back = this.arm.power;
      if (threw) this.shoot(this.arm.aim, this.arm.power);
      return;
    }
    // Look, swing back, throw.
    const { plan, clock } = this;
    swing.back = clamp((clock - plan.at + 0.75) / 0.7, 0, 1);
    if (clock > plan.at && (this.joined || this.settled)) this.shoot(plan.aim, plan.power);
  }

  /** Are both back in their places? */
  private get settled() {
    return this.henri.there() && this.otto.there();
  }

  private shoot(aim: number, power: number) {
    const { turn } = this;
    const boule = this.inHand!;
    launch(boule, this.spot(turn), this.pitch, tuning.petanque.boule, aim, power);
    this.swings[turn].since = 0;
    this.news.push('throw');
    this.go('roll');
  }

  /** The boule that is thrown next. */
  get inHand() {
    return this.boules.find((b) => b.state === 'hand');
  }

  private roll(dt: number) {
    this.swings[this.turn].back = 0;
    // In small steps, so that nothing jumps over anything.
    for (let i = 0; i < 2; i++) this.physics(dt / 2);
    if ([...this.boules, this.jack].some(isMoving) || this.clock < 1.2) return;
    const left = [0, 1].map((side) => this.boules.filter((b) => b.side === side && b.state === 'waiting').length);
    if (left[0] + left[1] === 0) return this.finish();
    // Whoever is further away goes next, if they can.
    const thrown = this.boules.some((b) => b.state === 'sand' && b.side !== this.turn);
    const closest = this.ranking[0].side;
    const wish = thrown ? other(closest) : other(this.turn);
    this.next(left[wish] ? wish : other(wish));
  }

  private next(side: Side) {
    this.turn = side;
    this.go('aim');
    const boule = this.boules.find((b) => b.side === side && b.state === 'waiting')!;
    boule.state = 'hand';
    this.arm.raise();
    const { boule: kind, size, sweet } = tuning.petanque;
    if (this.joined && side === 0) {
      // Green on the bar: strong enough to end up this close to the jack.
      const right = solve(this.jack, this.spot(0), this.pitch, kind, size / 2).power;
      this.sweet = [right - sweet, right + sweet];
    } else {
      this.sweet = null;
      this.think(side);
    }
  }

  /** Henri and Otto know the perfect throw. Their hands do not. */
  private think(side: Side) {
    const p = tuning.petanque;
    const [aimOff, powerOff] = this.joined ? p.henri : p.idle;
    const best = this.ranking[0];
    // The other one is very close: knock them away.
    const attack = best && best.side !== side && this.toJack(best) < p.shootAt && Math.random() < p.shootChance;
    const { aim, power } = solve(attack ? best : this.jack, this.spot(side), this.pitch, p.boule, p.size / 2, attack ? 0 : null);
    this.plan = { aim: aim + bell() * aimOff, power: clamp(power + bell() * powerOff, 0, 1), at: lerp(1.3, 2, Math.random()) };
  }

  /** All six are thrown: who gets how many points? */
  private finish() {
    this.go('count');
    const ranking = this.ranking;
    const side = ranking[0].side;
    const best = ranking.findIndex((b) => b.side !== side);
    const points = best < 0 ? ranking.length : best;
    this.starter = side;
    if (!this.joined) return;
    this.points[side] += points;
    this.verdict = `${points} ${points === 1 ? 'point' : 'points'} for ${side ? NAMES[1] : 'you'}`;
    this.news.push(side ? 'lost' : 'point');
    (side ? this.henri : this.otto).now.laugh = 1.5;
    if (this.points[side] < tuning.petanque.points) return;
    this.won = side === 0;
    this.news.push(this.won ? 'won' : 'out');
    this.verdict = this.won ? 'You win!' : 'Henri wins';
    this.go('over');
  }

  /** Those that have been thrown, the closest first. */
  private get ranking() {
    return this.boules.filter((b) => b.state === 'sand').sort((a, b) => this.toJack(a) - this.toJack(b));
  }

  private toJack(b: Place) {
    return Math.hypot(b.a - this.jack.a, b.c - this.jack.c);
  }

  // ---------------------------------------------------------- between two rounds

  /** A moment to look at it. */
  private count() {
    if (this.clock < tuning.petanque.countTime) return;
    this.verdict = '';
    this.go('gather');
  }

  /** Somebody walks over, bends down for the boules, and puts the jack somewhere else. */
  private gather() {
    const { otto, jack } = this;
    if (!this.picked) {
      if (this.clock < 0.4 || (!otto.there() && this.clock < 9)) return;
      this.picked = true;
      this.clock = 0;
      this.from = { a: jack.a, c: jack.c };
      this.to = this.anywhere();
      jack.state = 'sand';
      return;
    }
    const { pickTime } = tuning.petanque;
    const t = clamp(this.clock / pickTime, 0, 1);
    otto.bend = Math.min(1, Math.sin(t * Math.PI) * 1.6);
    this.boules.forEach((b, i) => {
      if (t > 0.3 + i * 0.06 && b.state !== 'hand') b.state = 'gone';
    });
    // The jack rolls off to its new place.
    const roll = 1 - (1 - clamp((t - 0.6) / 0.4, 0, 1)) ** 2;
    jack.a = lerp(this.from.a, this.to.a, roll);
    jack.c = lerp(this.from.c, this.to.c, roll);
    jack.y = this.pitch.ground(jack.a, jack.c) + jack.radius;
    if (t < 1) return;
    otto.bend = 0;
    this.begin(this.to);
  }

  private over() {
    if (this.clock > tuning.petanque.overTime) this.leave();
  }

  // ---------------------------------------------------------- where they stand, what they look at

  private stand() {
    const { pitch, otto, henri, jack } = this;
    const send = (p: Beachgoer, place: Place, yaw: number) => {
      const { x, z } = pitch.toBeach(place);
      p.goX = x;
      p.goZ = z;
      p.face = yaw;
    };
    send(henri, this.spot(1), pitch.yaw);
    const towards = (from: Place, to: Place) => {
      const [p, q] = [pitch.toBeach(from), pitch.toBeach(to)];
      return Math.atan2(q.x - p.x, q.z - p.z);
    };
    if (this.phase === 'gather') {
      // Next to the jack, on the side from which he comes.
      const by = { a: (this.picked ? this.from.a : jack.a) - (this.joined ? 0 : 0.7), c: (this.picked ? this.from.c : jack.c) + (this.joined ? 0.75 : 0) };
      send(otto, by, towards(by, this.picked ? this.from : jack));
    } else if (this.joined) {
      const aside = { a: tuning.petanque.jackTo - 0.8, c: tuning.petanque.width / 2 + 0.8 };
      send(otto, aside, towards(aside, jack));
    } else send(otto, this.spot(0), pitch.yaw);
  }

  /** Everybody looks at whatever moves, or at the jack. */
  private watch() {
    const { pitch } = this;
    const at = this.boules.find((b) => b.state === 'air') ?? this.boules.find(isMoving) ?? this.jack;
    const { x, z } = pitch.toBeach(at);
    const up = Math.max(0, at.y - pitch.ground(at.a, at.c));
    for (const p of [this.otto, this.henri]) p.lookAt(x, z, up);
    this.henri.swing = this.swings[1];
    this.otto.swing = this.joined ? null : this.swings[0];
  }

  // ---------------------------------------------------------- physics

  private physics(dt: number) {
    const p = tuning.petanque;
    const all = [...this.boules, this.jack];
    for (const t of all) {
      if (move(t, this.pitch, t === this.jack ? p.jack : p.boule, dt)) this.news.push('land');
      if (t.state !== 'sand' && t.state !== 'air') continue;
      // The wooden beams round the pitch send everything back.
      const side = p.width / 2 - t.radius;
      const end = p.length - 1 - t.radius;
      if (Math.abs(t.c) > side) [t.c, t.vc] = [Math.sign(t.c) * side, -t.vc * 0.35];
      if (t.a > end) [t.a, t.va] = [end, -t.va * 0.35];
    }
    const lying = all.filter((t) => t.state === 'sand');
    for (let i = 0; i < lying.length; i++) for (let k = i + 1; k < lying.length; k++) this.knock(lying[i], lying[k]);
  }

  /** Two that touch: push them apart, and swap the speed with which they came together. The jack weighs very little. */
  private knock(p: Thing, q: Thing) {
    const da = q.a - p.a;
    const dc = q.c - p.c;
    const d = Math.hypot(da, dc) || 0.001;
    const deep = p.radius + q.radius - d;
    if (deep <= 0) return;
    const { jackWeight, bounce } = tuning.petanque;
    const [mp, mq] = [p, q].map((t) => (t === this.jack ? jackWeight : 1));
    const [na, nc] = [da / d, dc / d];
    p.a -= (na * deep * mq) / (mp + mq);
    p.c -= (nc * deep * mq) / (mp + mq);
    q.a += (na * deep * mp) / (mp + mq);
    q.c += (nc * deep * mp) / (mp + mq);
    const closing = (p.va - q.va) * na + (p.vc - q.vc) * nc;
    if (closing <= 0) return;
    const push = ((1 + bounce) * closing) / (1 / mp + 1 / mq);
    p.va -= (push / mp) * na;
    p.vc -= (push / mp) * nc;
    q.va += (push / mq) * na;
    q.vc += (push / mq) * nc;
    if (closing > 0.3) this.news.push('clack');
  }
}
