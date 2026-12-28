import type { Swing } from '../game/throwing';
import { damp, lerp, smoothstep } from '../utils/math';

/** Where the right hand is, in body metres from the middle between the feet. */
interface Hand { ahead: number; up: number; right: number }
const READY: Hand = { ahead: 0.24, up: 0.98, right: 0.27 };
const BACK: Hand = { ahead: -0.4, up: 1.02, right: 0.33 };
const AWAY: Hand = { ahead: 0.42, up: 0.92, right: 0.23 }; // here it leaves the hand, see `handAhead` and so on in tuning.ts
const HIGH: Hand = { ahead: 0.46, up: 1.5, right: 0.16 }; // and the arm goes on up

/**
 * The arm that throws, underhand: back like a pendulum, through past the knee, and up. Yours in puppet.ts and that of
 * the others in beachgoers.ts both ask here where the hand is.
 */
export class ThrowMotion {
  readonly hand: Hand = { ...READY };
  /** 0..1, how deep in the knees. */
  low = 0;

  update(dt: number, { back, since }: Swing) {
    const gone = smoothstep(0, 0.22, since);
    const again = smoothstep(0.45, 1.1, since);
    const goal = (part: keyof Hand) => {
      const ready = lerp(READY[part], BACK[part], back);
      if (again === 1) return ready;
      return lerp(lerp(AWAY[part], HIGH[part], gone), ready, again);
    };
    // Quick when it throws, calm otherwise.
    const rate = damp(since < 0.3 ? 38 : 14, dt);
    const { hand } = this;
    for (const part of ['ahead', 'up', 'right'] as const) hand[part] = lerp(hand[part], goal(part), rate);
    // A pendulum is lowest in the middle.
    this.low = lerp(this.low, back * 0.8, rate);
  }

  /** Lower while it passes the leg. */
  get dip() {
    return 0.14 * Math.exp(-(((this.hand.ahead - 0.02) / 0.16) ** 2));
  }
}
