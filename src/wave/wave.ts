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
 * The wave moves in two ways:
 *   - `x`: the crest rolls towards the beach. This decides its whole life: a low
 *     swell far out, growing over the reef, breaking, dying as it nears the sand.
 *   - `pocketZ`: the breaking point runs down the line. This is the thing you
 *     race against.
 *
 *   swell    -> not broken yet. You paddle for it here.
 *   breaking -> you caught it, or it reached the reef on its own (`startBreaking`).
 *   dying    -> nearly at the beach: it turns to foam all along, shrinks, and runs up the sand.
 *
 * ALONG THE COAST the same reef repeats every `spotGap` metres, and one wave
 * breaks at all of them at once. So the shape repeats too: see `wrap`.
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
  /** Where the crest is in the world. */
  x = 0;
  /** The breaking point, and where along the coast it started. */
  pocketZ = 0;
  private startZ = 0;

  spec: WaveSpec = { size: 1, pace: 1, dir: 1 };
  phase: WavePhase = 'swell';
  /** 0..1 how much of its full height the wave has right now. */
  amount = 0;
  /** 0..1 how far it has gone from clean swell to properly breaking. */
  breaking = 0;
  private age = 0; // seconds since it started breaking
  /** Somebody is paddling for it, so it waits for them before it breaks. */
  held = false;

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

  /** Put a wave at world `x`. If that is past the reef, it has been breaking for a while. */
  begin(spec: WaveSpec, x: number) {
    this.spec = spec;
    this.x = x;
    this.startZ = this.pocketZ = 0;
    this.phase = 'swell';
    this.breaking = 0;
    const past = x - tuning.coast.breakAt;
    if (past > 0) {
      this.startBreaking();
      this.breaking = 1;
      this.age = past / tuning.wave.travelSpeed;
      this.pocketZ = this.age * this.peelSpeed;
      this.startZ = -this.age * tuning.wave.foamSpread;
    }
    this.amount = this.amountAt(x);
  }

  startBreaking() {
    if (this.phase === 'swell') this.phase = 'breaking';
  }

  /** `rolling` is false behind the title screen, where the wave breaks on the spot. */
  update(dt: number, rolling: boolean) {
    const c = tuning.coast;
    if (rolling) this.x += tuning.wave.travelSpeed * dt;
    this.amount = this.amountAt(this.x);
    if (this.x > c.breakAt && !this.held) this.startBreaking();
    if (this.x > c.shore - c.dieFrom) this.phase = 'dying';
    if (this.phase !== 'swell') {
      this.breaking = Math.min(1, this.breaking + dt / tuning.waveLife.breakTime);
      this.age += dt;
      this.updateBarrel(dt);
    }
    this.pocketZ += this.peelSpeed * dt;
    this.startZ -= tuning.wave.foamSpread * this.breaking * dt;
  }

  /** The life of a wave: how much of its full height it has at world `x`. */
  private amountAt(x: number): number {
    const c = tuning.coast;
    const grown = lerp(c.swell, 1, clamp((x - c.growFrom) / (c.growTo - c.growFrom), 0, 1));
    const left = x < c.shore
      ? lerp(1, c.atShore, clamp((x - c.shore + c.dieFrom) / c.dieFrom, 0, 1))
      : c.atShore * (1 - clamp((x - c.shore) / c.runUp, 0, 1));
    return grown * left;
  }

  /** The wave breaks at every spot along the coast. Measure from the one nearest `z`. */
  nearest(z: number) {
    const gap = tuning.coast.spotGap;
    const jump = Math.round((z - this.pocketZ) / gap) * gap;
    this.pocketZ += jump;
    this.startZ += jump;
  }

  /** Not broken yet: slide the peak along to where somebody is paddling. */
  movePeak(z: number, amount: number) {
    if (this.phase !== 'swell') return;
    this.startZ = this.pocketZ = lerp(this.pocketZ, z, amount);
  }

  /** Would this part of the wave knock a swimmer over? Only big whitewater does. */
  hits(s: number): boolean {
    const sl = this.slice(s, this.a);
    return sl.foam > tuning.swim.hitFoam && sl.crest > tuning.swim.hitHeight;
  }

  /** The same question about the future: will it, at place `z`, `seconds` from now? */
  willHit(z: number, seconds: number): boolean {
    if (this.held) return false; // it will not break before we have caught it
    const w = tuning.wave;
    const s = this.wrap(z - this.pocketZ);
    // Already breaking: the foam grows at both ends on its way here.
    if (this.breaking >= 1) return this.hits(s - this.peelSpeed * seconds) || this.hits(s + w.foamSpread * (seconds + 1));
    // Not broken yet, or only just. How long will it have been breaking by then, and how far has that spread?
    const age = (this.x - tuning.coast.breakAt) / w.travelSpeed + seconds;
    return age > 0 && s > -w.foamSpread * age - 14 && s < w.peelSpeed * age;
  }

  /** Metres of clean water left before it starts dying. */
  private get runway() {
    return tuning.coast.shore - tuning.coast.dieFrom - this.x;
  }

  private setBarrel(phase: BarrelPhase) {
    this.barrelPhase = phase;
    this.barrelClock = 0;
  }

  /** Is there time for a whole barrel before the beach? Only in the first half of a ride. */
  get canStillBarrel(): boolean {
    const b = tuning.barrel;
    return this.runway / tuning.wave.travelSpeed >= b.formTime + b.openTime + b.closeTime;
  }

  /** Throw a barrel, if there is still time for a whole one. True if it worked. */
  startBarrel(): boolean {
    if (this.barrelPhase !== 'none' || this.age < tuning.barrel.notBefore || !this.canStillBarrel) return false;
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

  /** `s` for somebody at any spot along the coast: metres ahead of the breaking point nearest to them. */
  fold(s: number): number {
    return this.wrap(s);
  }

  /** The shape repeats at every spot, so fold `s` back to the nearest one. */
  private wrap(s: number): number {
    const gap = tuning.coast.spotGap;
    return s - Math.ceil((s - tuning.wave.shoulderEnd) / gap) * gap;
  }

  /** Step 1 of the height function: how does the wave look at this s? */
  slice(along: number, out: WaveSlice): WaveSlice {
    const w = tuning.wave;
    const c = tuning.coast;
    const s = this.wrap(along);
    // Everything from the starting point up to the breaking point has broken.
    // Behind that is unbroken water again, the shoulder of the next spot along.
    const broken = Math.min(this.pocketZ - this.startZ, w.foamLength);
    const behind = 1 - smoothstep(-broken - lerp(w.backShoulderClean, w.backShoulder, this.breaking), -broken - 10, s);
    // 0 in the pocket, growing to 1 far out on the shoulder, on either side.
    const shoulder = Math.max(smoothstep(w.shoulderStart, w.shoulderEnd, s), behind);
    // 0 on the clean face, growing to 1 once the wave has collapsed.
    const collapsed = (1 - smoothstep(-w.breakLength, 0, s)) * smoothstep(-broken - 14, -broken - 2, s) * this.breaking;
    // By the beach the whole line turns to foam.
    const closeOut = smoothstep(c.shore - c.dieFrom, c.shore - c.dieFrom * 0.5, this.x);
    const foam = Math.max(collapsed, closeOut);

    // Ease the growth so swells rise smoothly out of flat water.
    const size = this.height0 * smoothstep(0, 1, this.amount);

    out.crest = size * lerp(1, w.shoulderHeight, shoulder) * lerp(1, w.foamHeight, collapsed);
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
}
