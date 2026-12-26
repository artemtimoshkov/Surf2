import { tuning } from '../tuning';
import { clamp, lerp, smoothstep } from '../utils/math';
import type { WaveSpec } from './nextWave';

/**
 * THE WAVE
 * ========
 * No fluid simulation: the wave is just a function "how high is the water here?"
 *
 * We work in the wave's own moving frame, so the crest never moves on screen:
 *
 *   u = distance in front of the crest, towards the beach (this is scene X)
 *       u < 0 back of the wave | u = 0 crest | u = faceWidth trough | beyond = flat
 *   z = distance along the wave, "down the line" (this is scene Z)
 *   s = z - pocketZ = metres ahead of the breaking point
 *       s < 0 whitewater | s ~ 6 pocket | s large = shoulder
 *
 *   side view (fixed s)              view from the beach
 *
 *      crest                          whitewater | pocket |  shoulder
 *       /\                            @@@@@@@@@@@|\_
 *      /  \_                          @@@@@@@@@@@|  \___
 *   __/     \___ flat                 @@@@@@@@@@@|      \_______
 *     u=0                                        s=0  ------> z
 *
 * The world really moves in two ways, and we only track how far:
 *   - `travelled`: the wave has rolled this far to the beach (+X). Only visible
 *     as water texture streaming up the face.
 *   - `pocketZ`: the breaking point has run this far down the line. This is the
 *     thing you race against.
 *
 * One Wave object is reused for every wave. `begin` gives it a new character
 * (size, pace...) and it then lives through three phases:
 *
 *   swell    -> rising out of flat water, not broken yet. You paddle for it.
 *   breaking -> started by `startBreaking` when you catch it. The lip pitches and
 *               the pocket starts running.
 *   dying    -> its time is up, it shrinks back to nothing.
 *
 * LEFT AND RIGHT: all this maths only knows waves that peel towards +Z, which
 * the surfer sees as a right. For a left we mirror the picture and the steering
 * keys (see main.ts), so no code in here has to care.
 */
export type WavePhase = 'swell' | 'breaking' | 'dying';

/**
 * BARRELS. Normally the lip just crumbles down the top of the face. Now and then
 * it throws right out instead and makes a round tunnel you can ride inside:
 *
 *   forming -> `tube` grows from 0 to 1: the lip lifts off and reaches forward.
 *   open    -> `tube` is 1. Hold S to go in (see `Player.rideBarrel`).
 *   closing -> `tube` shrinks back. Let go of S before it shuts.
 */
export type BarrelPhase = 'none' | 'forming' | 'open' | 'closing';

/** Everything about one cross-section of the wave. Shared by all points with the same s. */
export interface WaveSlice {
  crest: number; // crest height, m
  width: number; // crest-to-trough distance, m
  steep: number; // 1 = hollow pocket shape, 0 = soft rounded hump
  foam: number; // 0 = clean face, 1 = fully broken
}

export const makeSlice = (): WaveSlice => ({ crest: 0, width: 1, steep: 0, foam: 0 });

export class Wave {
  travelled = 0;
  pocketZ = 0;

  spec: WaveSpec = { size: 1, pace: 1, dir: 1, duration: 30 };
  phase: WavePhase = 'swell';
  /** 0..1 how much of its full height the wave has right now. */
  amount = 0;
  /** 0..1 how far it has gone from clean swell to properly breaking. */
  breaking = 0;
  private age = 0; // seconds since it started breaking

  barrelPhase: BarrelPhase = 'none';
  /** 0..1 how far the current barrel has opened. */
  tube = 0;
  barrelClock = 0; // seconds in the current barrel phase

  // Scratch slices so sampling does not create garbage every frame.
  private a = makeSlice();
  private b = makeSlice();

  // This wave's own numbers: the tuning values scaled by its spec.
  get height0() { return tuning.wave.height * this.spec.size * (1 + tuning.barrel.taller * this.tube); }
  private get widthScale() { return Math.pow(this.spec.size, tuning.variety.widthWithSize); }
  get faceWidth() { return tuning.wave.faceWidth * this.widthScale; }
  get lipThrow() { return this.widthScale * lerp(tuning.wave.lipThrow, tuning.barrel.throw, this.tube); }
  /** How fast the pocket is moving right now. */
  get peelSpeed() {
    return tuning.wave.peelSpeed * this.spec.pace * this.breaking;
  }

  /** Start a fresh swell whose breaking point will be at `pocketZ`. */
  begin(spec: WaveSpec, pocketZ: number) {
    this.spec = spec;
    this.pocketZ = pocketZ;
    this.phase = 'swell';
    this.amount = 0;
    this.breaking = 0;
    this.age = 0;
    this.tube = 0;
    this.setBarrel('none');
  }

