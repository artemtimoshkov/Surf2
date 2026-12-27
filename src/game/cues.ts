import { tuning } from '../tuning';
import { clamp, damp, lerp, smoothstep } from '../utils/math';
import type { Game } from './game';

/**
 * WHAT THE SEA IS TELLING YOU
 *
 * There are no arrows and no signs in this game: the water itself shows you what to do.
 * This works out, from the simulation, how loudly it should say each thing. The water,
 * the lip, the mist and the light all read the same numbers, so they always agree.
 *
 * Everything is 0..1 and changes smoothly, so whoever draws it can use it as it is.
 * It only reads the game. It never changes it.
 */
export class Cues {
  // --- Waiting for a wave
  /** A wave you can catch is rolling in. Grows as it gets closer, 1 = swim NOW. */
  catch = 0;
  /** Where along the coast that wave is going to peak: the place to be. */
  peakZ = 0;

  // --- Do I have to dive?
  /** White water is coming for you. Grows from about four seconds away, 1 = dive NOW. 0 = this one will not hurt you. */
  dive = 0;

  // --- Riding
  /** You are in the powerful part of the wave. */
  pocket = 0;
  /** You are falling behind, into the white water. */
  behind = 0;
  /** You are getting too far ahead, where the wave has no power. */
  ahead = 0;
  /** Close enough to the lip to jump. */
  jump = 0;

  // --- The barrel
  /** The lip is about to throw: 0 nothing, 1 = it is a tube now. Stays 1 while open, and goes back to 0 as it falls shut. */
  tube = 0;
  /** It is safe to go in, and you are not in it yet. */
  enter = 0;
  /** You are in it. */
  inside = 0;
  /** How much time is left in there: 1 = it just opened, 0 = it is falling shut. Only means something while `tube` > 0. */
  left = 1;
  /** GET OUT. Starts a moment before it falls shut. */
  closing = 0;

  constructor(private game: Game) {}

  update(dt: number) {
    const { game } = this;
    const { player: p, wave, state } = game;
    const b = tuning.barrel;
    const c = tuning.cues;
    const ease = damp(c.ease, dt);
    const to = (from: number, want: number) => lerp(from, clamp(want, 0, 1), ease);

    const wait = game.nextWave;
    const incoming = game.sea.incoming(p.u);
    this.catch = to(this.catch, state === 'swimming' && wait < Infinity ? 1 - smoothstep(c.catchNow, c.catchFrom, wait) : 0);
    if (incoming) this.peakZ = p.z - incoming.wave.fold(p.z - incoming.wave.pocketZ);

    const hit = game.secondsToImpact;
    this.dive = to(this.dive, hit < Infinity && !p.isUnder ? 1 - smoothstep(tuning.swim.diveNow, c.diveFrom, hit) : 0);

    const riding = state === 'riding';
    this.pocket = to(this.pocket, riding ? p.pocket : 0);
    this.behind = to(this.behind, riding && !p.inBarrel ? smoothstep(0.05, 0.6, p.foam) : 0);
    this.ahead = to(this.ahead, riding ? smoothstep(tuning.danger.loseStart * 0.7, tuning.danger.loseFull, p.ahead - wave.pocketCenter) : 0);
    this.jump = to(this.jump, riding && p.canJump ? 1 : 0);

    // Until the lip comes down for good. Then the same thing backwards, only faster.
    this.tube = wave.tube;
    const { barrelPhase: phase, barrelClock: clock } = wave;
    this.left = phase === 'open' ? 1 - clock / b.openTime : phase === 'closing' ? 0 : 1;
    this.enter = to(this.enter, riding && p.canEnterBarrel ? 1 : 0);
    this.inside = to(this.inside, p.inBarrel ? 1 : 0);
    const warn = phase === 'closing' ? 1 : phase === 'open' ? smoothstep(b.openTime - c.closingFrom, b.openTime, clock) : 0;
    this.closing = to(this.closing, warn);
  }
}
