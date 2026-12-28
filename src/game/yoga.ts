import { classNear, TEACHER, YOUR_MAT } from '../wave/beach';
import { tuning } from '../tuning';
import { clamp } from '../utils/math';
import { Beachgoer } from './beachLife';

/**
 * THE YOGA CLASS
 * ==============
 * A teacher and six students go through the same eight poses, over and over. There is one class at every surf spot,
 * and they all run on one clock:
 *
 *   time 0      start            start + 8 x step                          + rest
 *   |  mountain  | reach | fold | ... | lotus |  legs crossed, eyes shut,    |  and again
 *                                               the teacher walks round
 *
 * The teacher moves first. The others do the same a moment later, so where somebody is in the class is only a
 * question of what time it is for them: see `poseAt`.
 *
 * WHEN YOU JOIN the class starts from the top, and there are two things to do at once:
 *
 *   1. HOLD THE KEY of the pose for as long as the teacher is in it: W for those up high, S for those down low.
 *   2. KEEP YOUR BALANCE with A and D. `lean` goes from -1 to 1, and at either end you fall over.
 *
 * Balance works like a broom on your hand. A lean makes itself worse (`tip`), the wind pushes you about (`gust`), and
 * your keys push back (`push`):
 *
 *   change of speed = tip * lean + gust + push * keys - drag * speed
 *
 * How hard the first two are depends on the pose. Every second in a pose earns points, the calmer the more.
 */
export type YogaPose = 'mountain' | 'reach' | 'fold' | 'warrior' | 'dog' | 'tree' | 'cobra' | 'dancer' | 'lotus' | 'fallen';
interface Step { pose: YogaPose; name: string; key: 'up' | 'down'; hard: number }

/** Always one up and one down, so that every pose is a new key. `hard`: how wobbly it is. */
export const FLOW: Step[] = [
  { pose: 'reach', name: 'Mountain', key: 'up', hard: 0.32 },
  { pose: 'fold', name: 'Forward fold', key: 'down', hard: 0.42 },
  { pose: 'warrior', name: 'Warrior', key: 'up', hard: 0.58 },
  { pose: 'dog', name: 'Downward dog', key: 'down', hard: 0.58 },
  { pose: 'tree', name: 'Tree', key: 'up', hard: 0.9 },
  { pose: 'cobra', name: 'Cobra', key: 'down', hard: 0.55 },
  { pose: 'dancer', name: 'Dancer', key: 'up', hard: 1.15 },
  { pose: 'lotus', name: 'Lotus', key: 'down', hard: 0.3 },
];
const CLASS = () => tuning.yoga.start + FLOW.length * tuning.yoga.step;

/** Which step it is at `time`: -1 before the first one, FLOW.length after the last. */
const stepAt = (time: number) => clamp(Math.floor((time - tuning.yoga.start) / tuning.yoga.step), -1, FLOW.length);

/** What somebody does for whom it is `time`. */
export function poseAt(time: number): YogaPose {
  const step = stepAt(time);
  return step < 0 ? 'mountain' : FLOW[Math.min(step, FLOW.length - 1)].pose;
}

/** `points`: a pose is over and this is what it was worth. */
export type YogaNews = { what: 'next' | 'fell' | 'end' } | { what: 'points'; name: string; share: number };
/** What you press: the pose keys, and -1..1 to lean left or right. */
export interface YogaKeys { up: boolean; down: boolean; steer: number }

export class YogaClass {
  /** Seconds since this class began, for the teacher. */
  time = 0;
  joined = false;
  /** Your balance: -1 falls to the left, 0 is upright, 1 falls to the right. */
  lean = 0;
  /** What your body does. */
  pose: YogaPose = 'mountain';
  /** Holding the key of this pose? */
  holding = false;
  perfect = false;
  /** She walks round while the others rest. Who draws her decides how, see render/yogaView.ts. */
  readonly teacher = new Beachgoer(77);
  /** Where the class is that you see: the nearest one. */
  middle = { x: 0, z: NaN };

  private rate = 0; // of the lean
  private settled = 0; // seconds in this pose
  private earned = 0; // of this pose, 0..1
  private down = 0; // seconds still on your bottom
  private spoiled = false; // fell during this pose
  private faults = 0; // poses that were not held
  private lazy = 0; // of those, how many in a row
  private wind = [0, 0, 0]; // where each gust is in its rhythm
  private news: YogaNews[] = [];

  /** What happened since you last asked. */
  takeNews() {
    return this.news.splice(0);
  }

  /** The step the class is at, unless it has not started or is over. */
  get step(): Step | null {
    return FLOW[stepAt(this.time)] ?? null;
  }

  /** Over, and everybody has their eyes shut. */
  get resting() {
    return this.time >= CLASS();
  }

  get sitting() {
    return this.down > 0;
  }

  /** Close enough to join in? `x` is a place in the world, like in player.ts. */
  near(x: number, z: number) {
    const { inland, z: at } = classNear(z);
    return Math.hypot(tuning.coast.shore + inland - x, at - z) < tuning.yoga.reach;
  }

  /** Your mat, as a place in the world. */
  get mat() {
    return { x: tuning.coast.shore + this.middle.x + YOUR_MAT[0], z: this.middle.z + YOUR_MAT[1] };
  }

