import { tuning } from '../tuning';
import { clamp, lerp } from '../utils/math';
import type { Player } from '../player/player';
import { makeSlice, type Wave } from '../wave/wave';

/**
 * THINGS ON THE WAVE
 * ==================
 *
 *   buoy     pass close without touching. Three in a row is a slalom
 *   ball     bonk it
 *   ring     hangs above the lip: jump through it
 *   turtle   do NOT hit it
 *   surfer   a slow, wobbly stranger. Do not hit them either
 *
 * Honest cheat: real floating things would be swept up and over the wave in a
 * second or two. Ours hold their line on the face (`lane`) and only come at you
 * along the wave, because that gives you time to see them and choose.
 *
 * They appear far down the line where the wave is still small, get lifted as it
 * steepens, and are swallowed by the lip if you never reach them.
 */
export type ToyKind = 'buoy' | 'ball' | 'ring' | 'turtle' | 'surfer';

export interface Toy {
  kind: ToyKind;
  /** Where on the face: 0 = crest, 1 = trough. */
  lane: number;
  u: number; y: number; z: number;
  /** `live` can still be met. `hit` is flying off or reacting, for show only. */
  state: 'live' | 'hit';
  /** Seconds since it appeared, or since it was hit. */
  time: number;
  /** Already gone past the surfer? Each toy is only judged once. */
  passed: boolean;
  /** Which buoy of the slalom, 0 to 2. */
  order: number;
  // Only used once hit.
  vu: number; vy: number; vz: number;
}

/** What just happened between the surfer and a toy. */
export interface Meeting { toy: Toy; result: 'hit' | 'near' | 'through' | 'missed' }

type Pattern = 'balls' | 'slalom' | 'ring' | 'turtle' | 'surfer';

export class Toys {
  readonly list: Toy[] = [];
  private nextAt = Infinity; // spawn once the pocket has run this far
  private lastPattern: Pattern | null = null;
  private waveNumber = 1;
  private slice = makeSlice();

  constructor(private wave: Wave) {}

  /** Clear the water. `waveNumber` decides what may turn up: the first waves are kind. */
  begin(waveNumber: number) {
    this.clear();
    this.waveNumber = waveNumber;
    this.nextAt = this.wave.pocketZ + tuning.toys.firstAfter;
    this.lastPattern = null;
  }

  clear() {
    this.list.length = 0;
    this.threat = null;
  }

  update(dt: number) {
    const { wave } = this;
    const t = tuning.toys;
    if (wave.phase === 'breaking' && wave.pocketZ >= this.nextAt) {
      this.spawn(this.pickPattern());
      this.nextAt = wave.pocketZ + lerp(t.gapMin, t.gapMax, Math.random());
    }
    for (const toy of this.list) {
      toy.time += dt;
      if (toy.state === 'hit') this.flyOff(toy, dt);
      else this.float(toy, dt);
    }
    // Gone once the whitewater, or the roof of a barrel, has rolled over it.
    for (let i = this.list.length - 1; i >= 0; i--) {
      const toy = this.list[i];
      const s = toy.z - wave.pocketZ;
      const swallowed = toy.state === 'live' && toy.kind !== 'ring' && (s < t.swallowedAt || wave.covered(s));
      if (swallowed || s < t.swallowedAt - 10 || (toy.state === 'hit' && toy.time > t.flyTime)) this.list.splice(i, 1);
    }
  }

  /** Something you must not hit, close and in your way. */
  threat: Toy | null = null;

  /** Judge every live toy against the surfer. Call once per step while on the wave. */
  meet(player: Player): Meeting[] {
    const t = tuning.toys;
    const meetings: Meeting[] = [];
    this.threat = null;
    for (const toy of this.list) {
      if (toy.state !== 'live' || toy.passed) continue;
      const dz = toy.z - player.z;
      const du = toy.u - player.u;
      const dy = player.airborne ? toy.y - player.y : 0;

      if (toy.kind === 'ring') {
        // A ring only matters at the moment you cross its plane.
        if (dz > 0) continue;
        toy.passed = true;
        const inside = player.airborne && Math.hypot(du, dy) < t.ringRadius + t.ringForgive;
        if (inside) { toy.state = 'hit'; toy.time = 0; }
        meetings.push({ toy, result: inside ? 'through' : 'missed' });
        continue;
      }

      if (Math.hypot(du, dy, dz) < t.hitRadius[toy.kind]) {
        this.knock(toy, player);
        meetings.push({ toy, result: 'hit' });
      } else if (dz < 0) {
        toy.passed = true;
        const near = Math.hypot(du, dy) < t.nearRadius[toy.kind];
        meetings.push({ toy, result: near ? 'near' : 'missed' });
      } else if (this.isHazard(toy) && dz < t.warnDistance && Math.abs(du) < t.warnWidth && !this.threat) {
        this.threat = toy;
      }
    }
    return meetings;
  }

