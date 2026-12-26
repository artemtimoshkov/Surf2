import { drift, makeFloater, type Rider, toss } from '../player/rider';
import { tuning } from '../tuning';
import { clamp, damp, lerp, smoothstep } from '../utils/math';
import { bump } from '../wave/beach';
import { depthAt, groundAt } from '../wave/ground';
import { type Sea, spotNear } from '../wave/sea';
import type { Wave } from '../wave/wave';

const TURN = Math.PI * 2;
const offTurn = (a: number) => a - Math.round(a / TURN) * TURN;
const random = (min: number, max: number) => lerp(min, max, Math.random());
const OUT_TO_SEA = Math.PI / 2;

/**
 *   sitting   in the line-up, waiting for a turn
 *      |      the crowd says: this wave is yours (see crowd.ts)
 *   chasing   gets into place, then paddles for it      --> shoved, or too late: sitting
 *      |
 *   riding    swings up and down the face, now and then an air
 *      |  |        \--> falling --> swimming
 *      |  \--> leaves over the back, swimming
 *   walking   rode it to the beach: a little stroll, then back in
 *      |
 *   swimming  back out to the line-up, diving under the whitewater
 */
export type BuddyState = 'sitting' | 'chasing' | 'riding' | 'falling' | 'swimming' | 'walking';

/**
 * Another surfer. They follow the same waves as you, but there is no real physics
 * here: riding is a smooth swing up and down the face that keeps pace with the
 * breaking point. From the beach you cannot tell the difference.
 *
 * Places are kept in the world (`x`, `z`), because they are often not on the wave
 * the scene is measured from.
 */
export class Buddy implements Rider {
  state: BuddyState = 'sitting';
  x = 0;
  z = 0;
  heading = OUT_TO_SEA;
  speed = 0;
  /** Where in the line-up they like to sit. */
  home = { x: 0, z: 0 };
  /** The wave they are chasing or riding. */
  wave: Wave | null = null;
  /** Chasing: the place to paddle from. */
  private take = { x: 0, z: 0 };
  /** Paddling out by way of this place, instead of straight home. */
  via: { x: number; z: number } | null = null;
  /** Second on the wave: rides this much further from the foam. */
  private lane = 0;
  /** Going for the same wave as this person: you. */
  against: { readonly x: number; readonly z: number } | null = null;
  /** Seconds in which nobody bumps into them again. */
  safe = 0;

  // --- Riding
  private across = 0; // metres in front of the crest of their wave
  private acrossRate = 0;
  private swing = 0; // where they are in the swing up and down, radians
  private time = 0; // seconds in this state
  private leaveAt = 0;
  private fallAt = Infinity;
  private leaving = false;
  private inFoam = 0;
  private triedAir = false;
  private vy = 0;
  private airFor = 0;
  private airTime = 0;
  private twirl = 0; // how far this air spins

  // --- Swimming and walking
  private downFor = 0; // seconds left of this dive
  private goal = { x: 0, z: 0 };
  private pause = 0;

  // --- What the picture needs, see `Rider`
  y = 0;
  steer = 0;
  carve = 0;
  slope = { du: 0, dz: 0 };
  effort = 0;
  sit = 1;
  stand = 0;
  wobble = 0;
  absorb = 0;
  afoot = 0;
  under = 0;
  airborne = false;
  spin = 0;
  flip = 0;
  readonly inBarrel = false;
  body = makeFloater();
  board = makeFloater();

  constructor(private sea: Sea) {}

  get u() {
    return this.x - this.sea.wave.x;
  }
  get diving() {
    return this.downFor > 0;
  }
  get tumbling() {
    return this.state === 'falling';
  }
  get isWet() {
    return this.sea.surface(this.u, this.z) > groundAt(this.x, this.z) + 0.05;
  }
  /** Metres ahead of the breaking point of their wave. */
  get ahead() {
    return this.wave ? this.wave.fold(this.z - this.wave.pocketZ) : 0;
  }
  /** Height of the feet, wherever they are. */
  get height() {
    return this.airborne || this.afoot > 0.5 || this.under > 0.1 ? this.y : this.sea.surface(this.u, this.z);
  }

