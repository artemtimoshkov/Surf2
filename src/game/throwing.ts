import { tuning } from '../tuning';
import { clamp, lerp } from '../utils/math';
import { groundAt } from '../wave/ground';

/**
 * THROWING THINGS
 * ===============
 * Pétanque and ring toss share one arm (yours, or somebody else's) and one way for things to fly.
 *
 * Everything in here is measured from the person who throws, so it does not matter which way they face:
 *
 *   a  metres AHEAD of the throwing place
 *   c  metres ACROSS, + = to the right
 *   y  height in the world
 */
export interface Place { a: number; c: number }

/** Where a game is on the beach, and which way it is played: `dir` 1 = along +z, -1 = the other way. */
export class Pitch {
  x = 0; // metres from the waterline, like in beachLife.ts
  z = NaN; // metres along the coast

  constructor(readonly dir: 1 | -1) {}

  /** For somebody on the beach: 0 looks along +z. The same number is a `heading` for you. */
  get yaw() {
    return this.dir === 1 ? 0 : Math.PI;
  }

  toBeach({ a, c }: Place) {
    return { x: this.x - this.dir * c, z: this.z + this.dir * a };
  }

  /** Height of the sand. */
  ground(a: number, c: number) {
    return groundAt(tuning.coast.shore + this.x - this.dir * c, this.z + this.dir * a);
  }
}

/** A boule, the little jack or a ring, on its way or lying about. */
export interface Thing extends Place {
  y: number;
  va: number; vc: number; vy: number; // metres per second
  state: 'waiting' | 'hand' | 'air' | 'sand' | 'gone';
  radius: number;
}
export const makeThing = (radius: number): Thing => ({ a: 0, c: 0, y: 0, va: 0, vc: 0, vy: 0, state: 'gone', radius });
export const isMoving = (t: Thing) => t.state === 'air' || (t.state === 'sand' && (t.va !== 0 || t.vc !== 0));

/** What a kind of thing does. */
export interface Kind {
  speed: number[]; // m/s, for no strength at all and for all of it
  up: number; // radians, how steeply you throw it
  keep: number; // this much of its speed is left after it hits the sand
  drag: number; // and then it loses this much every second
}

/** Out of a hand at `from`, `aim` radians to the right, with `power` 0..1. */
export function launch(thing: Thing, from: Place, pitch: Pitch, kind: Kind, aim: number, power: number) {
  const t = tuning.throwing;
  const speed = lerp(kind.speed[0], kind.speed[1], power);
  const flat = speed * Math.cos(kind.up);
  thing.a = from.a + t.handAhead;
  thing.c = from.c + t.handRight;
  thing.y = pitch.ground(from.a, from.c) + t.handHigh;
  thing.va = flat * Math.cos(aim);
  thing.vc = flat * Math.sin(aim);
  thing.vy = speed * Math.sin(kind.up);
  thing.state = 'air';
}

/**
 * Out of a hand at `from`, so that it comes down exactly over `goal`, `high` metres above the sand. A throw is a parabola:
 * after `far` metres at the angle `up` it has climbed far * tan(up) and fallen g * far^2 / (2 * (speed * cos(up))^2).
 * Put in how much higher or lower the goal is, and there is only one speed that fits.
 */
export function launchTo(thing: Thing, goal: Place, from: Place, pitch: Pitch, up: number, high: number) {
  const t = tuning.throwing;
  const turn = Math.atan2(goal.c - from.c, goal.a - from.a); // the hand turns with the body
  thing.a = from.a + t.handAhead * Math.cos(turn) - t.handRight * Math.sin(turn);
  thing.c = from.c + t.handAhead * Math.sin(turn) + t.handRight * Math.cos(turn);
  thing.y = pitch.ground(from.a, from.c) + t.handHigh;
  const [da, dc] = [goal.a - thing.a, goal.c - thing.c];
  const far = Math.hypot(da, dc);
  const fall = far * Math.tan(up) - (pitch.ground(goal.a, goal.c) + high - thing.y);
  const flat = far * Math.sqrt(t.gravity / (2 * fall));
  thing.va = (flat * da) / far;
  thing.vc = (flat * dc) / far;
  thing.vy = flat * Math.tan(up);
  thing.state = 'air';
}

/** One step. True in the moment it lands. */
export function move(thing: Thing, pitch: Pitch, kind: Kind, dt: number): boolean {
  if (!isMoving(thing)) return false;
  const t = tuning.throwing;
  thing.a += thing.va * dt;
  thing.c += thing.vc * dt;
  const floor = pitch.ground(thing.a, thing.c) + thing.radius;
  if (thing.state === 'air') {
    thing.y += (thing.vy - (t.gravity * dt) / 2) * dt; // with the speed half way through this step, so that the size of a step does not matter
    thing.vy -= t.gravity * dt;
    if (thing.y > floor || thing.vy > 0) return false;
    thing.y = floor;
    thing.vy = 0;
    thing.va *= kind.keep;
    thing.vc *= kind.keep;
    thing.state = 'sand';
    return true;
  }
  // Rolling: the sand slows it down, and it feels every slope.
  thing.y = floor;
  const e = 0.3;
  const pull = -t.gravity * t.slope;
  thing.va += ((pull * (pitch.ground(thing.a + e, thing.c) - pitch.ground(thing.a - e, thing.c))) / (2 * e)) * dt;
  thing.vc += ((pull * (pitch.ground(thing.a, thing.c + e) - pitch.ground(thing.a, thing.c - e))) / (2 * e)) * dt;
  const speed = Math.hypot(thing.va, thing.vc);
  const left = Math.max(0, speed - kind.drag * dt);
  thing.va *= speed ? left / speed : 0;
  thing.vc *= speed ? left / speed : 0;
  if (left < 0.04) thing.va = thing.vc = 0;
  return false;
}