  isHazard(toy: Toy) {
    return toy.kind === 'turtle' || toy.kind === 'surfer';
  }

  /** Bob along on the face, each kind in its own way. */
  private float(toy: Toy, dt: number) {
    const { wave } = this;
    const t = tuning.toys;
    if (toy.kind === 'surfer') toy.z += wave.peelSpeed * t.surferPace * dt;
    const wander = toy.kind === 'surfer' ? t.surferWander : toy.kind === 'turtle' ? t.turtleWander : 0;
    const lane = clamp(toy.lane + Math.sin(toy.time * 1.1 + toy.order) * wander, 0.05, 1);
    // The face is wider out on the shoulder, so work the lane out from the local width.
    const slice = wave.slice(toy.z - wave.pocketZ, this.slice);
    if (toy.kind === 'ring') {
      toy.u = t.ringOut;
      toy.y = slice.crest + t.ringHeight;
    } else {
      toy.u = lane * slice.width;
      toy.y = wave.heightInSlice(toy.u, slice);
    }
  }

  private knock(toy: Toy, player: Player) {
    const t = tuning.toys;
    toy.state = 'hit';
    toy.time = 0;
    const kick = toy.kind === 'ball' ? 1 : toy.kind === 'buoy' ? 0.45 : 0.6;
    toy.vy = t.kickUp * kick;
    toy.vz = player.speed * (0.5 + 0.7 * kick);
    toy.vu = t.kickOut * kick * (toy.u >= player.u ? 1 : -1);
  }

  private flyOff(toy: Toy, dt: number) {
    if (toy.kind === 'ring') return; // it just pops, see render/toyMeshes.ts
    toy.vy -= tuning.toys.gravity * dt;
    toy.u += toy.vu * dt;
    toy.y += toy.vy * dt;
    toy.z += toy.vz * dt;
    const water = this.wave.height(toy.u, toy.z);
    if (toy.y < water) {
      toy.y = water;
      toy.vy = Math.abs(toy.vy) * 0.55;
    }
  }

  private pickPattern(): Pattern {
    const { weights, turtlesFrom, surfersFrom } = tuning.toys;
    const allowed = (Object.keys(weights) as Pattern[]).filter(
      (p) => p !== this.lastPattern && !(p === 'turtle' && this.waveNumber < turtlesFrom) && !(p === 'surfer' && this.waveNumber < surfersFrom),
    );
    let roll = Math.random() * allowed.reduce((sum, p) => sum + weights[p], 0);
    const pick = allowed.find((p) => (roll -= weights[p]) <= 0) ?? 'balls';
    this.lastPattern = pick;
    return pick;
  }

  private spawn(pattern: Pattern) {
    const t = tuning.toys;
    const z = this.wave.pocketZ + t.spawnAhead;
    const lane = () => lerp(t.laneMin, t.laneMax, Math.random());
    if (pattern === 'slalom') {
      const flip = Math.random() < 0.5; // start high or start low
      for (let i = 0; i < 3; i++) this.add('buoy', z + i * t.buoyGap, (i % 2 === 0) === flip ? t.slalomLow : t.slalomHigh, i);
    } else if (pattern === 'balls') {
      const at = lane();
      for (let i = 0; i < 3; i++) this.add('ball', z + i * t.ballGap, clamp(at + (i - 1) * 0.12, t.laneMin, t.laneMax), i);
    } else this.add(pattern, z, lane(), 0);
  }

  private add(kind: ToyKind, z: number, lane: number, order: number) {
    const toy: Toy = { kind, lane, order, u: 0, y: 0, z, state: 'live', time: 0, passed: false, vu: 0, vy: 0, vz: 0 };
    this.float(toy, 0);
    this.list.push(toy);
  }
}
