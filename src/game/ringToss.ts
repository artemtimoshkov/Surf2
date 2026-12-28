import { tuning } from '../tuning';
import { clamp, lerp } from '../utils/math';
import { ringsNear } from '../wave/beach';
import { Beachgoer } from './beachLife';
import { Arm, behind, bell, closeTo, isMoving, launch, makeThing, move, Pitch, type Place, solve, type Swing, type Thing, type ThrowGame, type ThrowKeys, type ThrowNews, type View } from './throwing';

/**
 * RING TOSS
 * =========
 * Five rings, five pegs in the sand. Get a ring over four different pegs and you win.
 *
 *   aim ----> fly ----> aim ----> ... ----> over (you), or ----> gather ----> aim (Kai, who does this all day)
 *
 * A ring counts if it comes DOWN over a peg: in the moment it passes the top, the peg has to be inside the ring. If the
 * ring only touches the peg it bounces off. How things fly is in throwing.ts.
 */
type Phase = 'aim' | 'fly' | 'over' | 'gather';

export interface Ring extends Thing { peg: number } // which peg it is on, or -1

export class RingToss implements ThrowGame {
  readonly pitch = new Pitch(1);
  readonly arm = new Arm();
  readonly kai = new Beachgoer(703);
  readonly rings: Ring[] = [];
  readonly swing: Swing = { back: 0, since: 9 };
  readonly place: Place = { a: 0, c: 0 };
  joined = false;
  won = false;
  verdict = '';
  phase: Phase = 'aim';

  private kaiSwing: Swing = { back: 0, since: 9 };
  private clock = 0;
  private plan = { aim: 0, power: 0, at: 0 };
  private thrown = 0;
  private picked = false;
  private bands: { aim: number; power: number; wide: number }[] = []; // the perfect throw for each peg
  private news: ThrowNews[] = [];

  constructor() {
    for (let i = 0; i < tuning.rings.each; i++) this.rings.push({ ...makeThing(tuning.rings.thick / 2), peg: -1 });
  }

  takeNews() {
    return this.news.splice(0);
  }

  // ---------------------------------------------------------- for the picture

  get aiming() {
    return this.joined && this.phase === 'aim' && this.clock > 0.4;
  }

  /** How many pegs have a ring. */
  get score() {
    return new Set(this.rings.filter((r) => r.peg >= 0).map((r) => r.peg)).size;
  }

  get standing() {
    return `<b>${this.score}</b> of ${tuning.rings.need}`;
  }

  /** The strength for the free peg you are pointing at. */
  get sweet(): [number, number] | null {
    let best: (typeof this.bands)[number] | null = null;
    this.bands.forEach((band, i) => {
      if (this.rings.some((r) => r.peg === i)) return;
      if (!best || Math.abs(band.aim - this.arm.aim) < Math.abs(best.aim - this.arm.aim)) best = band;
    });
    const band = best as (typeof this.bands)[number] | null;
    return band && [band.power - band.wide, band.power + band.wide];
  }

  get view(): View {
    const { pegs } = tuning.rings;
    if (this.phase === 'fly' && this.clock > 0.3) return closeTo({ a: pegs[2][0], c: 0 });
    return behind(this.place, pegs[0][0]);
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
    this.verdict = '';
    this.news.length = 0;
    const { pegs, ring, inner, pegHigh } = tuning.rings;
    this.bands = pegs.map(([a, c]) => {
      const right = solve({ a, c }, this.place, this.pitch, ring, 0, pegHigh);
      // How much more strength takes it one ring further?
      const more = solve({ a: a + inner, c }, this.place, this.pitch, ring, 0, pegHigh);
      return { ...right, wide: Math.abs(more.power - right.power) };
    });
    this.begin();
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
    this.kai.jump();
  }

  private go(phase: Phase) {
    this.phase = phase;
    this.clock = 0;
    this.picked = false;
  }

  private begin() {
    this.thrown = 0;
    this.rings.forEach((r, i) => {
      // A pile next to your foot.
      Object.assign(r, { state: 'waiting', peg: -1, a: 0.2, c: 0.62, va: 0, vc: 0 });
      r.y = this.pitch.ground(r.a, r.c) + tuning.rings.thick * (tuning.rings.each - i - 0.5);
    });
    this.next();
  }

  // ---------------------------------------------------------- the game

  update(dt: number, z: number, keys: ThrowKeys, sway: number) {
    if (!this.joined) this.find(z);
    this.clock += dt;
    this.swing.since += dt;
    this.kaiSwing.since += dt;
    this.stand();
    this.kai.walk(dt);
    this.kai.tick(dt);
    this[this.phase](dt, keys, sway);
    this.watch();
  }

  private next() {
    this.go('aim');
    this.rings[this.thrown].state = 'hand';
    this.arm.raise();
    if (this.joined) return;
    // Kai knows how. Most of the time.
    const { pegs, ring, kai, pegHigh } = tuning.rings;
    const [a, c] = pegs[Math.floor(Math.random() * pegs.length)];
    const { aim, power } = solve({ a, c }, this.place, this.pitch, ring, 0, pegHigh);
    this.plan = { aim: aim + bell() * kai[0], power: clamp(power + bell() * kai[1], 0, 1), at: lerp(1.3, 2.1, Math.random()) };
  }

