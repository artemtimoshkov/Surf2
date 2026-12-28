import { tuning } from '../tuning';
import { load, save } from '../utils/storage';

/** A floating "360 spin +300". Queued here, drawn by the HUD. */
export interface Popup { text: string; points: number }

/** How a ride ended decides what the pot is worth. */
export type BankKind = 'full' | 'noMultiplier' | 'nothing';

/**
 * THE SCORE
 * =========
 * Nothing you do on a wave is yours until you get off it cleanly:
 *
 *   pot         points earned on this ride so far, at risk
 *   multiplier  +1 for each clean trick or barrel
 *   total       safe points. This browser keeps them for your next visit
 *
 * Leaving cleanly banks pot x multiplier. Losing the wave banks the bare pot.
 * Wiping out banks nothing. So a big multiplier makes every extra second on
 * the wave more tempting and more frightening.
 */
export class Score {
  total = load('points', 0);
  pot = 0;
  multiplier = 1;
  /** What the last ride banked, and the best so far. */
  lastBank = 0;
  lastLost = 0;
  best = 0;
  popups: Popup[] = [];

  /** Records since you pressed GO. */
  longestBarrel = 0; // seconds
  biggestAir = 0; // metres

  /** A new visit. Your points stay. */
  reset() {
    this.best = this.longestBarrel = this.biggestAir = 0;
    this.startRide();
  }

  startRide() {
    this.pot = 0;
    this.multiplier = 1;
    this.lastBank = this.lastLost = 0;
  }

  /** Quiet points that just tick up. */
  drip(points: number) {
    this.pot += points;
  }

  /** Points with a popup, if it has a name. `grows` also raises the multiplier. */
  award(points: number, label: string, grows: boolean) {
    this.pot += points;
    if (label) this.say(label, points);
    if (grows && this.multiplier < tuning.score.maxMultiplier) this.multiplier++;
  }

  /** Points that are safe at once, for something you did on the beach. */
  win(points: number) {
    this.keep(points);
  }

  /** Safe from here on, also when you close the game. */
  private keep(points: number) {
    if (points <= 0) return;
    // Read before adding: the game may be open in a second tab that earned points as well.
    this.total = load('points', this.total) + points;
    save('points', this.total);
  }

  say(text: string, points: number) {
    this.popups.push({ text, points: Math.round(points) });
  }

  /** What the pot would be worth if banked cleanly right now. */
  get worth() {
    return Math.round(this.pot) * this.multiplier;
  }

  bank(kind: BankKind) {
    const paid = kind === 'full' ? this.worth : kind === 'noMultiplier' ? Math.round(this.pot) : 0;
    this.lastBank = paid;
    this.lastLost = this.worth - paid;
    this.keep(paid);
    this.best = Math.max(this.best, paid);
    this.pot = 0;
    this.multiplier = 1;
  }
}

/** "720 spin + backflip", and what it is worth before the landing is judged. */
export function describeTrick(spin: number, flip: number, airTime: number) {
  const s = tuning.score;
  const turns = Math.round(Math.abs(spin) / (Math.PI * 2));
  const flips = Math.round(Math.abs(flip) / (Math.PI * 2));
  const parts: string[] = [];
  let points = airTime * s.airPerSecond;
  if (turns) {
    parts.push(`${turns * 360} spin`);
    points += turns * s.spin360;
  }
  if (flips) {
    const count = ['', '', 'double ', 'triple '][flips] ?? `${flips}x `;
    parts.push(count + (flip > 0 ? 'frontflip' : 'backflip'));
    points += flips * s.flip;
  }
  return { name: parts.join(' + '), points, isTrick: parts.length > 0 };
}
