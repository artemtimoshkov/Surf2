import { tuning } from '../tuning';
import { clamp, lerp } from '../utils/math';
import { Player, type Landing } from '../player/player';
import { nextWave } from '../wave/nextWave';
import { Wave } from '../wave/wave';
import { load, save } from '../utils/storage';
import { describeTrick, Score } from './score';

/**
 * THE STATE MACHINE
 * =================
 *
 *   waiting     sitting on the board, a wave is on its way
 *      |
 *   paddling    tap W to catch it           --> too slow: rideEnd
 *      |
 *   popup       caught, time the stand-up   --> outside the green: rideEnd, wave rolls on
 *      |
 *   riding      the real thing              --> eaten by foam: wipeout
 *      |                                    --> died, lost or kicked out: rideEnd
 *   airborne    off the lip and back        --> bad landing: wipeout
 *
 *   wipeout and rideEnd both lead, through a white-out, back to waiting.
 *
 *   The barrel is a sub-state of riding, not a box of its own: steering, speed
 *   and danger all work the same in there. `player.inBarrel` says if we are in it.
 *
 * AROUND IT ALL sits `mode`: the title screen, or playing. Behind the title a demo
 * ride goes on, steered by autopilot.ts, using this very same machine. There is no
 * clock and no end: you surf for as long as you like.
 *
 * The rules: exactly one state is active. Each state is one entry in the
 * `states` table, with `enter` (runs once) and `update` (runs every step). The
 * only way to change state is `go`. So to understand any behaviour, find the
 * state it happens in and read that one block.
 */
export type StateName = 'waiting' | 'paddling' | 'popup' | 'riding' | 'airborne' | 'wipeout' | 'rideEnd';
/** `missed`: too slow paddling. `early` / `late`: pop-up outside the green. */
export type EndReason = 'missed' | 'early' | 'late' | 'lost' | 'finished' | 'kickout';

export type Mode = 'title' | 'playing';

/** Things worth a noise. Collected here, played by audio.ts. */
export type Sound =
  | 'stroke' | 'popup' | 'launch' | 'land' | 'sketchy' | 'score' | 'bigScore' | 'wipeout' | 'bank' | 'missed'
  | 'barrel' | 'start';

/** What the player is pressing this step. Steering is already un-mirrored. */
export interface Controls {
  steer: number;
  /** W held: front flip. */
  up: boolean;
  /** True only on the step W went down: one paddle stroke. */
  stroke: boolean;
  /** S: stall, back flip. */
  down: boolean;
  /** True only on the step Space went down. */
  action: boolean;
}

interface State {
  enter?: () => void;
  update: (c: Controls, dt: number) => void;
}

export class Game {
  readonly wave = new Wave();
  readonly player = new Player(this.wave);
  readonly score = new Score();

  mode: Mode = 'title';
  /** The most points anybody has banked from one wave on this device. */
  bestWave = load('bestWave', 0);
  isRecord = false; // did the last wave set it?
  sounds: Sound[] = [];

  state: StateName = 'waiting';
  /** Seconds in the current state. */
  time = 0;
  endReason: EndReason = 'finished';
  /** Seconds standing on this wave. */
  rideTime = 0;
  private lastTrick = '';
  /** Is it nearly time to paddle? */
  get waveIsClose() {
    const w = tuning.waiting;
    return this.player.u < tuning.paddle.startDistance + w.readyTime * tuning.wave.travelSpeed;
  }
  /** Did the last wave get away before we were on our feet? */
  get neverStood() {
    return this.endReason === 'missed' || this.endReason === 'early' || this.endReason === 'late';
  }
  get isBigWave() {
    return this.wave.spec.size >= tuning.variety.bigSize;
  }

  /** Seconds in the barrel we are in or just left. */
  private tubeTime = 0;
  barrelPaid = false; // has the current barrel paid its exit bonus?
  /** Why the last wipeout happened, for the HUD. */
  wipeoutReason = '';
  /** 0..1 white-out covering the switch between waves. */
  fade = 0;
  /** Goes up by one per wave, so visuals can notice a new one and reset. */
  waveCount = 0;
  private leaving = false;

  constructor() {
    this.startDemo();
  }

  /** GO. Also the restart. */
  startRun() {
    this.mode = 'playing';
    this.waveCount = 0;
    this.endReason = 'finished';
    this.score.reset();
    this.untilBarrel = tuning.barrel.first;
    this.newWave();
    this.sounds.push('start');
  }

