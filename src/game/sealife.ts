import type { Player } from '../player/player';
import { tuning } from '../tuning';
import { clamp, damp, hash, lerp, smoothstep } from '../utils/math';
import { depthAt } from '../wave/ground';
import type { Sea } from '../wave/sea';
import type { Wave } from '../wave/wave';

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
 *   turtles    Paddle along, and come up for air now and then. Swim next to one and
 *              it goes your way for a while.
 *   dolphins   Join you on a wave, leap beside you, and go.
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
  /** Where it gathers: how far to the side of where you are heading, and how far off. */
  side: number;
  away: number;
  heading: number;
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
    const away = random(9, 17);
    this.x = keepOut(player.x - Math.sin(angle) * away);
    this.z = player.z + Math.cos(angle) * away;
    this.course = this.heading = angle + random(1.2, 2) * Math.sign(this.side); // crossing in front of you, not running off
    this.y = this.swimY;
    this.up = 0;
    this.air = random(3, tuning.life.turtleAir);
  }

  private get swimY() {
    return -Math.min(this.depth, depthAt(this.x) - 0.8);
  }

  update(dt: number, player: Player, sea: Sea) {
    const l = tuning.life;
    const dx = this.x - player.x;
    const dz = this.z - player.z;
    const gap = Math.hypot(dx, dz);
    const friends = player.isUnder && gap < l.turtleSees;
    this.heading += turnTo(this.heading, friends ? player.heading : this.course) * damp(1.3, dt);
    this.speed = lerp(this.speed, friends ? Math.max(l.turtleSpeed, player.speed * 0.9) : l.turtleSpeed, damp(1.2, dt));
    this.x -= Math.sin(this.heading) * this.speed * dt;
    this.z += Math.cos(this.heading) * this.speed * dt;
    // Side by side, not one inside the other.
    const push = (Math.max(0, l.turtleGap - gap) / Math.max(0.1, gap)) * damp(3, dt);
    this.x = keepOut(this.x + dx * push);
    this.z += dz * push;

    // Up for a breath, but not in the middle of a wave.
    const water = sea.surface(this.x - sea.wave.x, this.z);
    this.air -= dt;
    if (this.air < -3) this.air = random(0.6, 1.2) * l.turtleAir;
    const rise = this.air < 0 && water < 1.2 && !friends;
    this.up = clamp(this.up + (rise ? dt : -dt) / 1.6, 0, 1);
    this.y = lerp(lerp(this.y, this.swimY, damp(1, dt)), water - 0.12, smoothstep(0, 1, this.up));
  }
}

export class Dolphin {
  x = 0; y = 0; z = 0;
  /** Nose up, radians. */
  pitch = 0;
  /** Twirling round its own length, radians. */
  roll = 0;
  leaping = false;
  speed = 0;
  /** Where it is in its leap: 0..π is the way up and over, π..2π the way back under water. */
  private phase: number;
  private jumps = 0;

  /** `lane`: how far down the face or out in front it swims, in face widths. `ahead`: metres in front of you. */
  constructor(private lane: number, private ahead: number, private late: number) {
    this.phase = 0;
  }

  join(player: Player, speed: number) {
    this.z = player.z + this.ahead + 30; // they come from in front, under water
    this.speed = speed;
    this.phase = Math.PI + 0.3 - this.late;
    this.jumps = 0;
    this.leaping = false;
  }