/**
 * The perfect throw to `goal`: which aim and strength end up there? There is no formula for it on a bumpy beach, so we
 * throw a few pretend ones and correct ourselves, like anybody would. With `high` it does not have to roll up to the
 * goal, but to come down right there, that many metres above the sand: that is how you knock a boule away.
 */
export function solve(goal: Place, from: Place, pitch: Pitch, kind: Kind, radius: number, high: number | null = null) {
  const t = tuning.throwing;
  const test = makeThing(radius);
  const start = { a: from.a + t.handAhead, c: from.c + t.handRight };
  const far = Math.hypot(goal.a - start.a, goal.c - start.c);
  let aim = Math.atan2(goal.c - start.c, goal.a - start.a);
  let power = 0.5;
  const attempt = () => {
    launch(test, from, pitch, kind, aim, power);
    for (let i = 0; i < 400 && isMoving(test); i++) {
      move(test, pitch, kind, 1 / 60);
      if (high !== null && test.vy <= 0 && test.y < pitch.ground(test.a, test.c) + high + radius) break;
    }
    return Math.hypot(test.a - start.a, test.c - start.c);
  };
  for (let round = 0; round < 2; round++) {
    // Halve the guess again and again. The second time we know roughly where to look.
    let low = round ? Math.max(0, power - 0.06) : 0;
    let top = round ? Math.min(1, power + 0.06) : 1;
    for (let i = 0; i < (round ? 5 : 7); i++) {
      power = (low + top) / 2;
      if (attempt() < far) low = power;
      else top = power;
    }
    attempt();
    // A slope took it to one side: aim as far to the other.
    aim += Math.atan2(goal.c - start.c, goal.a - start.a) - Math.atan2(test.c - start.c, test.a - start.a);
  }
  return { aim, power };
}

export interface ThrowKeys { up: boolean; steer: number }

/**
 * YOUR ARM: A and D turn it. Hold W and it swings back: the longer, the further you throw, and beyond the end it comes
 * back again. Let go to throw. A hand is never quite still, so the aim wanders about a little.
 */
export class Arm {
  /** Where you aim, radians to the right. */
  aim = 0;
  /** 0..1 */
  power = 0;
  /** W is down. */
  swinging = false;
  private turn = 0;
  private held = 0; // seconds
  private ready = false; // W was up since it became your turn
  private wind = [Math.random() * 99, Math.random() * 99];

  /** Your turn. If W is still down from walking, that does not count. */
  raise() {
    this.turn = this.aim = this.power = this.held = 0;
    this.swinging = this.ready = false;
  }

  /** True in the moment you let go. `sway` = 1, or more after a Magic Shake. */
  update(dt: number, keys: ThrowKeys, sway: number): boolean {
    const t = tuning.throwing;
    this.wind = this.wind.map((at, i) => at + dt * [1.3, 2.9][i]);
    this.turn = clamp(this.turn + keys.steer * t.turnRate * dt, -t.turnMax, t.turnMax);
    this.aim = this.turn + t.tremble * sway * (Math.sin(this.wind[0]) + 0.6 * Math.sin(this.wind[1]));
    if (!keys.up) {
      const threw = this.swinging && this.held > t.shortest;
      this.swinging = false;
      this.ready = true;
      this.held = 0;
      return threw;
    }
    if (!this.ready) return false;
    this.swinging = true;
    this.held += dt;
    const way = (this.held / t.fill) % 2;
    this.power = way < 1 ? way : 2 - way;
    return false;
  }
}

/** One throw as you can see it: 0..1 how far the arm is back, and how many seconds ago it let go. */
export interface Swing { back: number; since: number }

export type ThrowNews = 'throw' | 'land' | 'clack' | 'on' | 'point' | 'lost' | 'won' | 'out';

/** Where the camera is, and what it looks at. */
export interface View { eye: Place & { up: number }; at: Place & { up: number } }

/** What the rest of the game needs to know about pétanque and ring toss. */
export interface ThrowGame {
  readonly pitch: Pitch;
  readonly joined: boolean;
  /** Your turn, and nothing is moving. */
  readonly aiming: boolean;
  /** Where you stand, and how far you turn to the right there (radians). */
  readonly place: Place;
  readonly facing: number;
  /** Your own arm. */
  readonly swing: Swing;
  readonly view: View;
  /** Over: did you win? */
  readonly won: boolean;
  /** A few words, if there is something to say. */
  readonly verdict: string;
  /** How it stands. */
  readonly standing: string;
  near(x: number, z: number): boolean;
  join(z: number): void;
  leave(): void;
  update(dt: number, z: number, keys: ThrowKeys, sway: number): void;
  takeNews(): ThrowNews[];
}

/** Behind you, over your shoulder. */
export const behind = (place: Place, far: number): View => {
  const { viewBack, viewSide, viewUp } = tuning.throwing;
  return { eye: { a: place.a - viewBack, c: place.c + viewSide, up: viewUp }, at: { a: far, c: 0, up: 0.3 } };
};

/** Close to where it lands. */
export const closeTo = (goal: Place): View => {
  const { watchBack, watchUp } = tuning.throwing;
  return { eye: { a: goal.a - watchBack, c: goal.c * 0.6 + 0.4, up: watchUp }, at: { ...goal, up: 0 } };
};

/** A random number like those in real life: mostly small, now and then not. */
export const bell = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
