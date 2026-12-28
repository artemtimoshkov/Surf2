import { tuning } from '../tuning';
import { clamp, hash, lerp } from '../utils/math';
import type { Ball, Beachgoer, Party } from './beachLife';

/**
 * THE BEACH BALL GAME
 * ===================
 * You join a party that plays ball. Whoever drops it is out, and the last one standing wins.
 *
 *   gather ----> rally ----> dropped ----> gather, with one player less
 *   everybody    the ball    it touched        |
 *   to their     goes round  the sand          +--> over: you dropped it, or nobody else is left
 *   place
 *
 * A RALLY is one flight after the other. The ball follows the path of anything you throw: an even pace over
 * the ground, and up and down under gravity. A flight of T seconds that ends as high as it began goes up by
 * g * T * T / 8. So we only choose T, and a fast ball is a flat one all by itself.
 *
 * YOUR TURN: the ball comes in high, low, left or right of you, and each of those has its own key. `left` is the
 * number of seconds until it is in your hands:
 *
 *        key shows                   |<- window ->|<- window ->|
 *   -----+---------------------------+------------+------------+----> time
 *        any wrong or early press: missed         left = 0        after this: too late
 *
 * HEAT makes it hard. It goes from 0 to 1 while the ball stays up, and with it everything goes from its first to its
 * second value in `tuning.ball`: faster flights, a smaller window, less time to read the key. The others feel it too, so
 * they start to make mistakes, most of all when you hit the ball just right.
 *
 * Places are measured like in beachLife.ts: x from the waterline up the beach, z along the coast, y above the sand.
 */
export type BallKey = 'up' | 'left' | 'down' | 'right';
const KEYS: BallKey[] = ['up', 'left', 'down', 'right'];

/** Where the ball comes to you for each key, in body metres: to the right, up, and in front. */
export const REACH: Record<BallKey, { right: number; up: number; front: number }> = {
  up: { right: 0, up: 1.95, front: 0.2 },
  left: { right: -0.6, up: 1.3, front: 0.35 },
  right: { right: 0.6, up: 1.3, front: 0.35 },
  down: { right: 0, up: 0.72, front: 0.5 },
};

/** On a left the picture is mirrored, and so are these two. Works both ways: from the screen to the world and back. */
export const mirrored = (key: BallKey, dir: number): BallKey => (dir === 1 ? key : key === 'left' ? 'right' : key === 'right' ? 'left' : key);

export type BallNews = 'hit' | 'smash' | 'thud' | 'out' | 'won';
type Phase = 'off' | 'gather' | 'rally' | 'dropped' | 'over';
/** One of the party, or you. */
type Mate = Beachgoer | 'you';

interface Spot { x: number; y: number; z: number }
interface Flight { from: Spot; to: Spot; time: number; age: number; taker: Mate; missed: boolean }

const mix = (now: number, [first, last]: readonly number[]) => lerp(first, last, now);

export class BeachBall {
  phase: Phase = 'off';
  /** The key that sends the ball back. Means nothing unless `asking`. */
  key: BallKey = 'up';
  /** What the HUD has to say, once it is over. */
  verdict = '';
  won = false;
  /** Where you stand, in this game's own places, and which way you face. */
  readonly place = { x: 0, z: 0, heading: 0 };
  /** Your last touch: which key, how many seconds ago, and was it just right? */
  touch: { key: BallKey; age: number; perfect: boolean } = { key: 'up', age: 9, perfect: false };

  private party!: Party;
  private ring: Mate[] = []; // those still in, in the order in which they stand
  private flight: Flight | null = null;
  private speed: Spot = { x: 0, y: 0, z: 0 }; // of a ball that nobody caught
  private server!: Beachgoer;
  private clock = 0; // seconds in this phase
  private hits = 0; // since the start, but some are forgotten after a drop
  private sinceYou = 0; // flights that went to somebody else
  private pressure = false; // you hit the last one just right
  private news: BallNews[] = [];

  get playing() {
    return this.phase !== 'off';
  }

  /** 0 = nice and easy, 1 = as hard as it gets. */
  get heat() {
    return 1 - Math.exp(-this.hits / tuning.ball.heatHits);
  }

  /** Seconds each side of the right moment. */
  get window() {
    return mix(this.heat, tuning.ball.window);
  }

  /** Seconds until the ball is in your hands. Negative = late. */
  get left() {
    return this.flight ? this.flight.time - this.flight.age : Infinity;
  }

  /** Is the ball on its way to you, and may you see the key already? */
  get asking() {
    return this.yours && this.left < mix(this.heat, tuning.ball.readTime);
  }

  /** Coming to you, key or no key. */
  get yours() {
    return this.phase === 'rally' && this.flight?.taker === 'you' && !this.flight.missed;
  }

  get ball(): Ball | null {
    return this.playing ? this.party.ball : null;
  }

  /** What happened since you last asked. */
  takeNews() {
    return this.news.splice(0);
  }