  /** Skip the build-up: a wave already in full swing. Used behind the menus. */
  beginMidRide(spec: WaveSpec) {
    this.begin(spec, 0);
    this.amount = 1;
    this.startBreaking();
    this.breaking = 1;
  }

  startBreaking() {
    this.phase = 'breaking';
    this.age = 0;
  }

  update(dt: number) {
    const life = tuning.waveLife;
    this.travelled += tuning.wave.travelSpeed * dt;

    if (this.phase === 'dying') {
      this.amount = Math.max(0, this.amount - dt / life.dieTime);
    } else {
      this.amount = Math.min(1, this.amount + dt / life.riseTime);
    }
    if (this.phase !== 'swell') {
      this.breaking = Math.min(1, this.breaking + dt / life.breakTime);
      this.age += dt;
      if (this.age > this.spec.duration) this.phase = 'dying';
      this.updateBarrel(dt);
    }
    this.pocketZ += this.peelSpeed * dt;
  }

  private setBarrel(phase: BarrelPhase) {
    this.barrelPhase = phase;
    this.barrelClock = 0;
  }

  /** Throw a barrel, if there is still time for a whole one. True if it worked. */
  startBarrel(): boolean {
    const b = tuning.barrel;
    const timeLeft = this.spec.duration - this.age;
    if (this.barrelPhase !== 'none' || this.breaking < 1 || timeLeft < b.formTime + b.openTime + b.closeTime) return false;
    this.setBarrel('forming');
    return true;
  }

  private updateBarrel(dt: number) {
    const b = tuning.barrel;
    this.barrelClock += dt;
    switch (this.barrelPhase) {
      case 'forming':
        this.tube = Math.min(1, this.tube + dt / b.formTime);
        if (this.tube >= 1) this.setBarrel('open');
        break;
      case 'open':
        if (this.barrelClock >= b.openTime) this.setBarrel('closing');
        break;
      case 'closing':
        this.tube = Math.max(0, this.tube - dt / b.closeTime);
        if (this.tube <= 0) this.setBarrel('none');
        break;
    }
  }

  /** Step 1 of the height function: how does the wave look at this s? */
  slice(s: number, out: WaveSlice): WaveSlice {
    const w = tuning.wave;
    // 0 in the pocket, growing to 1 far out on the shoulder.
    const shoulder = smoothstep(w.shoulderStart, w.shoulderEnd, s);
    // 0 on the clean face, growing to 1 once the wave has collapsed.
    const foam = (1 - smoothstep(-w.breakLength, 0, s)) * this.breaking;
    // Whitewater eventually dies away far behind.
    const alive = smoothstep(-w.foamFadeEnd, -w.foamFadeStart, s);

    // Ease the growth so swells rise smoothly out of flat water.
    const size = this.height0 * smoothstep(0, 1, this.amount);

    out.crest = size * lerp(1, w.shoulderHeight, shoulder) * lerp(1, w.foamHeight, foam) * alive;
    out.width = lerp(w.faceWidth, w.shoulderWidth, shoulder) * this.widthScale;
    out.steep = (1 - shoulder) * (1 - foam);
    out.foam = foam;
    return out;
  }

  /** Step 2: height at distance u across that cross-section. */
  heightInSlice(u: number, sl: WaveSlice): number {
    if (u < 0) {
      // Back of the wave: a gentle bell curve.
      const b = u / tuning.wave.backLength;
      return sl.crest * Math.exp(-b * b);
    }
    const t = u / sl.width; // 0 at the crest, 1 at the trough
    if (t >= 1) return 0;
    // Hollow: very steep under the lip, flattening into the trough.
    const hollow = Math.pow(1 - t, tuning.wave.faceCurve);
    // Soft: half a cosine, a friendly rounded hump.
    const soft = 0.5 + 0.5 * Math.cos(Math.PI * t);
    return sl.crest * lerp(soft, hollow, sl.steep);
  }

  /** The height function: steps 1 and 2 together, at a scene position. */
  height(u: number, z: number): number {
    return this.heightInSlice(u, this.slice(z - this.pocketZ, this.a));
  }

  /**
   * Slope of the surface: how much height changes per metre in u and in z.
   * Measured by sampling a little either side, so it works for any height
   * function. If you redesign the shape above, nothing here needs to change.
   */
  gradient(u: number, z: number, out: { du: number; dz: number }) {
    const e = 0.05;
    const s = z - this.pocketZ;
    const here = this.slice(s, this.a);
    out.du = (this.heightInSlice(u + e, here) - this.heightInSlice(u - e, here)) / (2 * e);
    const ahead = this.heightInSlice(u, this.slice(s + e, this.a));
    const behind = this.heightInSlice(u, this.slice(s - e, this.b));
    out.dz = (ahead - behind) / (2 * e);
  }

