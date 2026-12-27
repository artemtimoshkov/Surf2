import type { Player } from '../player/player';
import { tuning } from '../tuning';
import { lerp } from '../utils/math';
import { type Sea, spotNear } from '../wave/sea';
import type { Wave } from '../wave/wave';
import { Buddy } from './buddy';

const SPOTS = 3; // the surf spot nearest to you and its neighbours
const random = (min: number, max: number) => lerp(min, max, Math.random());

/** What you are up to, as far as the others care. */
export interface You {
  /** Floating in the line-up, or paddling for a wave. */
  inLineup: boolean;
  /** The wave you are standing on, if any. */
  wave: Wave | null;
  /** Dolphins are here. Nobody paddles into that. */
  dolphins: boolean;
}

/** What happened when you met somebody. */
export type Meeting = 'shoved' | 'shovedYou' | 'knockedOff' | 'brushed' | 'crashed' | 'theyFell' | null;

/**
 * THE CROWD
 * =========
 * Decides who goes for which wave, and what happens when you run into somebody.
 * What each of them does after that is up to them, see buddy.ts.
 *
 * TAKING TURNS. Every wave is given away once, while it is still far out. If you are
 * waiting there it is normally left for you. But now and then somebody wants it too
 * (a rival): they paddle in right beside you and lean on you. Steer into them and
 * you win the shove, and the wave. If not they shove you, and are up before you.
 *
 * GETTING IN YOUR WAY. While you ride, every now and then somebody comes paddling
 * out right across your line. By chance alone that would almost never happen: the sea
 * is big. So we look where you will be in a few seconds, and send somebody there.
 *
 * NO ENDS. There is one crowd, living on a ring three surf spots long with you in the
 * middle. Whoever drops out of sight behind you turns up in front of you. The waves
 * repeat from spot to spot in the same way, so nobody can tell.
 */
export class Crowd {
  readonly buddies: Buddy[] = [];
  private given = new WeakSet<Wave>(); // waves somebody has already decided about

  /** Whoever is about to cross your line, and how far beside it they aim. */
  private crosser: Buddy | null = null;
  private crossMiss = 0;
  /** They are close enough to keep an eye on. */
  comingUp = false;
  private untilCross = 0; // seconds of riding

  constructor(
    private sea: Sea,
    private player: Player,
  ) {
    for (let i = 0; i < tuning.crowd.perSpot * SPOTS; i++) {
      const b = new Buddy(sea);
      b.chooseHome = this.findHome;
      this.buddies.push(b);
    }
  }

  /** Start over: most of them waiting, one swimming out, one on the beach. */
  reset() {
    const { perSpot } = tuning.crowd;
    const { spotGap, shore } = tuning.coast;
    this.given = new WeakSet();
    this.crosser = null;
    this.untilCross = random(tuning.crowd.crossGapMin, tuning.crowd.crossGapMax);
    for (const b of this.buddies) b.home.x = b.home.z = Infinity;
    this.buddies.forEach((b, i) => {
      const n = i % perSpot;
      b.z = spotNear(this.player.z) + (Math.floor(i / perSpot) - 1) * spotGap;
      this.findHome(b);
      if (n === 0) b.place(shore + random(6, 12), b.home.z + 14);
      else if (n === 1) b.place(random(40, 150), b.home.z);
      else b.place(b.home.x, b.home.z);
    });
  }

  /** A place in the nearest line-up with some room around it. */
  private findHome = (who: Buddy) => {
    const c = tuning.coast;
    const spot = spotNear(who.z);
    let best = -1;
    let { x, z } = who.home;
    for (let i = 0; i < 8; i++) {
      const tryX = c.crowdX - Math.random() * c.crowdDeep;
      const tryZ = spot + random(c.crowdFrom, c.crowdTo);
      let room = Infinity;
      for (const b of this.buddies) if (b !== who) room = Math.min(room, Math.hypot(b.home.x - tryX, b.home.z - tryZ));
      if (room <= best) continue;
      [best, x, z] = [room, tryX, tryZ];
    }
    who.home.x = x;
    who.home.z = z;
  };

  update(dt: number, you: You) {
    if (this.sea.frozen) return; // behind the title screen they just float
    this.giveWaves(you);
    this.crossYou(dt, you.wave, you.dolphins);
    const ring = SPOTS * tuning.coast.spotGap;
    for (const b of this.buddies) {
      b.update(dt, you.wave);
      const jump = Math.round((this.player.z - b.z) / ring) * ring;
      if (jump && b.state !== 'falling') {
        b.z += jump;
        b.home.z += jump;
      }
    }
    this.keepApart(dt);
  }