  private go(next: BuddyState) {
    this.state = next;
    this.time = 0;
    this.via = null;
    if (next !== 'chasing' && next !== 'riding') {
      this.wave = null;
      this.against = null;
    }
  }

  /** Put them somewhere, doing something sensible for that place. */
  place(x: number, z: number) {
    this.x = x;
    this.z = z;
    this.speed = this.effort = this.wobble = this.under = this.downFor = 0;
    this.airborne = false;
    if (x > tuning.coast.shore) {
      this.stroll();
      this.afoot = this.stand = 1;
      this.sit = 0;
    } else {
      this.afoot = this.stand = 0;
      const atHome = Math.hypot(x - this.home.x, z - this.home.z) < 3;
      this.sit = atHome ? 1 : 0;
      this.go(atHome ? 'sitting' : 'swimming');
    }
  }

  /** Go for this wave, from there. */
  chase(wave: Wave, x: number, z: number, against: Buddy['against'] = null, lane = 0) {
    this.go('chasing');
    this.lane = lane;
    this.wave = wave;
    this.take.x = x;
    this.take.z = z;
    this.against = against;
  }

  /** Come up from a dive over there, and paddle out by way of `via`. */
  surfaceAt(x: number, z: number, via: { x: number; z: number }) {
    this.place(x, z);
    this.sit = 0;
    this.go('swimming');
    this.via = via;
    this.heading = Math.atan2(x - via.x, via.z - z);
    this.speed = tuning.crowd.crossSpeed;
    this.under = 1;
    this.downFor = 0.4;
  }

  /** Somebody shoved them, or was quicker. */
  giveUp() {
    this.go('sitting');
    this.wobble = 1;
    this.safe = 2;
  }

  fall() {
    const wave = this.wave ?? this.sea.wave;
    const y = Math.max(this.height, wave.height(this.x - wave.x, this.z));
    this.go('falling');
    this.wave = wave;
    toss(this.body, this.board, this.x - wave.x, y, this.z, Math.cos(this.heading) * this.speed * tuning.wipeout.keepSpeed);
    this.airborne = false;
    this.under = this.downFor = this.steer = this.carve = this.sit = this.afoot = 0;
    this.safe = 3;
  }

  /** `yours` is the wave you are riding, if any. */
  update(dt: number, yours: Wave | null) {
    this.time += dt;
    this.safe -= dt;
    this.wobble = Math.max(0, this.wobble - dt / 1.2);
    this.absorb = Math.max(0, this.absorb - tuning.pose.absorbRate * dt);
    switch (this.state) {
      case 'sitting': return this.wait(dt);
      case 'chasing': return this.paddle(dt, yours);
      case 'riding': return this.ride(dt, yours);
      case 'falling': return this.tumble(dt);
      case 'swimming': return this.swim(dt);
      case 'walking': return this.walk(dt);
    }
  }

  // --------------------------------------------------------------- in the water

  private wait(dt: number) {
    this.speed = lerp(this.speed, 0, damp(2, dt));
    this.effort = lerp(this.effort, 0, damp(5, dt));
    this.sit = lerp(this.sit, 1, damp(3, dt));
    this.lieDown(dt);
    // Turn to look for the next one, each a little their own way.
    this.turnTo(OUT_TO_SEA + Math.sin(this.home.z * 3.1) * 0.6, 0.9, dt);
    this.advance(dt);
    if (Math.hypot(this.x - this.home.x, this.z - this.home.z) > 9) this.go('swimming');
  }

