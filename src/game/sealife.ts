import type { Player } from '../player/player';
import { tuning } from '../tuning';
import { clamp, damp, hash, lerp, smoothstep } from '../utils/math';
import { depthAt } from '../wave/ground';
import type { Sea } from '../wave/sea';
import type { Wave } from '../wave/wave';
import type { Crowd } from './crowd';

const random = (min: number, max: number) => lerp(min, max, Math.random());
/** The short way round from one heading to another. */
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * LIFE IN THE SEA
 * ===============
 * Nobody here can hurt you, or be hurt. Three kinds, each with one simple idea:
 *
 *   shoals     A shoal is a point that drifts about, and every fish wants its own
 *              place near that point. Come close and a fish wants to be away from
 *              you more than it wants that. That is all it takes to look alive.
 *   turtles    Paddle along, and come up for air now and then.
 *   dolphins   A rare treat: two of them surf the wave in front of you for a while.
 *
 * All of them are shy. Fish and turtles swim away from anybody who comes near, and the
 * dolphins always stay a few metres ahead of you.
 *
 * The sea is endless, but you only ever see a few metres of what is under it. So
 * there is just one handful of animals, and while you are not looking, which is
 * whenever you are above water, it stays near you.
 *
 * Places are in the world (see sea.ts). Animals face `heading`, like the surfer does.
 */
export interface Fish {
  shoal: Shoal;
  /** Its own place in the shoal, in shoal sizes: -1..1 each way. */
  slot: [number, number, number];
  size: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
}

interface Shoal {
  kind: ShoalKind;
  /** Where it gathers: how far to the side of where you are heading, radians. */
  side: number;
  heading: number;
  speed: number;
  x: number; y: number; z: number;
}

interface ShoalKind {
  count: number;
  size: number; // length of a fish, m
  wide: number; // size of the whole shoal, m
  depth: number;
  color: string;
}
const KINDS: ShoalKind[] = [
  { count: 26, size: 0.55, wide: 2.6, depth: 3, color: '#ffd21f' },
  { count: 22, size: 0.5, wide: 2.4, depth: 2.3, color: '#ff7a2f' },
  { count: 24, size: 0.6, wide: 3.2, depth: 4.2, color: '#3f7bff' },
  { count: 9, size: 1.15, wide: 3.4, depth: 3.6, color: '#ff6fb5' },
  { count: 34, size: 0.4, wide: 4, depth: 2.6, color: '#e8f6ff' },
];

/** Something to get away from: which way, and how badly. `fear` is 0 when nobody is near, 1 when they are right here. */
interface Fright { away: number; fear: number }

export class Turtle {
  x = 0; y = 0; z = 0;
  heading = 0;
  speed = 1;
  /** Which way it swims when nobody is about. */
  private course = 0;
  /** Seconds until it needs air. */
  private air = 0;
  /** 0 = down below, 1 = head out of the water. */
  up = 0;

  constructor(private depth: number, private side: number) {}

  settle(player: Player) {
    const angle = player.heading + this.side + random(-0.3, 0.3);
    const away = random(12, 18);
    this.x = keepOut(player.x - Math.sin(angle) * away);
    this.z = player.z + Math.cos(angle) * away;
    this.course = this.heading = angle + random(1.2, 2) * Math.sign(this.side); // crossing in front of you
    this.y = -this.swimDepth;
    this.up = 0;
    this.air = random(3, tuning.life.turtleAir);
  }

  private get swimDepth() {
    return Math.min(this.depth, depthAt(this.x) - 0.8);
  }

  update(dt: number, { away, fear }: Fright, sea: Sea) {
    const l = tuning.life;
    if (fear > 0) this.course = away; // and it keeps going that way
    this.heading += turnTo(this.heading, this.course) * damp(0.8 + 2.5 * fear, dt);
    this.speed = lerp(this.speed, lerp(l.turtleSpeed, l.turtleFlee, Math.min(1, fear * 2.5)), damp(fear > 0 ? 3 : 0.8, dt));
    this.x = keepOut(this.x - Math.sin(this.heading) * this.speed * dt);
    this.z += Math.cos(this.heading) * this.speed * dt;

    // Up for a breath, but not in the middle of a wave, and not with people about.
    const water = sea.surface(this.x - sea.wave.x, this.z);
    this.air -= dt;
    if (this.air < -3) this.air = random(0.6, 1.2) * l.turtleAir;
    const rise = this.air < 0 && water < 1.2 && fear === 0;
    this.up = clamp(this.up + (rise ? dt : -dt) / 1.6, 0, 1);
    this.y = lerp(lerp(this.y, -this.swimDepth - fear, damp(1, dt)), water - 0.12, smoothstep(0, 1, this.up));
  }
}