  // ---------------------------------------------------------- coming and going

  /** You walk up to `party` from (x, z) and want to play. */
  join(party: Party, x: number, z: number) {
    this.party = party;
    party.match = true;
    this.ring = ['you', ...party.people];
    this.hits = this.sinceYou = 0;
    this.pressure = this.won = false;
    this.verdict = '';
    this.touch.age = 9;
    // You stand on the side you came from.
    const { middle } = party;
    const angle = Math.atan2(x - middle.x, z - middle.z);
    this.place.x = middle.x + Math.sin(angle) * tuning.ball.ring;
    this.place.z = middle.z + Math.cos(angle) * tuning.ball.ring;
    this.place.heading = Math.atan2(Math.sin(angle), -Math.cos(angle)); // towards the middle, see player.ts
    this.gather();
  }

  /** You go, they play on. */
  leave() {
    if (!this.playing) return;
    this.phase = 'off';
    this.flight = null;
    this.party.playOn();
  }

  private go(phase: Phase) {
    this.phase = phase;
    this.clock = 0;
  }

  /** Everybody spreads out evenly. You stay where you are. */
  private gather() {
    const { ring, party, place } = this;
    const { middle } = party;
    const mine = Math.atan2(place.x - middle.x, place.z - middle.z);
    const angleOf = (p: Mate) => {
      if (p === 'you') return 0;
      const angle = Math.atan2(p.x - middle.x, p.z - middle.z) - mine;
      return ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    };
    // In the order in which they stand already, so that nobody has to cross the ring.
    ring.sort((a, b) => angleOf(a) - angleOf(b));
    ring.forEach((p, i) => {
      if (p !== 'you') this.send(p, mine + (i / ring.length) * Math.PI * 2, tuning.ball.ring);
    });
    const others = ring.filter((p): p is Beachgoer => p !== 'you');
    this.server = others[Math.floor(Math.random() * others.length)];
    this.go('gather');
  }

  private send(p: Beachgoer, angle: number, out: number) {
    const { middle } = this.party;
    p.goX = middle.x + Math.sin(angle) * out;
    p.goZ = middle.z + Math.cos(angle) * out;
  }

  // ---------------------------------------------------------- playing

  /** `tap`: the key you pressed in this very step. */
  update(dt: number, tap: BallKey | null) {
    if (!this.playing) return;
    this.clock += dt;
    this.touch.age += dt;
    const ball = (this.party.ball ??= { ...this.hands(this.server), fromX: 0, fromY: 0, fromZ: 0, toX: 0, toZ: 0, fly: 0, time: 1, to: 0 });
    if (this.phase === 'gather') this.waiting(ball, dt);
    else if (this.phase === 'rally') this.rally(ball, dt, tap);
    else {
      this.roll(ball, dt);
      const { pause, lostPause, wonPause } = tuning.ball;
      if (this.phase === 'dropped' && this.clock > pause) this.gather();
      if (this.phase === 'over' && this.clock > (this.won ? wonPause : lostPause)) return this.leave();
    }
    for (const p of this.party.people) {
      const { flight } = this;
      const mine = this.phase === 'rally' && flight?.taker === p;
      p.reach = mine ? clamp((flight!.age / flight!.time - 0.35) / 0.4, 0, flight!.missed ? 0.45 : 1) : +(this.phase === 'gather' && p === this.server);
      p.lookAt(ball.x, ball.z, ball.y);
      p.face = Math.atan2(ball.x - p.x, ball.z - p.z);
      if (Math.hypot(ball.x - p.x, ball.z - p.z) < 0.7) p.face = p.yaw; // straight over your head has no direction
    }
  }

  /** The server has the ball over their head, until everybody is ready. */
  private waiting(ball: Ball, dt: number) {
    const hands = this.hands(this.server);
    const ease = 1 - Math.exp(-6 * dt);
    ball.x = lerp(ball.x, hands.x, ease);
    ball.y = lerp(ball.y, hands.y, ease);
    ball.z = lerp(ball.z, hands.z, ease);
    const ready = this.ring.every((p) => p === 'you' || p.there());
    if (this.clock < tuning.ball.serveAfter || (!ready && this.clock < 6)) return;
    this.server.sinceHit = 0;
    this.news.push('hit');
    this.launch(this.server, ball);
  }

  private rally(ball: Ball, dt: number, tap: BallKey | null) {
    const flight = this.flight!;
    flight.age += dt;
    const { from, to, time, taker } = flight;
    const f = flight.age / time;
    ball.x = lerp(from.x, to.x, f);
    ball.z = lerp(from.z, to.z, f);
    ball.y = Math.max(tuning.beachLife.ballSize / 2, lerp(from.y, to.y, f) + ((tuning.ball.gravity * time * time) / 2) * f * (1 - f));

    if (taker === 'you') this.yourTurn(ball, tap);
    else if (f >= 1 && !flight.missed) {
      taker.sinceHit = 0;
      this.news.push('hit');
      this.launch(taker, ball);
    }
    if (this.flight === flight && flight.missed && f >= 1) this.drop(flight);
  }

