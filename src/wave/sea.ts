import { tuning } from '../tuning';
import { clamp, lerp, smoothstep } from '../utils/math';
import { nextWave } from './nextWave';
import { makeSlice, Wave } from './wave';

/**
 * THE SEA
 * =======
 * An endless train of waves rolling to the beach, all at the same speed and the
 * same distance apart. Each one is a complete `Wave` with its own life.
 *
 *   WORLD X, from the open sea to the sand (see `tuning.coast`):
 *
 *     low swell      growing     line-up | breaks |  whitewater      dies | beach
 *   ~~~~~~~~~~~~~~~~~___/\_______/\______|_/\@@___|____@@@@@@________@@___|......
 *      -300        -210        -45       0                          165   240
 *
 * THE FRAME. Surfing maths is easiest when the wave stands still, so everything is
 * measured from the crest of one reference wave, `sea.wave`: that distance is
 * `u`, and it is also scene X. To get a place in the world, add `sea.wave.x`.
 *
 * While you surf, the reference is your wave. While you swim it is whichever wave
 * is nearest, so now and then it changes (`follow`). Then every stored `u` has to
 * move over by the same amount, which is what `takeShift` tells the graphics.
 */
export class Sea {
  /** Nearest the beach first. */
  waves: Wave[] = [];
  /** The reference wave: the one you ride, or the nearest one. */
  wave = new Wave();
  /** Behind the title screen the waves run on the spot, so that ride never reaches the beach. */
  frozen = false;
  /** Set by the weather: size of the waves born now, and how rough the surface is. */
  swell = 1;
  roughness = 1;
  private drift = 0; // how far the water has moved while frozen
  private shift = 0;
  private a = makeSlice();

  constructor() {
    this.waves = [this.wave];
  }

  /** Start again, with a crest at world `x` as the reference. */
  reset(x: number, playerX: number, playerZ: number, frozen: boolean) {
    this.frozen = frozen;
    this.shift = 0;
    this.wave = this.make(x);
    this.waves = [this.wave];
    this.update(0, playerX, playerZ);
  }

  private make(x: number) {
    const wave = new Wave();
    const spec = nextWave();
    wave.begin({ ...spec, size: spec.size * this.swell }, x);
    return wave;
  }

  update(dt: number, playerX: number, playerZ: number) {
    this.drift += tuning.wave.travelSpeed * dt;
    for (const wave of this.waves) {
      wave.update(dt, !this.frozen);
      wave.nearest(playerZ);
    }
    // New waves out at sea, and gone once they have run up the sand.
    const { spacing, reach } = tuning.sea;
    const out = playerX - reach;
    const inshore = Math.min(playerX + reach, tuning.coast.shore + spacing * 0.6);
    const { waves } = this;
    const last = () => waves[waves.length - 1];
    while (last().x - spacing > out) waves.push(this.make(last().x - spacing));
    while (waves[0].x + spacing < inshore) waves.unshift(this.make(waves[0].x + spacing));
    while (waves[0].x > inshore + spacing && waves[0] !== this.wave) waves.shift();
    while (last().x < out - spacing && last() !== this.wave) waves.pop();
  }

  /** The wave `k` places nearer the beach than the reference (negative = further out). */
  at(k: number): Wave | undefined {
    return this.waves[this.waves.indexOf(this.wave) - k];
  }

  /** Make the wave nearest to `u` the reference. Returns how far every `u` moves over. */
  follow(u: number): number {
    if (Math.abs(u) < tuning.sea.spacing * 0.55) return 0;
    const next = this.at(Math.round(u / tuning.sea.spacing));
    if (!next) return 0;
    const dx = this.wave.x - next.x;
    this.wave = next;
    this.shift += dx;
    return dx;
  }

  /** How far the scene has moved over since we last asked. */
  takeShift() {
    const dx = this.shift;
    this.shift = 0;
    return dx;
  }

  /** Which piece of real water is at u = 0. Ripples and foam flecks are pinned to this. */
  get flow() {
    return this.frozen ? this.drift : this.wave.x;
  }

  /** The next crest that will reach somebody at `u`, and how far away it still is. */
  incoming(u: number): { wave: Wave; distance: number } | null {
    const k = u >= 0 ? 0 : -1;
    const wave = this.at(k);
    return wave ? { wave, distance: u - k * tuning.sea.spacing } : null;
  }

  // ------------------------------------------------------------- the surface

  /** What you see: waves, swells and ripples. Used to place anything that floats. */
  surface(u: number, z: number): number {
    const k = Math.round(u / tuning.sea.spacing);
    const wave = this.at(k);
    if (!wave) return this.between(u, z);
    const sl = wave.slice(z - wave.pocketZ, this.a);
    const h = wave.heightInSlice(u - k * tuning.sea.spacing, sl);
    return h + this.between(u, z) + this.chop(u, z, sl.crest > 0.01 ? h / sl.crest : 0);
  }

  /** Lower swells halfway between the waves. They lift you, but never break. */
  between(u: number, z: number): number {
    const { spacing, betweenThickness } = tuning.sea;
    const middle = (Math.floor(u / spacing) + 0.5) * spacing;
    const d = (u - middle) / betweenThickness;
    return d > 3 || d < -3 ? 0 : this.betweenHeight(middle, z) * Math.exp(-d * d);
  }

  /** Height of the in-between swell whose top is at `middle`. */
  betweenHeight(middle: number, z: number): number {
    const x = middle + this.wave.x;
    const { shore, dieFrom } = tuning.coast;
    const k = tuning.sea.patchLength;
    const patch = 0.62 + 0.38 * Math.sin(z * k + 2) * Math.cos(z * k * 0.37 + 1);
    return tuning.sea.betweenHeight * patch * (1 - smoothstep(20, shore - dieFrom, x));
  }

  /**
   * Small ripples. Decoration only: the physics uses the smooth height so the
   * ride never feels jittery. `onFace` is 0 on flat water, 1 at a crest.
   */
  chop(u: number, z: number, onFace: number): number {
    const x = u + this.flow;
    const calm = 1 - 0.8 * smoothstep(tuning.coast.shore - 30, tuning.coast.shore, u + this.wave.x);
    const amount = lerp(tuning.wave.chopFlat, tuning.wave.chopFace, clamp(onFace * 3, 0, 1)) * calm * this.roughness;
    return (
      amount *
      (Math.sin(x * 0.62 + z * 0.31) + Math.sin(z * 0.83 - x * 0.27) * 0.7 + Math.sin(x * 0.19 - z * 0.47) * 0.6)
    );
  }
}

/** The surf spot nearest to `z`: the same reef repeats all the way along the coast. */
export const spotNear = (z: number) => Math.round(z / tuning.coast.spotGap) * tuning.coast.spotGap;