  private paddle(dt: number, yours: Wave | null) {
    const { wave } = this;
    const c = tuning.crowd;
    if (!wave) return this.go('sitting');
    this.across = this.x - wave.x;
    // Someone is up already, it broke without them, or it has gone by.
    if (yours === wave && this.across < c.lookFrom) return this.giveUp();
    if (this.across < 0 || (wave.breaking > 0 && this.ahead < 4)) return this.go('sitting');
    this.sit = lerp(this.sit, 0, damp(5, dt));
    this.lieDown(dt);
    if (this.across > tuning.paddle.startDistance + 1) {
      const far = this.swimTowards(this.take.x, this.take.z, dt);
      if (far < 1.5) this.turnTo(-1.1, 2.5, dt);
    } else {
      this.turnTo(-1.2, 3, dt);
      this.speed = lerp(this.speed, tuning.paddle.maxSpeed, damp(1.8, dt));
      this.effort = lerp(this.effort, 1, damp(6, dt));
      this.advance(dt);
      if (this.against) {
        // Side by side with you, and leaning in.
        this.x += clamp((this.against.x - this.x) * 2, -2.5, 2.5) * dt;
        this.z += clamp(this.against.z - this.z, -1, 1) * c.rivalClose * dt;
      }
    }
    if (this.across < c.standAt) this.standUp();
  }

  private standUp() {
    const c = tuning.crowd;
    this.state = 'riding';
    this.time = this.inFoam = this.acrossRate = this.airTime = 0;
    this.leaving = false;
    this.triedAir = true;
    this.swing = -Math.PI / 2;
    this.speed = 8;
    // Some go all the way to the beach, some fall, the rest leave when they have had enough.
    const all = Math.random() < c.toBeach;
    this.leaveAt = all ? Infinity : random(c.rideMin, c.rideMax);
    this.fallAt = Math.random() < c.falls ? random(1, 12) : Infinity;
  }

  private swim(dt: number) {
    this.sit = lerp(this.sit, 0, damp(5, dt));
    this.lieDown(dt);
    this.duck(dt);
    const { x, z } = this.via ?? this.home;
    const far = this.swimTowards(x, z, dt, this.via ? tuning.crowd.crossSpeed : tuning.crowd.swimSpeed);
    if (this.via && far < 5) this.via = null;
    else if (far < 2.5) return this.go('sitting');
    if (depthAt(this.x) < tuning.walk.kneeDeep) this.go('walking');
  }

  /** Under the whitewater and up again, just like you. */
  private duck(dt: number) {
    const s = tuning.swim;
    this.downFor -= dt;
    const next = this.sea.incoming(this.u);
    if (this.downFor <= 0 && next) {
      const closing = tuning.wave.travelSpeed + Math.sin(this.heading) * this.speed;
      const seconds = (next.distance - next.wave.faceWidth * s.hitReach) / Math.max(2, closing);
      if (seconds > 0 && seconds < 0.6 && next.wave.willHit(this.z, seconds)) this.downFor = tuning.crowd.diveTime;
    }
    this.under = clamp(this.under + (this.downFor > 0 ? dt / s.diveDown : -dt / s.diveUp), 0, 1);
    const deep = Math.min(s.diveDepth, Math.max(0.2, depthAt(this.x) - s.offBottom));
    this.y = lerp(this.under > 0 ? this.sea.surface(this.u, this.z) : 0, -deep, smoothstep(0, 1, this.under));
  }

  /** Paddle towards a place. Returns how far it still is. */
  private swimTowards(x: number, z: number, dt: number, pace = tuning.crowd.swimSpeed) {
    const dx = x - this.x;
    const dz = z - this.z;
    const far = Math.hypot(dx, dz);
    const close = Math.min(1, far / 3); // slow down on arrival
    if (far > 1) this.turnTo(Math.atan2(-dx, dz), 1.8, dt);
    this.speed = lerp(this.speed, pace * close, damp(2.2, dt));
    this.effort = lerp(this.effort, close, damp(5, dt));
    this.advance(dt);
    return far;
  }

  private turnTo(heading: number, rate: number, dt: number) {
    const off = offTurn(heading - this.heading);
    this.heading += clamp(off * 3, -rate, rate) * dt;
  }