/**
 * A dolphin surfs the wave with you. It glides just under the skin of the face, back
 * and fin out of the water, weaving up and down like you do. Once in a while it goes
 * for one long clean leap.
 *
 * We only decide where it is. Which way it points follows from how it moves: a dolphin
 * always looks where it is going. That is what makes it look like one.
 */
export class Dolphin {
  x = 0; y = 0; z = 0;
  /** Which way the nose points, and which way the back does. */
  nose = { x: 0, y: 0, z: 1 };
  back = { x: 0, y: 1, z: 0 };
  private speed = 0;
  private clock = 0;
  private leap = -1; // seconds since take-off, or -1
  private near = 0; // 0 = still deep down, 1 = up at the surface
  private u = 0;
  private slope = { du: 0, dz: 0 };

  /** `ahead`: metres in front of you. `behind`: seconds it does everything later than the first one. */
  constructor(private ahead: number, private behind: number) {}

  join(wave: Wave, player: Player, speed: number) {
    this.z = player.z + this.ahead + 14;
    this.speed = speed;
    this.clock = -this.behind;
    this.leap = -1;
    this.near = 0;
    this.u = this.line(wave);
    this.y = wave.height(this.u, this.z) - 4;
  }

  /** Where on the face: a slow swing between high and low. */
  private line(wave: Wave) {
    return wave.faceWidth * (0.5 + 0.17 * Math.sin(this.clock * tuning.life.dolphinWeave));
  }

  jump() {
    if (this.leap < 0) this.leap = 0;
  }

  /** Returns true when it breaks the surface, on the way out and on the way back in. */
  update(dt: number, wave: Wave, player: Player, playerSpeed: number, leaving: boolean): boolean {
    const l = tuning.life;
    this.clock += dt;
    this.near = clamp(this.near + (leaving ? -dt : dt) / 1.4, 0, 1);

    // Keep a few metres in front of you, and never let you catch up.
    const want = Math.max(player.z, wave.pocketZ) + this.ahead + (leaving ? 12 : 0);
    this.speed = lerp(this.speed, playerSpeed + clamp((want - this.z) * 0.9, -5, 12), damp(2.5, dt));
    this.z += this.speed * dt;
    const u = this.line(wave);

    // Gliding: back out of the water, rising and sinking a little. Leaping: one arc on top of that.
    const glide = -0.12 + 0.14 * Math.sin(this.clock * 2.4) - 4 * (1 - smoothstep(0, 1, this.near));
    let splash = false;
    let arc = 0;
    if (this.leap >= 0) {
      const before = this.leap;
      this.leap += dt;
      const t = this.leap / l.dolphinLeap;
      arc = Math.max(0, 4 * t * (1 - t)) * l.dolphinJump;
      splash = before === 0 || t >= 1;
      if (t >= 1) this.leap = -1;
    }
    const y = wave.height(u, this.z) + glide + arc;

    // The way it moves is the way it points. Along the wave counts for a bit less, so you see it tip up and over.
    const ease = damp(9, dt);
    const { nose, back, slope } = this;
    nose.x = lerp(nose.x, (u - this.u) / dt, ease);
    nose.y = lerp(nose.y, (y - this.y) / dt, ease);
    nose.z = lerp(nose.z, Math.max(5, this.speed * 0.7), ease);
    // Its back points away from the water: out of the face while surfing, straight up in the air.
    wave.gradient(u, this.z, slope);
    const free = arc > 0.4 ? 0.25 : 0.8;
    back.x = lerp(back.x, -slope.du * free, damp(5, dt));
    back.z = lerp(back.z, -slope.dz * free, damp(5, dt));
    this.u = u;
    this.x = wave.x + u;
    this.y = y;
    return splash;
  }
}

/** Animals keep off the beach. */
const keepOut = (x: number) => Math.min(x, tuning.coast.shore - 22);

export class SeaLife {
  readonly fish: Fish[] = [];
  readonly turtles = [new Turtle(2.7, 0.5), new Turtle(3.6, -0.7)];
  readonly pod = [new Dolphin(8.5, 0), new Dolphin(13.5, 0.7)];
  /** The wave they are on, while they are with you. */
  podWave: Wave | null = null;
  private shoals: Shoal[];
  private untilPod = 0; // seconds of riding
  private podTime = 0;
  private leaving = 0;
  private leaps = 0; // how many of the planned ones they have done
  private fright: Fright = { away: 0, fear: 0 };
  private lastZ = 0;
  private time = 0;