  private giveWaves(you: You) {
    const c = tuning.crowd;
    const { spotGap } = tuning.coast;
    const { player } = this;
    const yours = spotNear(player.z);
    for (const wave of this.sea.waves) {
      if (wave.phase !== 'swell' || wave.x < c.decideAt || this.given.has(wave)) continue;
      this.given.add(wave);
      if (wave.x > c.decideAt + 30) continue; // too late, it was already here when we started
      for (let k = -1; k <= 1; k++) {
        const spot = yours + k * spotGap;
        const waiting = this.buddies.filter((b) => b.state === 'sitting' && b.spot === spot && b.safe <= 0);
        if (k === 0 && you.inLineup) {
          if (Math.random() < c.rivals) this.sendRival(wave, waiting);
        } else if (Math.random() < c.takes) {
          // Only from where the wave will be good: just ahead of where it breaks.
          const able = waiting.filter((b) => b.z > spot + 2 && b.z < spot + 38);
          const who = able[Math.floor(Math.random() * able.length)];
          if (!who) continue;
          who.chase(wave, who.x + 8, who.z);
          const friend = able.find((b) => b !== who && b.z > who.z + 6);
          if (friend && Math.random() < c.joins) friend.chase(wave, friend.x + 8, friend.z, null, c.aheadSecond);
        }
      }
    }
  }

  /** The nearest one comes and sits in your way. */
  private sendRival(wave: Wave, waiting: Buddy[]) {
    const c = tuning.crowd;
    const { x, z } = this.player;
    const place = { x: x + 1, z: z + c.rivalGap };
    const far = (b: Buddy) => Math.hypot(b.x - place.x, b.z - place.z);
    const who = waiting.sort((a, b) => far(a) - far(b))[0];
    if (who && far(who) < c.rivalFrom) who.chase(wave, place.x, place.z, this.player);
  }

  /** Send somebody out across the line you are riding. `wave` is yours. */
  private crossYou(dt: number, wave: Wave | null, dolphins: boolean) {
    const c = tuning.crowd;
    const { player } = this;
    if (!wave) {
      this.comingUp = false;
      this.crosser = null;
      return;
    }
    // Seconds until our wave reaches this place, and how far down the line we will be by then.
    const secondsTo = (x: number) => (x - wave.x - wave.faceWidth * 0.4) / (tuning.wave.travelSpeed + c.crossSpeed);
    const lineAt = (seconds: number) => player.z + wave.peelSpeed * seconds + c.crossAhead - player.ahead + this.crossMiss;

    this.comingUp = false;
    const who = this.crosser;
    if (who) {
      const seconds = secondsTo(who.x);
      this.comingUp = seconds < c.crossSeen;
      if (seconds < 0 || who.state !== 'swimming' || !who.via) this.crosser = null;
      else if (seconds > 1.5) {
        // Aim for where we will meet. From here on they hold their course.
        who.via.x = who.x - c.crossSpeed * seconds - 6;
        who.via.z = lineAt(seconds);
      }
      return;
    }

    this.untilCross -= dt;
    if (this.untilCross > 0 || wave.breaking < 1 || wave.barrelPhase !== 'none' || dolphins) return;
    this.crossMiss = random(-c.crossMiss, c.crossMiss);
    const x = wave.x + wave.faceWidth * 0.4 + (tuning.wave.travelSpeed + c.crossSpeed) * c.crossTime;
    if (x > tuning.coast.shore - 5 || x - c.crossSpeed * c.crossTime > tuning.coast.shore - c.crossNearShore) return;
    // Borrow somebody from too far away to see, and let them come up from a dive.
    const away = (b: Buddy) => Math.abs(b.z - player.z);
    const idle = this.buddies.filter((b) => (b.state === 'sitting' || b.state === 'swimming') && away(b) > 200);
    const next = idle.sort((a, b) => away(b) - away(a))[0];
    if (!next) return;
    this.untilCross = random(c.crossGapMin, c.crossGapMax);
    const z = lineAt(c.crossTime);
    next.z = z;
    this.findHome(next);
    next.surfaceAt(x, z, { x: x - c.crossSpeed * c.crossTime - 6, z });
    this.crosser = next;
  }