  private advance(dt: number) {
    this.x -= Math.sin(this.heading) * this.speed * dt;
    this.z += Math.cos(this.heading) * this.speed * dt;
  }

  /** Off your feet and onto the board. */
  private lieDown(dt: number) {
    this.stand = lerp(this.stand, 0, damp(4, dt));
    this.afoot = lerp(this.afoot, 0, damp(tuning.walk.pickUp, dt));
    this.steer = lerp(this.steer, 0, damp(5, dt));
    this.carve = 0;
  }

  // --------------------------------------------------------------- on the wave

  private ride(dt: number, yours: Wave | null) {
    const wave = this.wave!;
    const c = tuning.crowd;
    this.stand = lerp(this.stand, 1, damp(tuning.popup.standRate, dt));
    this.effort = lerp(this.effort, 0, damp(6, dt));
    this.sit = lerp(this.sit, 0, damp(6, dt));
    const shared = yours === wave;
    // On your wave they do not stay long, and never spoil a barrel.
    if (shared) this.leaveAt = Math.min(this.leaveAt, wave.barrelPhase !== 'none' ? this.time : this.time + c.shareMax);

    const { ahead } = this;
    const face = wave.faceWidth;
    if (this.airborne) this.fly(wave, dt);
    else {
      // Across the wave: swing between high and low. The way up is where they jump.
      this.swing += c.swingRate * dt;
      const high = 0.5 + 0.5 * Math.sin(this.swing);
      const ridingIn = wave.phase === 'dying' && wave.amount < tuning.waveLife.rideIn;
      if (!ridingIn && !shared && this.time > this.leaveAt) this.leaving = true;
      if (shared && this.time >= this.leaveAt) this.leaving = true;
      const aim = this.leaving ? -9 : ridingIn ? face : lerp(c.low, c.high, high) * face;
      this.acrossRate = lerp(this.acrossRate, clamp((aim - this.across) * 2.5, -8, 6), damp(6, dt));
      this.across += this.acrossRate * dt;
      if (high < 0.2) this.triedAir = false;
      if (high > 0.9 && !this.triedAir && wave.breaking >= 1 && !ridingIn && !this.leaving) {
        this.triedAir = true;
        if (Math.random() < c.airs) this.launch(wave);
      }
    }

    // Down the line: keep a little ahead of the breaking point, further when you are there too.
    const want = (shared ? c.aheadShared : c.ahead + this.lane) + tuning.barrel.pocketAhead * wave.tube + Math.sin(this.swing * 0.37 + this.home.z) * 2.5;
    const along = Math.max(2.5, wave.peelSpeed + clamp((want - ahead) * 0.9, -6, 6));
    const down = this.leaving ? Math.min(along, 4) : along;
    this.z += down * dt;
    this.x = wave.x + this.across;

    // The board points the way they are going, and leans into the change.
    const pointing = Math.atan2(-this.acrossRate, down);
    const before = this.heading;
    this.heading += offTurn(pointing - this.heading) * damp(7, dt);
    this.speed = Math.hypot(this.acrossRate, down);
    this.steer = lerp(this.steer, clamp((this.heading - before) / dt / 1.6, -1, 1), damp(7, dt));
    this.carve = Math.abs(this.steer) * 0.8;

    this.inFoam = ahead < -1 && wave.breaking > 0.5 && wave.phase !== 'dying' ? this.inFoam + dt : 0;
    if (this.inFoam > 0.7 || (this.time > this.fallAt && wave.phase !== 'dying')) return this.fall();
    if (this.across < -5) return this.headHome();
    if (depthAt(this.x) < tuning.walk.kneeDeep) this.stroll();
  }