  constructor(private sea: Sea, private player: Player, private crowd: Crowd) {
    this.shoals = KINDS.map((kind, i) => ({ kind, side: (i - (KINDS.length - 1) / 2) * 0.55, heading: 0, speed: 0, x: 0, y: 0, z: 0 }));
    // The yellow ones straight ahead, so you find something on your very first dive.
    [this.shoals[0].side, this.shoals[2].side] = [this.shoals[2].side, this.shoals[0].side];
    let id = 0;
    for (const shoal of this.shoals) {
      for (let i = 0; i < shoal.kind.count; i++) {
        id++;
        const slot: Fish['slot'] = [hash(id * 1.3) * 2 - 1, hash(id * 5.7) * 2 - 1, hash(id * 9.1) * 2 - 1];
        this.fish.push({ shoal, slot, size: shoal.kind.size * lerp(0.75, 1.2, hash(id * 3.3)), x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
      }
    }
  }

  /** You are suddenly somewhere else. With `again` the dolphins do not start counting from the beginning. */
  reset(again = false) {
    this.podWave = null;
    if (!again) this.untilPod = tuning.life.dolphinsFirst;
    this.lastZ = this.player.z;
    for (const shoal of this.shoals) this.gather(shoal);
    for (const turtle of this.turtles) turtle.settle(this.player);
  }

  /**
   * `swimming`: you are free in the water. `riding`: you are up on a wave. `room`: with
   * nothing else going on beside you. Returns true when the dolphins arrive.
   */
  update(dt: number, swimming: boolean, riding: boolean, room: boolean): boolean {
    this.time += dt;
    if (swimming) {
      for (const shoal of this.shoals) this.drift(shoal, dt);
      for (const f of this.fish) this.swim(f, dt);
      for (const turtle of this.turtles) {
        if (this.lost(turtle)) turtle.settle(this.player);
        turtle.update(dt, this.frightAt(turtle, tuning.life.turtleSees), this.sea);
      }
    }
    const speed = clamp((this.player.z - this.lastZ) / Math.max(1e-4, dt), 0, 40);
    this.lastZ = this.player.z;
    return this.dolphins(dt, speed, riding, room);
  }

  /** Is there anybody within `sight` metres of here? You count, and so do the other surfers, who mostly sit still. */
  private frightAt(at: { x: number; z: number }, sight: number): Fright {
    const { fright, player } = this;
    fright.fear = 0;
    const look = (x: number, z: number, reach: number) => {
      const dx = at.x - x;
      const dz = at.z - z;
      const fear = 1 - Math.hypot(dx, dz) / reach;
      if (fear <= fright.fear) return;
      fright.fear = fear;
      fright.away = Math.atan2(-dx, dz);
    };
    look(player.x, player.z, sight);
    for (const b of this.crowd.buddies) if (b.state !== 'walking') look(b.x, b.z, sight * 0.5);
    return fright;
  }

  // ------------------------------------------------------------------- shoals

  /** Too far behind to matter? Under water you could see it go, so there it has to be much further. */
  private lost(at: { x: number; z: number }) {
    return Math.hypot(at.x - this.player.x, at.z - this.player.z) > (this.player.isUnder ? tuning.life.outOfSight : 26);
  }

  /** Put a whole shoal somewhere in front of you. */
  private gather(shoal: Shoal) {
    const { player } = this;
    const angle = player.heading + shoal.side + random(-0.2, 0.2);
    const away = player.isUnder ? tuning.life.outOfSight - 4 : random(14, 21);
    shoal.x = keepOut(player.x - Math.sin(angle) * away);
    shoal.z = player.z + Math.cos(angle) * away;
    shoal.y = -Math.min(shoal.kind.depth, depthAt(shoal.x) - 1);
    shoal.heading = random(0, Math.PI * 2);
    for (const f of this.fish) {
      if (f.shoal !== shoal) continue;
      [f.x, f.y, f.z] = this.placeOf(f);
      f.vx = f.vy = f.vz = 0;
    }
  }

  private drift(shoal: Shoal, dt: number) {
    if (this.lost(shoal)) return this.gather(shoal);
    const l = tuning.life;
    const { away, fear } = this.frightAt(shoal, l.shoalSees);
    shoal.heading += Math.sin(this.time * 0.3 + shoal.side * 5) * 0.5 * dt;
    if (fear > 0) shoal.heading += turnTo(shoal.heading, away) * damp(4, dt);
    shoal.speed = lerp(shoal.speed, lerp(l.shoalSpeed, l.shoalFlee, Math.min(1, fear * 2.5)), damp(2, dt));
    shoal.x = keepOut(shoal.x - Math.sin(shoal.heading) * shoal.speed * dt);
    shoal.z += Math.cos(shoal.heading) * shoal.speed * dt;
    shoal.y = lerp(shoal.y, -Math.min(shoal.kind.depth, depthAt(shoal.x) - 1), damp(0.5, dt));
  }

  /** Where this fish wants to be. Its place wanders a little, so the shoal keeps milling about. */
  private placeOf(f: Fish): [number, number, number] {
    const { shoal, slot } = f;
    const w = shoal.kind.wide;
    const t = this.time * 0.5 + slot[0] * 9;
    return [
      shoal.x + (slot[0] + 0.5 * Math.sin(t)) * w,
      Math.min(-0.9, shoal.y + (slot[1] + 0.3 * Math.sin(t * 1.3)) * w * 0.35),
      shoal.z + (slot[2] + 0.5 * Math.cos(t * 0.8)) * w,
    ];
  }

  private swim(f: Fish, dt: number) {
    const l = tuning.life;
    const { player } = this;
    const { shoal } = f;
    const [x, y, z] = this.placeOf(f);
    let ax = (x - f.x) * 1.2;
    let ay = (y - f.y) * 1.2;
    let az = (z - f.z) * 1.2;
    let top = l.fishSpeed + shoal.speed; // keep up with the others
    // Here comes that big thing with the board again!
    const dx = f.x - player.x;
    const dy = f.y - player.y;
    const dz = f.z - player.z;
    const gap = Math.hypot(dx, dy, dz);
    const fear = player.isUnder ? clamp(1 - gap / l.fishFear, 0, 1) : 0;
    if (fear > 0) {
      const flee = (fear * l.fishDash * 2) / Math.max(0.2, gap);
      ax += dx * flee;
      ay += dy * flee * 0.6;
      az += dz * flee;
      top = lerp(top, l.fishDash, Math.min(1, fear * 2));
    }
    const limit = Math.min(1, top / Math.max(0.01, Math.hypot(ax, ay, az)));
    const quick = damp(fear > 0 ? 9 : 2, dt);
    f.vx = lerp(f.vx, ax * limit, quick);
    f.vy = lerp(f.vy, ay * limit, quick);
    f.vz = lerp(f.vz, az * limit, quick);
    f.x += f.vx * dt;
    f.y = clamp(f.y + f.vy * dt, -depthAt(f.x) + 0.4, -0.7);
    f.z += f.vz * dt;
  }

  // ----------------------------------------------------------------- dolphins

  private dolphins(dt: number, speed: number, riding: boolean, room: boolean): boolean {
    const l = tuning.life;
    const { sea, player, pod } = this;
    if (!this.podWave) {
      if (!riding) return false;
      this.untilPod -= dt;
      if (this.untilPod > 0 || !room || sea.wave.breaking < 1 || sea.wave.x > l.dolphinsUntil - l.dolphinsStay * tuning.wave.travelSpeed) return false;
      this.podWave = sea.wave;
      this.podTime = this.leaving = this.leaps = 0;
      for (const d of pod) d.join(this.podWave, player, speed);
      return true;
    }
    this.podTime += dt;
    if (this.leaving > 0 || !riding || this.podTime > l.dolphinsStay || this.podWave.x > l.dolphinsUntil) this.leaving += dt;
    // One leaps, then the other, and the last one they do together.
    const plan = [[0], [1], [0, 1]];
    const at = [0.3, 0.52, 0.8];
    if (this.leaving === 0 && this.leaps < plan.length && this.podTime > at[this.leaps] * l.dolphinsStay) {
      for (const who of plan[this.leaps]) pod[who].jump();
      this.leaps++;
    }
    for (const d of pod) {
      if (d.update(dt, this.podWave, player, speed, this.leaving > 0)) player.splashes.push({ u: d.x - sea.wave.x, z: d.z, size: 0.22 });
    }
    if (this.leaving > 1.6) {
      this.podWave = null;
      this.untilPod = random(l.dolphinsMin, l.dolphinsMax);
    }
    return false;
  }
}
