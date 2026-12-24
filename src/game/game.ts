import { tuning } from '../tuning';
import { clamp } from '../utils/math';
import { Player } from '../player/player';
import { SetList } from '../wave/sets';
import { Wave } from '../wave/wave';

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
 * The rules: exactly one state is active. Each state is one entry in the
 * `states` table, with `enter` (runs once) and `update` (runs every step). The
 * only way to change state is `go`. So to understand any behaviour, find the
 * state it happens in and read that one block.
 */
export type StateName = 'paddling' | 'popup' | 'riding' | 'wipeout' | 'rideEnd';
export type PopupResult = 'perfect' | 'ok' | 'early' | 'late';
export type EndReason = 'missed' | 'lost' | 'finished';

/** What the player is pressing this step. Steering is already un-mirrored. */
export interface Controls {
  steer: number;
  paddle: boolean;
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
  private sets = new SetList();

  state: StateName = 'paddling';
  /** Seconds in the current state. */
  time = 0;
  popupResult: PopupResult = 'ok';
  endReason: EndReason = 'finished';
  /** Seconds standing on this wave, and the best so far this session. */
  rideTime = 0;
  bestRide = 0;
  isNewBest = false;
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
    this.bestRide = 0;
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
        const result = this.player.paddle(c.steer, c.paddle, dt);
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
      enter: () => {
        this.rideTime = 0;
      },
      update: (c, dt) => {
        this.rideTime += dt;
        this.player.ride(c.steer, dt);
        const dying = this.wave.phase === 'dying'; // no cruel deaths on the last ripple
        if (dying && this.wave.amount <= tuning.waveLife.endHeight) this.endRide('finished');
        else if (!dying && this.player.foamDanger >= 1) this.go('wipeout');
        else if (!dying && this.player.loseDanger >= 1) this.endRide('lost');
      },
    },

    /** Tumble about, then straight back out there. */
    wipeout: {
      enter: () => this.player.startTumble(),
      update: (c, dt) => {
        this.player.tumble(dt);
        if ((c.action && this.canSkip) || this.time >= tuning.wipeout.duration) this.leave();
      },
    },

    /** The wave is gone but we are still on the board: a clean finish. */
    rideEnd: {
      enter: () => {
        this.isNewBest = this.endReason !== 'missed' && this.rideTime > this.bestRide;
        if (this.isNewBest) this.bestRide = this.rideTime;
      },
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
      this.rideTime = 0;
      this.go('wipeout');
      return;
    }
    const speed = { perfect: pu.perfectSpeed, ok: pu.okSpeed, early: pu.badSpeed, late: pu.badSpeed }[this.popupResult];
    this.player.startRiding(speed, botched ? 1 : 0);
    this.go('riding');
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
    this.wave.begin(this.sets.next(), this.player.z - tuning.paddle.startAhead);
    this.go('paddling');
  }
}