  private launch(wave: Wave) {
    this.airborne = true;
    this.airTime = this.spin = 0;
    this.vy = random(4.5, 8.5);
    this.y = wave.height(this.across, this.z);
    this.airFor = (2 * this.vy) / tuning.air.gravity + 0.25; // they land lower than they left
    this.acrossRate = (wave.faceWidth * 0.4 - this.across) / this.airFor;
    this.twirl = this.vy > 6 ? TURN : 0;
  }

  private fly(wave: Wave, dt: number) {
    this.airTime += dt;
    this.vy -= tuning.air.gravity * dt;
    this.y += this.vy * dt;
    this.across += this.acrossRate * dt;
    this.spin = this.twirl * smoothstep(0.05, 0.9, this.airTime / this.airFor);
    if (this.vy > 0 || this.y > wave.height(this.across, this.z)) return;
    this.airborne = false;
    this.absorb = 1;
    this.swing = -Math.PI / 2; // come down low
    if (Math.random() < tuning.crowd.badLandings) this.fall();
  }

  private tumble(dt: number) {
    const wave = this.wave ?? this.sea.wave;
    drift(this.body, wave, dt);
    drift(this.board, wave, dt);
    this.x = wave.x + this.body.u;
    this.z = this.body.z;
    this.speed = 0;
    this.stand = 0;
    if (this.time > tuning.wipeout.duration) this.headHome();
  }

  /** Done with this wave: back to the nearest line-up. */
  private headHome() {
    this.chooseHome?.(this);
    this.go(depthAt(this.x) < tuning.walk.kneeDeep ? 'walking' : 'swimming');
    this.goal.x = this.home.x;
    this.goal.z = this.z;
    this.pause = 0;
  }
  /** Set by the crowd, who knows which places are taken. */
  chooseHome?: (who: Buddy) => void;

  // --------------------------------------------------------------- on the sand

  /** Up the beach for a bit. */
  private stroll() {
    this.chooseHome?.(this);
    this.go('walking');
    this.airborne = false;
    this.goal.x = tuning.coast.shore + random(5, 13);
    this.goal.z = this.z + random(4, 26) * (Math.random() < 0.5 ? -1 : 1);
    this.pause = random(1, 6);
  }

  private walk(dt: number) {
    const w = tuning.walk;
    const dx = this.goal.x - this.x;
    const dz = this.goal.z - this.z;
    const there = Math.hypot(dx, dz) < 1.5;
    if (there) {
      // Stand and watch the waves, then back to work.
      this.pause -= dt;
      if (this.pause <= 0) {
        this.goal.x = this.home.x;
        this.goal.z = this.z;
      }
    }
    this.turnTo(there ? OUT_TO_SEA : Math.atan2(-dx, dz), 2.4, dt);
    const legs = 1 - w.wadeSlow * smoothstep(0, w.swimDeep, depthAt(this.x));
    this.speed = lerp(this.speed, there ? 0 : tuning.crowd.walkSpeed * legs, damp(5, dt));
    this.advance(dt);
    bump(this, 0.5);
    this.y = groundAt(this.x, this.z);
    this.afoot = Math.min(1, this.afoot + w.pickUp * dt * 0.6);
    this.stand = lerp(this.stand, 1, damp(4, dt));
    this.sit = this.effort = this.carve = this.under = 0;
    this.steer = lerp(this.steer, 0, damp(5, dt));
    if (depthAt(this.x) > w.swimDeep) this.go('swimming');
  }

  // --------------------------------------------------------------- for the picture

  /** Once per frame: lie flat on whatever the water is doing. */
  settle() {
    const { sea, u, z, slope } = this;
    if (this.afoot > 0.5 || this.under > 0.5 || this.airborne) {
      slope.du = slope.dz = 0;
      return;
    }
    const e = 0.7;
    slope.du = (sea.surface(u + e, z) - sea.surface(u - e, z)) / (2 * e);
    slope.dz = (sea.surface(u, z + e) - sea.surface(u, z - e)) / (2 * e);
  }

  /** The surf spot they belong to right now. */
  get spot() {
    return spotNear(this.home.z);
  }
}