  /** `leaving`: seconds since they had enough, or 0. Returns true when it breaks the surface, either way. */
  update(dt: number, wave: Wave, sea: Sea, player: Player, playerSpeed: number, leaving: number): boolean {
    const l = tuning.life;
    const want = Math.max(player.z, wave.pocketZ) + this.ahead + leaving * 25;
    this.speed = lerp(this.speed, playerSpeed + clamp((want - this.z) * 1.4, -9, 16), damp(3, dt));
    this.z += this.speed * dt;
    this.x = wave.x + this.lane * wave.faceWidth;

    // One smooth curve in and out of the water. No gravity needed: it looks right.
    const before = this.phase;
    this.phase += (Math.PI * 2 * dt) / l.dolphinEvery;
    if (Math.floor(before / (Math.PI * 2)) !== Math.floor(this.phase / (Math.PI * 2))) this.jumps++;
    const tired = clamp(1 - leaving / 2, 0, 1); // the last leaps are lower, then they stay down
    const high = l.dolphinJump * tired;
    const water = sea.surface(this.x - sea.wave.x, this.z);
    this.y = water + high * Math.sin(this.phase) - 0.7 - 2.5 * (1 - tired);
    const climb = (high * Math.cos(this.phase) * Math.PI * 2) / l.dolphinEvery;
    this.pitch = Math.atan2(climb, Math.max(6, this.speed * 0.85)); // steeper than it really is, for style
    const inAir = Math.sin(this.phase) > 0.7 / Math.max(0.71, high);
    // Every third leap comes with a twirl.
    this.roll = this.jumps % 3 === 2 ? smoothstep(0.35, Math.PI - 0.35, this.phase % (Math.PI * 2)) * Math.PI * 2 : 0;
    const crossed = inAir !== this.leaping;
    this.leaping = inAir;
    return crossed;
  }
}

/** Animals keep off the beach. */
const keepOut = (x: number) => Math.min(x, tuning.coast.shore - 22);

export class SeaLife {
  readonly fish: Fish[] = [];
  readonly turtles = [new Turtle(2.7, 0.5), new Turtle(3.6, -0.7)];
  readonly pod = [new Dolphin(0.95, 9, 0), new Dolphin(1.3, 13, 1.1), new Dolphin(1.05, 18, 2.3)];
  /** The wave they are on, while they are with you. */
  podWave: Wave | null = null;
  private shoals: Shoal[];
  private untilPod = 0; // seconds of riding
  private podTime = 0;
  private leaving = 0;
  private lastZ = 0;
  private time = 0;

  constructor(private sea: Sea, private player: Player) {
    this.shoals = KINDS.map((kind, i) => ({ kind, side: (i - (KINDS.length - 1) / 2) * 0.55, away: 10, heading: 0, x: 0, y: 0, z: 0 }));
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

  reset() {
    this.podWave = null;
    this.untilPod = tuning.life.dolphinsFirst;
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
        turtle.update(dt, this.player, this.sea);
      }
    }
    const speed = clamp((this.player.z - this.lastZ) / Math.max(1e-4, dt), 0, 40);
    this.lastZ = this.player.z;
    return this.dolphins(dt, speed, riding, room);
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
    const away = player.isUnder ? tuning.life.outOfSight - 4 : random(8, 19);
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
    shoal.heading += Math.sin(this.time * 0.3 + shoal.side * 5) * 0.5 * dt;
    shoal.x = keepOut(shoal.x - Math.sin(shoal.heading) * tuning.life.shoalSpeed * dt);
    shoal.z += Math.cos(shoal.heading) * tuning.life.shoalSpeed * dt;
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
    const [x, y, z] = this.placeOf(f);
    let ax = (x - f.x) * 1.2;
    let ay = (y - f.y) * 1.2;
    let az = (z - f.z) * 1.2;
    let top = l.fishSpeed;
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
      this.podTime = this.leaving = 0;
      for (const d of pod) d.join(player, speed);
      return true;
    }
    this.podTime += dt;
    if (this.leaving > 0 || !riding || this.podTime > l.dolphinsStay || this.podWave.x > l.dolphinsUntil) this.leaving += dt;
    for (const d of pod) {
      if (d.update(dt, this.podWave, sea, player, speed, this.leaving)) player.splashes.push({ u: d.x - sea.wave.x, z: d.z, size: 0.3 });
    }
    if (this.leaving > 3) {
      this.podWave = null;
      this.untilPod = random(l.dolphinsMin, l.dolphinsMax);
    }
    return false;
  }
}