  /** Is somebody paddling out across our line? Then no barrel just now. */
  get crossing() {
    return this.crosser !== null;
  }

  /** Nobody floats through anybody else, or through you. */
  private keepApart(dt: number) {
    const { buddies, player } = this;
    const { room } = tuning.crowd;
    const floats = (b: Buddy) => b.state === 'sitting' || b.state === 'swimming' || b.state === 'walking';
    const push = (b: Buddy, x: number, z: number) => {
      const dx = b.x - x;
      const dz = b.z - z;
      if (Math.abs(dx) > room || Math.abs(dz) > room) return;
      const d = Math.max(0.05, Math.hypot(dx, dz));
      if (d >= room) return;
      const go = Math.min(room - d, 3 * dt);
      b.x += (dx / d) * go;
      b.z += (dz / d) * go;
    };
    buddies.forEach((b, i) => {
      if (!floats(b)) return;
      push(b, player.x, player.z);
      for (let j = 0; j < buddies.length; j++) if (j !== i && buddies[j].state !== 'riding') push(b, buddies[j].x, buddies[j].z);
    });
  }

  // ------------------------------------------------------------- meeting you

  /** Somebody paddling for the very wave that is coming to you. */
  get rival(): Buddy | null {
    return this.buddies.find((b) => b.against && b.state === 'chasing') ?? null;
  }

  /** Is somebody else riding this wave, near you? */
  sharing(wave: Wave) {
    return this.buddies.some((b) => b.state === 'riding' && b.wave === wave && Math.abs(b.z - this.player.z) < 60);
  }

  /**
   * Did we touch anybody this step? `how` is what you are doing. On your feet, people
   * in the water are hard and people on a wave are soft: you knock them off.
   */
  meet(how: 'riding' | 'paddling' | 'floating'): Meeting {
    const c = tuning.crowd;
    const p = this.player;
    const height = p.airborne ? p.y : this.sea.surface(p.u, p.z);
    for (const b of this.buddies) {
      const dx = b.x - p.x;
      const dz = b.z - p.z;
      if (b.safe > 0 || Math.abs(dx) > 3 || Math.abs(dz) > 3) continue;
      if (b.state === 'falling' || b.state === 'walking' || b.under > 0.5 || p.under > 0.5) continue;
      if (Math.abs(b.height - height) > c.jumpOver) continue; // sailed right over them
      const d = Math.hypot(dx, dz);
      if (how === 'riding') {
        if (b.state === 'riding') {
          if (d > c.bumpReach) continue;
          b.fall();
          return 'knockedOff';
        }
        if (d > c.brushReach) continue;
        if (d > c.crashReach) {
          b.safe = 1.5;
          b.wobble = 1;
          // It is only a brush if we are not about to hit them squarely.
          if (this.closest(b) > c.crashReach) return 'brushed';
          b.safe = 0;
          continue;
        }
        b.fall();
        return 'crashed';
      }
      if (b.state === 'riding' && d < c.bumpReach) {
        b.fall();
        return 'theyFell';
      }
      if (how === 'paddling' && b.state === 'chasing' && d < c.shoveReach) {
        const leaning = p.steer * Math.sign(dz) > c.shoveLean;
        b.safe = 2;
        if (!leaning) return 'shovedYou';
        b.giveUp();
        return 'shoved';
      }
    }
    return null;
  }

  /** If both keep going like this, how near will we get? Also tells how soon. */
  private closest(b: Buddy, soon?: { seconds: number }) {
    const p = this.player;
    const vx = tuning.wave.travelSpeed - Math.sin(p.heading) * p.speed + Math.sin(b.heading) * b.speed;
    const vz = Math.cos(p.heading) * p.speed - Math.cos(b.heading) * b.speed;
    const dx = b.x - p.x;
    const dz = b.z - p.z;
    const t = (dx * vx + dz * vz) / Math.max(1, vx * vx + vz * vz);
    if (soon) soon.seconds = t;
    return t < 0 ? Infinity : Math.hypot(dx - vx * t, dz - vz * t);
  }

  /** Is there somebody in the water right where we are going? */
  get inTheWay() {
    const c = tuning.crowd;
    const soon = { seconds: 0 };
    return this.buddies.some(
      (b) => b.state !== 'riding' && b.state !== 'falling' && b.state !== 'walking' && !b.diving && this.closest(b, soon) < c.warnReach && soon.seconds < c.warnTime,
    );
  }
}