  private yourTurn(ball: Ball, tap: BallKey | null) {
    const flight = this.flight!;
    if (flight.missed) return;
    const { left, window } = this;
    if (left < -window) return this.miss('Too late');
    if (!tap || !this.asking) return; // before you can see the key nothing counts
    this.touch = { key: tap, age: 0, perfect: false };
    if (tap !== this.key) return this.miss('Wrong key');
    if (left > window) return this.miss('Too early');
    const perfect = Math.abs(left) < window * tuning.ball.perfect;
    this.touch.perfect = this.pressure = perfect;
    this.news.push(perfect ? 'smash' : 'hit');
    this.launch('you', ball);
  }

  private miss(why: string) {
    this.verdict = why;
    this.flight!.missed = true;
  }

  /** `by` sends the ball to one of the others. */
  private launch(by: Mate, from: Spot) {
    const b = tuning.ball;
    const others = this.ring.filter((p) => p !== by);
    // You came to play, not to watch.
    const you = others.includes('you') && (others.length === 1 || this.sinceYou >= b.waitTurns || Math.random() < b.toYou);
    const rest = others.filter((p) => p !== 'you');
    const taker = you ? 'you' : rest[Math.floor(Math.random() * rest.length)];
    this.sinceYou = you ? 0 : this.sinceYou + 1;

    const { pressure } = this;
    this.pressure = false;
    this.hits++;
    const { heat } = this;
    const time = mix(heat, b.flight) * (pressure ? b.smash : 1);
    let missed = false;
    let to: Spot;
    if (taker === 'you') {
      const same = this.key;
      this.key = KEYS[Math.floor(Math.random() * KEYS.length)];
      if (this.key === same) this.key = KEYS[Math.floor(Math.random() * KEYS.length)]; // twice the same is rare
      to = this.yourHands(this.key);
    } else {
      const skill = lerp(0.7, 1.3, hash(taker.index + 5));
      missed = Math.random() < mix(heat, b.mistakes) * skill * (pressure ? b.smashMistakes : 1);
      to = this.hands(taker);
      if (missed) { // just past them
        const side = Math.random() < 0.5 ? -1 : 1;
        to.x += Math.cos(taker.yaw) * side * 0.75;
        to.z -= Math.sin(taker.yaw) * side * 0.75;
        to.y *= 0.8;
      }
    }
    this.flight = { from: { x: from.x, y: from.y, z: from.z }, to, time, age: 0, taker, missed };
    this.go('rally');
  }

  /** Over somebody's head, a little in front. */
  private hands(p: Beachgoer): Spot {
    return { x: p.x + Math.sin(p.yaw) * 0.25, y: 1.95 * tuning.people.size, z: p.z + Math.cos(p.yaw) * 0.25 };
  }

  /** Where the ball meets you. Forwards is (-sin, cos) of your heading, right is (-cos, -sin). */
  private yourHands(key: BallKey): Spot {
    const { x, z, heading } = this.place;
    const { right, up, front } = REACH[key];
    const { size } = tuning.people;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    return { x: x + (-sin * front - cos * right) * size, y: up * size, z: z + (cos * front - sin * right) * size };
  }

  // ---------------------------------------------------------- dropping it

  /** The ball is past them. From here it falls by itself. */
  private drop({ from, to, time, taker }: Flight) {
    const b = tuning.ball;
    // They still touched it, so it loses most of its pace.
    this.speed = { x: ((to.x - from.x) / time) * 0.4, z: ((to.z - from.z) / time) * 0.4, y: 0.5 };
    this.flight = null;
    this.hits *= b.coolDown;
    this.ring = this.ring.filter((p) => p !== taker);
    if (taker === 'you') {
      this.news.push('out');
      return this.go('over');
    }
    const { middle } = this.party;
    this.send(taker, Math.atan2(taker.x - middle.x, taker.z - middle.z) + 0.3, b.ring + 2);
    for (const p of this.party.people) if (p !== taker) p.now.laugh = 1.4;
    if (this.ring.length > 1) return this.go('dropped');
    this.won = true;
    this.verdict = 'You win!';
    this.news.push('won');
    this.go('over');
  }

  /** Bounce, bounce, roll. */
  private roll(ball: Ball, dt: number) {
    const { speed } = this;
    const floor = tuning.beachLife.ballSize / 2;
    speed.y -= tuning.ball.gravity * dt;
    ball.x += speed.x * dt;
    ball.y += speed.y * dt;
    ball.z += speed.z * dt;
    if (ball.y > floor) return;
    ball.y = floor;
    if (speed.y < -1.5) this.news.push('thud');
    speed.y = speed.y < -0.6 ? -speed.y * 0.55 : 0;
    const slow = Math.exp(-(speed.y ? 6 : 1.8) * dt); // sand
    speed.x *= slow;
    speed.z *= slow;
  }
}
