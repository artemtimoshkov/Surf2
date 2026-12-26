import { tuning } from '../tuning';
import { clamp, lerp, smoothstep } from '../utils/math';

const random = (min: number, max: number) => lerp(min, max, Math.random());

/**
 * THE TIME OF DAY, AND STORMS
 * ===========================
 * Two slow things that know nothing of each other:
 *
 *   hour    0..24, round and round. Evenings take their time, nights hurry along.
 *   storm   0 = blue sky, 1 = pouring. It gathers, stays a while, and clears up.
 *
 * Surfing works the same in any weather. A storm only makes the waves that are born
 * during it bigger (`swell`). They start far out, so they arrive a little after the
 * rain does, and keep coming for a while when it has stopped.
 */
export class Weather {
  hour = 0;
  storm = 0;
  /** 0..1, how bright a flash of lightning is right now. */
  flash = 0;
  private stormy = false; // is it on its way in, or on its way out?
  private change = 0; // seconds until that turns round
  private untilFlash = 0;
  private sinceFlash = Infinity;
  private thunderIn = Infinity;

  constructor() {
    this.reset();
  }

  /** A fine morning. */
  reset() {
    const s = tuning.sky;
    this.hour = s.startHour;
    this.storm = this.flash = 0;
    this.stormy = false;
    this.change = s.firstStorm;
    this.sinceFlash = this.thunderIn = Infinity;
    this.untilFlash = 0;
  }

  /** Returns true when it thunders. */
  update(dt: number): boolean {
    const s = tuning.sky;
    const evening = this.hour > 17 && this.hour < 20;
    const night = this.hour > 20.5 || this.hour < 5;
    const pace = evening ? s.eveningPace : night ? s.nightPace : 1;
    this.hour = (this.hour + (dt / 60) * s.hoursPerMinute * pace) % 24;

    this.change -= dt;
    if (this.change <= 0) this.turn(!this.stormy);
    this.storm = clamp(this.storm + ((this.stormy ? 1 : -1) * dt) / s.gather, 0, 1);
    return this.lightning(dt);
  }

  /** Bring a storm in, or send it away. */
  turn(stormy: boolean) {
    const s = tuning.sky;
    this.stormy = stormy;
    this.change = s.gather + (stormy ? random(s.stormMin, s.stormMax) : random(s.calmMin, s.calmMax));
    this.untilFlash = random(s.flashMin, s.flashMax);
  }

  private lightning(dt: number) {
    const s = tuning.sky;
    if (this.storm > 0.7) this.untilFlash -= dt;
    if (this.untilFlash <= 0 && this.storm > 0.7) {
      this.untilFlash = random(s.flashMin, s.flashMax);
      this.sinceFlash = 0;
      this.thunderIn = random(0.8, 3); // sound is slower than light
    }
    // One soft swell of light, far away behind the clouds. Never a flicker.
    this.sinceFlash += dt;
    this.flash = this.sinceFlash < 2 ? smoothstep(0, 0.12, this.sinceFlash) * Math.exp(-this.sinceFlash * 3.5) : 0;
    this.thunderIn -= dt;
    if (this.thunderIn > 0) return false;
    this.thunderIn = Infinity;
    return true;
  }

  /** How much bigger the waves are that are born now. */
  get swell() {
    return lerp(1, tuning.sky.stormWaves, this.storm);
  }

  /** How much rougher the surface is. */
  get chop() {
    return lerp(1, tuning.sky.stormChop, this.storm);
  }
}
