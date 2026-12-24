import { tuning } from '../tuning';

/** A floating "+300 360 SPIN". Queued here, drawn by the HUD. */
export interface Popup { text: string; big: boolean }

/** How a ride ended decides what the pot is worth. */
export type BankKind = 'full' | 'noMultiplier' | 'nothing';

/**
 * THE SCORE
 * =========
 * Nothing you do on a wave is yours until you get off it cleanly:
 *
 *   pot         points earned on this ride so far, at risk
 *   multiplier  +1 for each clean trick or barrel
 *   total       safe points
 *
 * Leaving cleanly banks pot x multiplier. Losing the wave banks the bare pot.
 * Wiping out banks nothing. So a big multiplier makes every extra second on
 * the wave more tempting and more frightening.
 */
export class Score {
  total = 0;
  pot = 0;
  multiplier = 1;
  /** What the last ride banked, and the best so far. */
  lastBank = 0;
  lastLost = 0;
  best = 0;
  isNewBest = false;
  popups: Popup[] = [];

  reset() {
    this.total = this.best = 0;
    this.startRide();
  }

  startRide() {
    this.pot = 0;
    this.multiplier = 1;
    this.lastBank = this.lastLost = 0;
    this.isNewBest = false;
  }

  /** Quiet points that just tick up. */
  drip(points: number) {
    this.pot += points;
  }

  /** Points with a popup. `grows` also raises the multiplier. */
  award(points: number, label: string, grows: boolean) {
    this.pot += points;
    this.popups.push({ text: `+${Math.round(points)} ${label}`, big: false });
    if (grows && this.multiplier < tuning.score.maxMultiplier) this.multiplier++;
  }

  shout(text: string) {
    this.popups.push({ text, big: true });
  }

  /** What the pot would be worth if banked cleanly right now. */
  get worth() {
    return Math.round(this.pot) * this.multiplier;
  }

  bank(kind: BankKind) {
    const paid = kind === 'full' ? this.worth : kind === 'noMultiplier' ? Math.round(this.pot) : 0;
    this.lastBank = paid;
    this.lastLost = this.worth - paid;
    this.total += paid;
    this.isNewBest = paid > this.best;
    this.best = Math.max(this.best, paid);
    this.pot = 0;
    this.multiplier = 1;
  }
}

export const GRAB_NAMES = ['', 'NOSE GRAB', 'INDY', 'SUPERMAN'] as const;

/** "720 SPIN + BACKFLIP + INDY", and what it is worth before the landing is judged. */
export function describeTrick(spin: number, flip: number, grabTimes: readonly number[], airTime: number) {
  const s = tuning.score;
  const turns = Math.round(Math.abs(spin) / (Math.PI * 2));
  const flips = Math.round(Math.abs(flip) / (Math.PI * 2));
  const parts: string[] = [];
  let points = airTime * s.airPerSecond;
  if (turns) {
    parts.push(`${turns * 360} SPIN`);
    points += turns * s.spin360;
  }
  if (flips) {
    const count = ['', '', 'DOUBLE ', 'TRIPLE '][flips] ?? `${flips}x `;
    parts.push(count + (flip > 0 ? 'FRONTFLIP' : 'BACKFLIP'));
    points += flips * s.flip;
  }
  grabTimes.forEach((time, i) => {
    if (time < 0.15) return; // a tap is not a grab
    parts.push(GRAB_NAMES[i]);
    points += time * s.grabPerSecond;
  });
  return { name: parts.join(' + ') || 'AIR', points, isTrick: parts.length > 0 };
}
