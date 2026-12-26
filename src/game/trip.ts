import { tuning } from '../tuning';
import { clamp, smoothstep } from '../utils/math';

/**
 * WHAT A MAGIC SHAKE DOES TO YOU
 * ==============================
 *
 *   level   1 |      ____________
 *             |    /              \
 *           0 |___/                \____
 *             drink  kickIn   ...  fadeOut
 *
 * This is only the timing: how far gone you are right now. The surfing itself never
 * changes. Those who do change read `level`: the world bends (render/worldWarp.ts),
 * the picture melts (render/tripView.ts) and the sound drifts (audio.ts).
 */
export class Trip {
  /** Seconds to go. */
  left = 0;
  /** Seconds since the first sip, to move things with. Never jumps, not even on a second shake. */
  time = 0;
  private rise = 0; // 0..1

  /** Having another one keeps it going. It carries on from how far gone you are. */
  drink() {
    if (!this.active) this.time = 0;
    this.left = tuning.trip.duration;
  }

  reset() {
    this.left = this.rise = this.time = 0;
  }

  update(dt: number) {
    if (this.left <= 0) return;
    const t = tuning.trip;
    this.left = Math.max(0, this.left - dt);
    this.time += dt;
    // Up at its own pace, but never higher than the way down allows.
    this.rise = clamp(this.rise + dt / t.kickIn, 0, Math.min(1, this.left / t.fadeOut));
  }

  get active() {
    return this.left > 0;
  }

  /** 0 = sober, 1 = purple. */
  get level() {
    return smoothstep(0, 1, this.rise);
  }
}