  join(z: number) {
    this.find(z);
    this.joined = true;
    this.perfect = false;
    this.time = this.lean = this.rate = this.settled = this.earned = this.down = this.faults = this.lazy = 0;
    this.spoiled = false;
    this.pose = 'mountain';
    this.wind = this.wind.map(() => Math.random() * 100);
  }

  leave() {
    this.joined = false;
  }

  /** `z`: where you are. `keys`: only while you take part. `sway` = 1, or more after a Magic Shake. */
  update(dt: number, z: number, keys: YogaKeys, sway = 1) {
    if (!this.joined) this.find(z);
    this.guide(dt);
    // On a new beginning everybody waits until the teacher is back.
    if (this.time < 0.5 && !this.teacher.there()) this.time = 0;
    const before = stepAt(this.time);
    this.time += dt;
    const now = stepAt(this.time);
    if (this.joined) {
      if (now !== before) this.next(before);
      if (this.joined) this.follow(dt, keys, sway);
    } else if (this.time > CLASS() + tuning.yoga.rest) this.time = 0;
  }

  /** The class near you. */
  private find(z: number) {
    const { inland, z: at } = classNear(z);
    if (at === this.middle.z) return;
    this.middle = { x: inland, z: at };
    this.goHome();
    this.teacher.jump();
  }

  // ---------------------------------------------------------- the teacher

  private goHome() {
    const { teacher, middle } = this;
    teacher.goX = middle.x + TEACHER[0];
    teacher.goZ = middle.z + TEACHER[1];
    teacher.face = Math.PI / 2; // towards the class, with her back to the sea
  }

  /** While they rest she goes for a walk between the mats, and is back in time. */
  private guide(dt: number) {
    const { teacher, middle } = this;
    const since = this.time - CLASS() - 1.5;
    const left = tuning.yoga.rest - 1.5 - since;
    this.goHome();
    if (!this.joined && since > 0 && left > 6) {
      // Down the middle, then to one side and to the other, between the two rows.
      const way = since / (tuning.yoga.rest - 7.5);
      teacher.goX = middle.x + 1.5;
      teacher.goZ = middle.z + (way < 0.35 ? 0 : way < 0.55 ? 2.6 : way < 0.85 ? -2.6 : 0);
      teacher.face = Math.PI / 2;
    }
    teacher.walk(dt, tuning.beachLife.pace);
    teacher.lookAt(teacher.x + Math.sin(teacher.yaw) * 6, middle.z + (teacher.z - middle.z) * 0.6, 1.1);
    teacher.tick(dt);
  }

  // ---------------------------------------------------------- you

  /** The teacher goes on to another pose. What was the last one worth? */
  private next(before: number) {
    const last = FLOW[before];
    if (last) {
      if (this.earned > 0.02) this.news.push({ what: 'points', name: last.name, share: this.earned });
      this.lazy = this.earned > 0.02 || this.spoiled ? 0 : this.lazy + 1;
      if (this.spoiled || this.earned < 0.2) this.faults++;
    }
    this.earned = this.settled = 0;
    this.spoiled = false;
    if (this.lazy >= tuning.yoga.tooLazy) return this.leave();
    if (this.step) this.news.push({ what: 'next' });
    else if (before >= 0) {
      this.perfect = this.faults === 0;
      this.news.push({ what: 'end' });
    }
  }

  private follow(dt: number, keys: YogaKeys, sway: number) {
    const y = tuning.yoga;
    const { step } = this;
    if (this.resting) {
      this.holding = false;
      this.pose = 'lotus';
      this.lean *= Math.exp(-4 * dt);
      if (this.time > CLASS() + y.end) this.leave();
      return;
    }
    if (this.down > 0) {
      this.down -= dt;
      this.holding = false;
      this.pose = this.down > 0 ? 'fallen' : 'mountain';
      return;
    }
    this.holding = !!step && (step.key === 'up' ? keys.up && !keys.down : keys.down && !keys.up);
    if (!step || !this.holding) {
      // Back to standing on both feet, where nothing can happen to you.
      this.pose = 'mountain';
      this.settled = 0;
      this.rate = 0;
      this.lean *= Math.exp(-3 * dt);
      return;
    }
    this.pose = step.pose;
    this.settled += dt;
    this.balance(dt, step.hard * clamp(this.settled / y.move, 0.15, 1), keys.steer, sway);
    if (Math.abs(this.lean) >= 1) return this.fall();
    if (this.settled < y.move || this.spoiled) return;
    const calm = clamp((1 - Math.abs(this.lean)) / (1 - y.calm), 0, 1);
    // A little slack: nobody presses the key in the very moment the teacher moves.
    this.earned = Math.min(1, this.earned + (dt * calm) / (y.step - y.move - 0.9));
  }

  private balance(dt: number, hard: number, steer: number, sway: number) {
    const { tip, gust, push, drag } = tuning.yoga;
    this.wind = this.wind.map((at, i) => at + dt * [0.9, 1.7, 3.1][i]);
    const [a, b, c] = this.wind;
    const wind = Math.sin(a) + 0.7 * Math.sin(b) + 0.5 * Math.sin(c);
    this.rate += (hard * (tip * this.lean + gust * sway * wind) + push * steer - drag * this.rate) * dt;
    this.lean += this.rate * dt;
  }

  private fall() {
    this.down = tuning.yoga.sit;
    this.spoiled = true;
    this.earned = this.settled = this.rate = this.lean = 0;
    this.holding = false;
    this.pose = 'fallen';
    this.news.push({ what: 'fell' });
  }
}
