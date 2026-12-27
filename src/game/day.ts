import { tuning } from '../tuning';

/** The time of day, 0..24, round and round. The weather is always fine. */
export class Day {
  hour = tuning.sky.startHour;

  reset() {
    this.hour = tuning.sky.startHour;
  }

  /** Evenings take their time, nights hurry along. */
  update(dt: number) {
    const s = tuning.sky;
    const evening = this.hour > 17 && this.hour < 20;
    const night = this.hour > 20.5 || this.hour < 5;
    const pace = evening ? s.eveningPace : night ? s.nightPace : 1;
    this.hour = (this.hour + (dt / 60) * s.hoursPerMinute * pace) % 24;
  }
}