  /** An endless easy ride to look at behind the menus. */
  private startDemo() {
    this.leaving = false;
    this.wave.beginMidRide({ ...nextWave(true), size: 1, duration: Infinity });
    this.player.startMidRide(tuning.pocket.center + 6);
    this.waveCount++; // tells the camera and trail to jump
    this.go('riding');
  }

  update(controls: Controls, dt: number) {
    this.time += dt;
    this.wave.update(dt);
    this.states[this.state].update(controls, dt);
    this.updateFade(dt);
  }

  private go(next: StateName) {
    this.state = next;
    this.time = 0;
    this.states[next].enter?.();
  }

  private readonly states: Record<StateName, State> = {
    /** Nothing to do but watch the horizon. */
    waiting: {
      enter: () => {
        const w = tuning.waiting;
        // Nobody wants a long wait after a near miss.
        const retry = this.waveCount > 1 && this.neverStood;
        const long = lerp(w.minTime, w.maxTime, Math.random());
        this.player.startWaiting(this.waveCount === 1 ? w.firstTime : retry ? w.retryTime : long);
      },
      update: (_, dt) => {
        if (this.player.wait(dt)) this.go('paddling');
      },
    },

    /** Lying down, chasing the swell coming from behind. */
    paddling: {
      update: (c, dt) => {
        if (c.stroke) this.sounds.push('stroke');
        const result = this.player.paddle(c.steer, c.stroke, dt);
        if (result === 'caught') this.go('popup');
        else if (result === 'missed') this.endRide('missed');
      },
    },

    /** The wave has us. Press Space as the marker crosses the sweet zone. */
    popup: {
      enter: () => this.wave.startBreaking(),
      update: (c, dt) => {
        this.player.popUp(dt);
        if (c.action || this.popupProgress >= 1) this.standUp();
      },
    },

    /** The real thing. Two meters can end it early, or the wave runs out. */
    riding: {
      update: (c, dt) => {
        const { player, wave } = this;
        this.rideTime += dt;
        const event = player.ride(c.steer, c.down, c.action, dt);
        this.scoreRiding(dt);
        this.bringBarrels(dt);

        const dying = wave.phase === 'dying'; // no cruel deaths on the last ripple
        if (event === 'launch') {
          this.sounds.push('launch');
          this.go('airborne');
        } else if (dying && wave.amount <= tuning.waveLife.endHeight) this.endRide('finished');
        else if (event === 'kickout') this.endRide('kickout');
        else if (player.tubing && player.ahead < tuning.barrel.fullReach && wave.barrelPhase === 'closing' && wave.tube < tuning.barrel.shutAt) this.wipeOut('The barrel shut on you');
        else if (!dying && player.foamDanger >= 1) this.wipeOut('Eaten by the whitewater');
        else if (!dying && player.loseDanger >= 1) this.endRide('lost');
      },
    },

    /** Off the lip. Spin, flip, and be straight again before you land. */
    airborne: {
      update: (c, dt) => {
        this.rideTime += dt;
        const flip = (c.up ? 1 : 0) - (c.down ? 1 : 0);
        const landing = this.player.fly(c.steer, flip, dt);
        if (landing) this.land(landing);
      },
    },

    /** Tumble about, then straight back out there. */
    wipeout: {
      enter: () => {
        this.score.bank('nothing');
        this.sounds.push('wipeout');
        this.player.startTumble();
      },
      update: (c, dt) => {
        this.player.tumble(dt);
        if ((c.action && this.canSkip) || this.time >= tuning.wipeout.duration) this.leave();
      },
    },

    /** The wave is gone but we are still on the board: a clean finish. */
    rideEnd: {
      enter: () => {
        this.score.bank(this.endReason === 'lost' ? 'noMultiplier' : 'full');
        this.sounds.push(this.neverStood ? 'missed' : 'bank');
        this.isRecord = this.mode === 'playing' && this.score.lastBank > this.bestWave;
        if (this.isRecord) save('bestWave', (this.bestWave = this.score.lastBank));
      },
      update: (c, dt) => {
        this.player.coast(this.endReason !== 'finished', dt);
        const { duration, missedDuration } = tuning.rideEnd;
        if ((c.action && this.canSkip) || this.time >= (this.neverStood ? missedDuration : duration)) this.leave();
      },
    },
  };

  /** 0..1 position of the pop-up timing marker. */
  get popupProgress() {
    return clamp(this.time / tuning.popup.duration, 0, 1);
  }

  /** Space moves on after a fall or a finished ride, but not so soon that mashing it skips the fun. */
  get canSkip() {
    return this.time >= tuning.skipAfter;
  }

