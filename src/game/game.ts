import { tuning } from '../tuning';
import { clamp } from '../utils/math';
import { Player, type Grab, type Landing } from '../player/player';
import { SetList } from '../wave/sets';
import { Wave } from '../wave/wave';
import { describeTrick, Score } from './score';

/**
 * THE STATE MACHINE
 * =================
 *
 *              caught            Space (or too late)
 *   paddling ---------> popup --------------------------> riding
 *      ^   \               \ botched on a big wave       /   |  \
 *      |    \ missed        v                  foam got /    |   \ wave died,
 *      |     \            wipeout <--------------------      |    \ or you lost it
 *      |      v              |                               v     v
 *      |      +--------------|-----------------------------> rideEnd
 *      +---------------------+----------------------------------+
 *                 white-out, then a new wave
 *
 *   riding <--> airborne: off the lip and back. A bad landing goes to wipeout.
 *
 *   The barrel is a sub-state of riding, not a box of its own: steering, speed
 *   and danger all work the same in there. `player.inBarrel` says if we are in it.
 *
 * The rules: exactly one state is active. Each state is one entry in the
 * `states` table, with `enter` (runs once) and `update` (runs every step). The
 * only way to change state is `go`. So to understand any behaviour, find the
 * state it happens in and read that one block.
 */
export type StateName = 'paddling' | 'popup' | 'riding' | 'airborne' | 'wipeout' | 'rideEnd';
export type PopupResult = 'perfect' | 'ok' | 'early' | 'late';
export type EndReason = 'missed' | 'lost' | 'finished' | 'kickout';

/** What the player is pressing this step. Steering is already un-mirrored. */
export interface Controls {
  steer: number;
  /** W: paddle, pump, front flip. */
  up: boolean;
  /** S: stall, back flip. */
  down: boolean;
  /** 1, 2, 3 held, or 0. */
  grab: Grab;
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
  private sets = new SetList();

  state: StateName = 'paddling';
  /** Seconds in the current state. */
  time = 0;
  popupResult: PopupResult = 'ok';
  endReason: EndReason = 'finished';
  /** Seconds standing on this wave. */
  rideTime = 0;
  /** Seconds each grab was held during the current air, indexed by grab number. */
  private grabTimes = [0, 0, 0, 0];
  private lastTrick = '';
  /** Seconds in the barrel we are in or just left. */
  private tubeTime = 0;
  /** Why the last wipeout happened, for the HUD. */
  wipeoutReason = '';
  /** 0..1 white-out covering the switch between waves. */
  fade = 0;
  /** Goes up by one per wave, so visuals can notice a new one and reset. */
  waveCount = 0;
  private leaving = false;

  constructor() {
    this.nextWave();
  }