  /** The best spot, in metres ahead of the break. A barrel pushes it out in front of its mouth. */
  get pocketCenter() {
    return tuning.pocket.center + tuning.barrel.pocketAhead * this.tube;
  }

  /** 0..1: how good is this spot along the line? 1 = dead centre of the pocket. */
  pocketness(s: number): number {
    const p = tuning.pocket;
    const d = s - this.pocketCenter;
    const reach = d > 0 ? p.reachAhead : p.reachBehind;
    return Math.exp(-(d * d) / (reach * reach));
  }

  /**
   * How hard the wave pushes the board here (acceleration, m/s^2).
   * Two things multiply: being near the pocket, and being high on the face.
   */
  power(u: number, z: number): number {
    const sp = tuning.speed;
    const s = z - this.pocketZ;
    const sl = this.slice(s, this.a);
    const heightFraction = sl.crest > 0.01 ? this.heightInSlice(u, sl) / sl.crest : 0;
    const high = lerp(sp.troughPower, 1, Math.pow(clamp(heightFraction, 0, 1), sp.powerHeightCurve));
    return lerp(sp.shoulderPower, sp.pocketPower, this.pocketness(s)) * high * this.amount;
  }

  /** The lip starts pitching this far ahead of the breaking point. */
  get lipStart() {
    return lerp(tuning.wave.lipStart, tuning.barrel.reach, this.tube);
  }

  /** Where the thrown water comes down: everything between here and the crest is inside. */
  get curtainU() {
    return this.lipThrow * tuning.barrel.landing;
  }

  /** Is there a roof of water over this point along the wave? Only ever true in a barrel section. */
  covered(s: number): boolean {
    return this.tube > 0.3 && s > 0 && this.lipProgress(s) >= tuning.barrel.coveredAt;
  }

  /**
   * Height of the lip, `t` of the way out from the crest (0 = crest, 1 = its end).
   * Two shapes, blended by `tube`: a crumble that hugs the top of the face, and
   * a quarter circle that makes a round tunnel.
   */
  sheetHeight(t: number, crest: number): number {
    const crumble = 1 + 0.15 * t - 0.55 * t * t;
    const round = Math.sqrt(Math.max(0, 1 - t * t)) + 0.1 * Math.sin(Math.PI * t);
    return crest * lerp(crumble, round, this.tube);
  }

  /** Height of the lip's underside above this spot, or Infinity under open sky. */
  roof(u: number, z: number): number {
    const s = z - this.pocketZ;
    const t = u / this.lipThrow;
    if (t < 0 || t > this.lipProgress(s)) return Infinity;
    return this.sheetHeight(t, this.slice(s, this.a).crest);
  }

  /** How far the pitching lip has fallen: 0 = not started, 1 = landed in the trough. */
  lipProgress(s: number): number {
    const start = this.lipStart;
    const full = lerp(-tuning.wave.breakLength * 0.6, tuning.barrel.fullReach, this.tube);
    return (1 - smoothstep(full, start, s)) * this.breaking * this.amount;
  }

  /**
   * Small ripples. Decoration only: the physics uses the smooth height so the
   * ride never feels jittery. Anchored to the real water, so they stream past.
   * Pass `height` if you already know it: working it out is the slow part.
   */
  chop(u: number, z: number, sl: WaveSlice, height = this.heightInSlice(u, sl)): number {
    const x = u + this.travelled;
    const onFace = sl.crest > 0.01 ? height / sl.crest : 0;
    const amount = lerp(tuning.wave.chopFlat, tuning.wave.chopFace, clamp(onFace * 3, 0, 1));
    return (
      amount *
      (Math.sin(x * 0.62 + z * 0.31) + Math.sin(z * 0.83 - x * 0.27) * 0.7 + Math.sin(x * 0.19 - z * 0.47) * 0.6)
    );
  }

  /**
   * The other swells of the ocean. Same speed as our wave, so in this frame they
   * stand still too. Not part of `height`, so they never affect the ride.
   */
  swell(u: number, z: number): number {
    let total = 0;
    for (const [at, height, thickness] of tuning.ocean.swells) {
      const d = (u - at) / thickness;
      if (d > 3 || d < -3) continue; // too far away to matter
      total += height * this.swellPatch(at, z) * Math.exp(-d * d);
    }
    return total;
  }

  /** 0.25..1: swells are taller in some places along their length than others. */
  swellPatch(at: number, z: number): number {
    const k = tuning.ocean.patchLength;
    return 0.62 + 0.38 * Math.sin(z * k + at) * Math.cos(z * k * 0.37 + at * 2);
  }

  /** What you see: height plus ripples. Used to place anything that floats. */
  surface(u: number, z: number): number {
    const sl = this.slice(z - this.pocketZ, this.a);
    return this.heightInSlice(u, sl) + this.swell(u, z) + this.chop(u, z, sl);
  }
}