  /** Hit the green and you are up. Anything else, and the wave rolls under you. */
  private standUp() {
    const { sweetStart, sweetEnd } = tuning.popup;
    const t = this.popupProgress;
    if (t < sweetStart) this.endRide('early');
    else if (t > sweetEnd) this.endRide('late');
    else {
      this.player.startRiding();
      this.sounds.push('popup');
      this.go('riding');
    }
  }

  private land(landing: Landing) {
    const { player, score } = this;
    if (landing === 'crash') {
      this.wipeOut(player.foam > tuning.air.foamCrash ? 'Landed in the whitewater' : 'Landed all wrong');
      return;
    }
    if (this.mode !== 'playing') return this.go('riding'); // the demo does not score
    const trick = describeTrick(player.spin, player.flip, player.airTime);
    const clean = landing === 'clean';
    this.sounds.push(clean ? 'land' : 'sketchy');
    score.biggestAir = Math.max(score.biggestAir, player.airHeight);
    // Variety pays: only a real trick, different from the last one, grows the multiplier.
    const repeat = trick.isTrick && trick.name === this.lastTrick;
    const counts = trick.isTrick && !repeat;
    if (trick.isTrick) this.lastTrick = trick.name;
    if (clean) {
      const points = trick.points + tuning.score.cleanLanding;
      if (repeat) score.award(points * tuning.score.repeatFactor, `${trick.name} AGAIN`, false);
      else score.award(points, trick.name, counts);
      if (counts) this.shoutScore(`CLEAN LANDING x${score.multiplier}`);
    } else {
      score.award(trick.points * tuning.score.sketchyFactor, `SKETCHY ${trick.name}`, false);
    }
    this.go('riding');
  }

  /** Every so often, once enough time has been spent on waves, one of them turns into a barrel. */
  private bringBarrels(dt: number) {
    if (this.mode !== 'playing') return;
    this.untilBarrel -= dt;
    if (this.untilBarrel > 0 || !this.wave.startBarrel()) return;
    this.untilBarrel = lerp(tuning.barrel.gapMin, tuning.barrel.gapMax, Math.random());
    this.sounds.push('barrel');
  }
  private untilBarrel = 0; // seconds of riding

  /** Points that tick up while riding, plus the bonus for escaping a barrel. */
  private scoreRiding(dt: number) {
    if (this.mode !== 'playing') return;
    const { player, score } = this;
    const s = tuning.score;
    const pocket = player.foam === 0 ? player.pocket * s.pocketPerSecond : 0;
    score.drip((s.perSecond + pocket + player.speed * s.perMetre) * dt);

    if (this.wave.barrelPhase === 'none') this.barrelPaid = false;
    if (player.inBarrel) {
      this.tubeTime += dt;
      score.longestBarrel = Math.max(score.longestBarrel, this.tubeTime);
      score.drip(s.barrelPerSecond * (1 + player.barrelDepth) * dt);
    } else if (this.tubeTime > 0 && player.foamDanger < 1) {
      // One bonus per barrel, so bobbing in and out of the same one earns nothing extra.
      if (this.tubeTime >= tuning.barrel.minTime && !this.barrelPaid) {
        this.barrelPaid = true;
        score.award(s.barrelExit, `BARREL ${this.tubeTime.toFixed(1)}s`, true);
        this.shoutScore(`OUT OF THE BARREL x${score.multiplier}`);
      }
      this.tubeTime = 0;
    }
  }

  private shoutScore(text: string) {
    this.score.shout(text);
    this.sounds.push('bigScore');
  }

  private wipeOut(reason: string) {
    this.wipeoutReason = reason;
    this.go('wipeout');
  }

  private endRide(reason: EndReason) {
    this.endReason = reason;
    this.go('rideEnd');
  }

  /** Ask for the next wave. It is swapped in once the screen is fully white. */
  private leave() {
    this.leaving = true;
  }

  private updateFade(dt: number) {
    this.fade = clamp(this.fade + ((this.leaving ? 1 : -1) * dt) / tuning.fadeTime, 0, 1);
    if (this.leaving && this.fade >= 1) this.newWave();
  }

  private newWave() {
    if (this.mode !== 'playing') return this.startDemo();
    this.leaving = false;
    this.waveCount++;
    this.rideTime = this.tubeTime = 0;
    this.lastTrick = '';
    this.score.startRide();
    this.wave.begin(nextWave(this.waveCount === 1), this.player.z - tuning.paddle.startAhead);
    this.go('waiting');
  }
}