  /** Back to wave one. */
  restart() {
    this.sets.reset();
    this.score.reset();
    this.nextWave();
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
    /** Lying down, chasing the swell coming from behind. */
    paddling: {
      enter: () => this.player.startPaddling(),
      update: (c, dt) => {
        const result = this.player.paddle(c.steer, c.up, dt);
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
        const event = player.ride(c.steer, c.up, c.down, c.action, dt);
        this.scoreRiding(dt);

        const dying = wave.phase === 'dying'; // no cruel deaths on the last ripple
        if (event === 'launch') this.go('airborne');
        else if (dying && wave.amount <= tuning.waveLife.endHeight) this.endRide('finished');
        else if (event === 'kickout') this.endRide('kickout');
        else if (!dying && player.foamDanger >= 1) this.wipeOut(player.clipped ? 'Clipped by the lip' : 'Eaten by the whitewater');
        else if (!dying && player.loseDanger >= 1) this.endRide('lost');
      },
    },

    /** Off the lip. Spin, flip, grab, and be straight again before you land. */
    airborne: {
      enter: () => this.grabTimes.fill(0),
      update: (c, dt) => {
        this.rideTime += dt;
        const flip = (c.up ? 1 : 0) - (c.down ? 1 : 0);
        const landing = this.player.fly(c.steer, flip, c.grab, dt);
        if (c.grab) this.grabTimes[c.grab] += dt;
        if (landing) this.land(landing);
      },
    },

    /** Tumble about, then straight back out there. */
    wipeout: {
      enter: () => {
        this.score.bank('nothing');
        this.player.startTumble();
      },
      update: (c, dt) => {
        this.player.tumble(dt);
        if ((c.action && this.canSkip) || this.time >= tuning.wipeout.duration) this.leave();
      },
    },

    /** The wave is gone but we are still on the board: a clean finish. */
    rideEnd: {
      enter: () => this.score.bank(this.endReason === 'lost' ? 'noMultiplier' : 'full'),
      update: (c, dt) => {
        this.player.coast(this.endReason !== 'finished', dt);
        const { duration, missedDuration } = tuning.rideEnd;
        if ((c.action && this.canSkip) || this.time >= (this.endReason === 'missed' ? missedDuration : duration)) this.leave();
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

  /** Judge the pop-up timing, then either stand up or fall off. */
  private standUp() {
    const pu = tuning.popup;
    const t = this.popupProgress;
    if (t >= pu.sweetStart && t <= pu.sweetEnd) this.popupResult = 'perfect';
    else if (t >= pu.sweetStart - pu.okMargin && t <= pu.sweetEnd + pu.okMargin) this.popupResult = 'ok';
    else this.popupResult = t < pu.sweetStart ? 'early' : 'late';

    const botched = this.popupResult === 'early' || this.popupResult === 'late';
    if (botched && this.wave.spec.size >= tuning.sets.bigSize) {
      this.wipeOut(this.popupResult === 'early' ? 'Popped up too early' : 'Popped up too late');
      return;
    }
    const speed = { perfect: pu.perfectSpeed, ok: pu.okSpeed, early: pu.badSpeed, late: pu.badSpeed }[this.popupResult];
    this.player.startRiding(speed, botched ? 1 : 0);
    this.go('riding');
  }

  private land(landing: Landing) {
    const { player, score } = this;
    if (landing === 'crash') {
      this.wipeOut(player.foam > tuning.air.foamCrash ? 'Landed in the whitewater' : 'Landed all wrong');
      return;
    }
    const trick = describeTrick(player.spin, player.flip, this.grabTimes, player.airTime);
    const clean = landing === 'clean';
    // Variety pays: only a real trick, different from the last one, grows the multiplier.
    const repeat = trick.isTrick && trick.name === this.lastTrick;
    const counts = trick.isTrick && !repeat;
    if (trick.isTrick) this.lastTrick = trick.name;
    if (clean) {
      const points = trick.points + tuning.score.cleanLanding;
      if (repeat) score.award(points * tuning.score.repeatFactor, `${trick.name} AGAIN`, false);
      else score.award(points, trick.name, counts);
      if (counts) score.shout(`CLEAN LANDING x${score.multiplier}`);
    } else {
      score.award(trick.points * tuning.score.sketchyFactor, `SKETCHY ${trick.name}`, false);
    }
    this.go('riding');
  }

  /** Points that tick up while riding, plus the bonus for escaping a barrel. */
  private scoreRiding(dt: number) {
    const { player, score } = this;
    const s = tuning.score;
    const pocket = player.foam === 0 ? player.pocket * s.pocketPerSecond : 0;
    score.drip((s.perSecond + pocket + player.speed * s.perMetre) * dt);

    if (player.inBarrel) {
      this.tubeTime += dt;
      score.drip(s.barrelPerSecond * (1 + player.barrelDepth) * dt);
    } else if (this.tubeTime > 0 && player.foamDanger < 1) {
      if (this.tubeTime >= tuning.barrel.minTime) {
        score.award(s.barrelExit, `BARREL ${this.tubeTime.toFixed(1)}s`, true);
        score.shout(`OUT OF THE BARREL x${score.multiplier}`);
      }
      this.tubeTime = 0;
    }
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
    if (this.leaving && this.fade >= 1) this.nextWave();
  }

  private nextWave() {
    this.leaving = false;
    this.waveCount++;
    this.rideTime = this.tubeTime = 0;
    this.lastTrick = '';
    this.score.startRide();
    this.wave.begin(this.sets.next(), this.player.z - tuning.paddle.startAhead);
    this.go('paddling');
  }
}