  private aim(dt: number, keys: ThrowKeys, sway: number) {
    if (this.joined) {
      if (this.clock < 0.4) return;
      const threw = this.arm.update(dt, keys, sway);
      if (this.arm.swinging) this.swing.back = this.arm.power;
      if (threw) this.shoot(this.swing, this.arm.aim, this.arm.power);
      return;
    }
    const { plan, clock } = this;
    this.kaiSwing.back = clamp((clock - plan.at + 0.75) / 0.7, 0, 1);
    if (clock > plan.at && this.kai.there()) this.shoot(this.kaiSwing, plan.aim, plan.power);
  }

  private shoot(swing: Swing, aim: number, power: number) {
    launch(this.rings[this.thrown], this.place, this.pitch, tuning.rings.ring, aim, power);
    swing.since = swing.back = 0;
    this.thrown++;
    this.news.push('throw');
    this.go('fly');
  }

  private fly(dt: number) {
    const ring = this.rings[this.thrown - 1];
    const high = ring.y;
    if (move(ring, this.pitch, tuning.rings.ring, dt)) this.news.push('land');
    if (ring.state === 'air' && ring.vy < 0) this.meetPegs(ring, high);
    else if (ring.peg >= 0) this.slide(ring, dt);
    if (isMoving(ring) || this.clock < 1.5) return;
    if (!this.joined) return this.thrown < tuning.rings.each ? this.next() : this.go('gather');
    const { need, each } = tuning.rings;
    if (this.score >= need) return this.end(true);
    // Not enough left to make it.
    if (this.score + each - this.thrown < need) return this.end(false);
    this.next();
  }

  /** Has it just come down past the top of a peg? `high` is where it was one step ago. */
  private meetPegs(ring: Ring, high: number) {
    const { pegs, pegHigh, inner, outer } = tuning.rings;
    pegs.forEach(([a, c], i) => {
      const top = this.pitch.ground(a, c) + pegHigh;
      const d = Math.hypot(ring.a - a, ring.c - c);
      if (high >= top && ring.y < top && d < inner) {
        ring.peg = i;
        ring.state = 'sand';
        ring.va = ring.vc = 0;
        this.news.push('on');
        this.kai.now.laugh = 1.2;
      } else if (ring.y < top && Math.abs(d - (inner + outer) / 2) < (outer - inner) / 2 + 0.03) {
        // Against the peg: off to the other side.
        const [na, nc] = [(ring.a - a) / d, (ring.c - c) / d];
        const out = d > inner ? 1 : -1;
        const into = -(ring.va * na + ring.vc * nc) * out;
        if (into <= 0) return;
        ring.va += na * out * into * 1.3;
        ring.vc += nc * out * into * 1.3;
        this.news.push('clack');
      }
    });
  }

  /** Down the peg, onto the sand or onto the ring that is there already. */
  private slide(ring: Ring, dt: number) {
    const [a, c] = tuning.rings.pegs[ring.peg];
    const below = this.rings.filter((r) => r !== ring && r.peg === ring.peg).length;
    ring.y = Math.max(this.pitch.ground(a, c) + tuning.rings.thick * (below + 0.5), ring.y - 3.2 * dt);
    ring.a += (a - ring.a) * Math.min(1, 5 * dt);
    ring.c += (c - ring.c) * Math.min(1, 5 * dt);
  }

  private end(won: boolean) {
    this.won = won;
    this.verdict = won ? 'You win!' : 'Not this time';
    this.news.push(won ? 'won' : 'out');
    this.go('over');
  }

  private over(dt: number) {
    const last = this.rings[this.thrown - 1];
    if (last.peg >= 0) this.slide(last, dt);
    if (this.clock > tuning.rings.overTime) this.leave();
  }

  /** Kai fetches the rings. */
  private gather() {
    const { kai } = this;
    if (!this.picked) {
      if (this.clock < 0.5 || (!kai.there() && this.clock < 9)) return;
      this.picked = true;
      this.clock = 0;
      return;
    }
    const t = clamp(this.clock / tuning.rings.pickTime, 0, 1);
    kai.bend = Math.min(1, Math.sin(t * Math.PI) * 1.6);
    this.rings.forEach((r, i) => {
      if (t > 0.3 + i * 0.07) r.state = 'gone';
    });
    if (t < 1) return;
    kai.bend = 0;
    this.begin();
  }

  // ---------------------------------------------------------- where Kai stands

  private stand() {
    const { kai, pitch } = this;
    const { pegs } = tuning.rings;
    const place = this.phase === 'gather' ? { a: pegs[0][0] - 0.5, c: 0 } : this.joined ? { a: pegs[3][0], c: 2.6 } : this.place;
    const { x, z } = pitch.toBeach(place);
    kai.goX = x;
    kai.goZ = z;
    const middle = pitch.toBeach({ a: pegs[3][0], c: 0 });
    kai.face = this.joined && this.phase !== 'gather' ? Math.atan2(middle.x - x, middle.z - z) : pitch.yaw;
  }

  private watch() {
    const { pitch, kai } = this;
    const ring = this.phase === 'fly' ? this.rings[this.thrown - 1] : null;
    const at = ring ?? { a: tuning.rings.pegs[3][0], c: 0, y: 0 };
    const { x, z } = pitch.toBeach(at);
    kai.lookAt(x, z, ring ? Math.max(0, ring.y - pitch.ground(ring.a, ring.c)) : 0.3);
    kai.swing = this.joined ? null : this.kaiSwing;
  }
}
