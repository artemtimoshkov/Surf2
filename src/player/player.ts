import { tuning } from '../tuning';
import { clamp, damp, lerp, smoothstep } from '../utils/math';
import type { Sea } from '../wave/sea';
import { makeSlice } from '../wave/wave';
import { bump } from '../wave/beach';
import { depthAt, groundAt } from '../wave/ground';

const DEG = Math.PI / 180;

/**
 * THE RIDER
 * =========
 * Arcade physics: a point glued to the wave surface, with a heading and a speed.
 *
 *   heading   0  = down the line (+Z)
 *           +90  = straight up the face, towards the crest
 *           -90  = straight down, towards the beach
 *   Beyond +-90 you are heading back at the whitewater: a cutback.
 *
 * Swimming and walking use the same heading, but any direction is allowed.
 *
 * This class knows HOW to move in each situation: `walk`, `swim`, `paddle`, `popUp`,
 * `ride`, `fly` and `tumble`, exactly one of which runs per step. It does not decide
 * WHICH: that is the state machine's job, in game/game.ts.
 */

/** What `ride` reports back: something that ends or interrupts riding. */
export type RideEvent = 'launch' | 'kickout' | null;
export type Landing = 'clean' | 'sketchy' | 'crash';

const TURN = Math.PI * 2;
/** How far an angle is from the nearest full turn, signed. */
const offTurn = (angle: number) => angle - Math.round(angle / TURN) * TURN;

/** Something loose in the air or water during a wipeout. */
export interface Floater {
  u: number; y: number; z: number;
  vu: number; vy: number; vz: number;
  spin: number; // how far it has rotated
  spinRate: number;
}
const makeFloater = (): Floater => ({ u: 0, y: 0, z: 0, vu: 0, vy: 0, vz: 0, spin: 0, spinRate: 0 });

/** Where and how big a splash should be. Collected here, drawn by spray.ts. */
export interface Splash { u: number; z: number; size: number }

export class Player {
  // --- Where we are and where we are going
  u = 0; // distance in front of the crest of `sea.wave`
  z = 0; // distance down the line
  heading = 0;
  speed = 0;

  // --- Read by the camera, surfer and spray. Updated every step.
  /** Smoothed steering, -1 (A) to +1 (D). */
  steer = 0;
  /** How hard we are really carving, 0..1: turn sharpness times speed. */
  carve = 0;
  /** 0..1 closeness to the sweet spot. */
  pocket = 0;
  /** 0..1 how hard we are hitting the lip. */
  lipHit = 0;
  /** 0..1 how deep in the whitewater. */
  foam = 0;
  /** Metres ahead of the breaking point. */
  ahead = 0;
  /** Slope of the water under the board. */
  slope = { du: 0, dz: 0 };

  /** 0..1 paddling effort, for the arms. */
  effort = 0;
  /** 1 = sitting up, waiting for a wave. */
  sit = 0;
  /** 0 = lying on the board, 1 = standing. */
  stand = 0;
  /** 0..1 losing balance: arms windmill, steering goes vague. */
  wobble = 0;
  /** True from the moment you fall until you are back on the board. */
  tumbling = false;
  body = makeFloater();
  board = makeFloater();
  splashes: Splash[] = [];
  private slice = makeSlice(); // scratch

  // --- The two ways to lose. Each fills from 0 to 1, and at 1 the ride is over.
  /** Whitewater has got hold of you. */
  foamDanger = 0;
  /** You have outrun the power and the wave is slipping away. */
  loseDanger = 0;

  // --- Air. Rotations are totals since launch, so 2 PI = one full turn.
  airborne = false;
  y = 0; // height, only meaningful in the air
  airTime = 0;
  /** Highest point of this air above where it left the lip, m. */
  airHeight = 0;
  private launchY = 0;
  spin = 0; // + = same way as steering up the face
  flip = 0; // + = front flip
  private vy = 0;
  private vu = 0;
  private vz = 0;
  private spinRate = 0;
  private flipRate = 0;

  // --- Building speed
  /** 0..1 speed built up by swinging down and up the face. */
  drive = 0;
  private wentDown = false; // have we dropped since the last swing up?
  private sinceSwing = 0; // seconds since drive was last gained

  // --- Barrel and stalling
  inBarrel = false;
  /** 0 = at the mouth of the barrel, 1 = as deep as it goes. */
  barrelDepth = 0;
  /** Holding S for a barrel: sliding in, or staying in. */
  tubing = false;
  private tubeHold = 0; // seconds
  stalling = false;
  /** 0..1 knees bent from a landing or a driving turn. Looks only. */
  absorb = 0;
  private jumpWanted = 0; // seconds left of a remembered Space press
  private kickOut = 0; // seconds spent holding on at the lip

  /** Speed towards the beach gained from the wave picking us up while paddling. */
  private surge = 0;
  private hitWater = false;

  // --- Swimming
  /** 0 = on the surface, 1 = as deep as a dive goes. */
  under = 0;
  /** Heading down, or staying down. False = on the surface or coming up. */
  diving = false;
  private down = 0; // `under` before smoothing
  private breath = 0; // seconds spent under so far
  private sinceStroke = 0;
  private idle = 0; // seconds without touching the controls
  private immune = 0; // seconds in which whitewater cannot hit us

  // --- Walking
  /** 0 = on the board, 1 = on your feet with the board under your arm. */
  afoot = 0;
  private sinceStep = 0; // metres

  constructor(private sea: Sea) {}

  /** The wave we are on, or the nearest one. */
  private get wave() {
    return this.sea.wave;
  }
  /** Where we are in the world, from the open sea (negative) to the beach. */
  get x() {
    return this.u + this.sea.wave.x;
  }

  /** Put us somewhere in the world, lying on the board and with everything else reset. */
  place(x: number, z: number, heading: number) {
    this.u = x - this.wave.x;
    this.z = z;
    this.heading = heading;
    this.speed = this.surge = this.drive = 0;
    this.steer = this.carve = this.lipHit = this.foam = 0;
    this.sit = this.effort = this.stand = this.wobble = 0;
    this.airborne = this.tumbling = false;
    this.afoot = 0;
    this.startSwimming();
  }

  /** Back in the water, after a ride or a fall. Keeps speed and direction. */
  startSwimming() {
    this.heading = offTurn(this.heading);
    this.immune = tuning.swim.immune;
    this.idle = 0;
    this.surface();
    this.drive = this.surge = this.foamDanger = this.loseDanger = 0;
    this.carve = this.lipHit = this.absorb = this.jumpWanted = this.kickOut = 0;
    this.wentDown = this.inBarrel = this.tubing = this.stalling = this.tumbling = false;
    this.updatePlace();
  }

  /** Out of the water at once, whatever the dive was doing. */
  private surface() {
    this.diving = false;
    this.under = this.down = this.breath = 0;
  }

  /**
   * SWIMMING. Free to go anywhere: `turn` is -1..1, `go` is 1 forwards, -1 back.
   * Leave the controls alone and you sit up. Space dives, which is how you get
   * under a wall of whitewater, and Space again brings you back up. Returns true
   * if a wall hits you.
   *
   * We work in the wave's frame, so just floating there means drifting backwards
   * at `travelSpeed`: it is really the wave that moves.
   */
  swim(turn: number, go: number, dive: boolean, dt: number): boolean {
    const s = tuning.swim;
    this.immune -= dt;
    if (dive) {
      this.diving = !this.diving;
      if (this.diving) this.splashes.push({ u: this.u, z: this.z, size: 0.35 });
    }
    const wasUnder = this.down > 0;
    this.breath = wasUnder ? this.breath + dt : 0;
    if (this.breath > s.breath) this.diving = false;
    this.down = clamp(this.down + (this.diving ? dt / s.diveDown : -dt / s.diveUp), 0, 1);
    this.under = smoothstep(0, 1, this.down);
    if (wasUnder && this.down === 0) this.splashes.push({ u: this.u, z: this.z, size: 0.4 });
    this.idle = turn || go || this.isUnder ? 0 : this.idle + dt;

    const want = go > 0 ? s.speed : go < 0 ? -s.backSpeed : 0;
    this.speed = lerp(this.speed, want, damp(s.startStop, dt));
    this.steer = lerp(this.steer, turn, damp(tuning.steering.attack, dt));
    this.heading += this.steer * s.turnRate * dt;
    this.sit = lerp(this.sit, this.idle > s.sitAfter ? 1 : 0, damp(4, dt));
    this.stand = lerp(this.stand, 0, damp(4, dt));
    this.wobble *= 1 - damp(3, dt);
    this.effort = lerp(this.effort, Math.min(1, Math.abs(want) / s.speed + Math.abs(turn) * 0.4), damp(5, dt));

    const step = (this.speed + this.under * s.diveSpeed) * dt;
    this.u += -Math.sin(this.heading) * step - tuning.wave.travelSpeed * dt;
    this.z += Math.cos(this.heading) * step;
    this.afoot = lerp(this.afoot, 0, damp(tuning.walk.pickUp, dt));

    const { sea, u, z } = this;
    const e = 0.7;
    this.slope.du = (sea.surface(u + e, z) - sea.surface(u - e, z)) / (2 * e);
    this.slope.dz = (sea.surface(u, z + e) - sea.surface(u, z - e)) / (2 * e);
    const water = sea.surface(u, z);
    this.y = lerp(water, -Math.min(s.diveDepth, Math.max(0.2, depthAt(this.x) - s.offBottom)), this.under);
    this.updatePlace();

    if (this.immune > 0 || water - this.y > s.safeDepth) return false;
    return u > 0 && u < this.wave.faceWidth * s.hitReach && this.wave.hits(this.ahead);
  }

  /** How deep the still water is where we are. Negative on the sand. */
  get depth() {
    return depthAt(this.x);
  }

  /** Off the board. Keeps speed and direction, so you run out of a ride. */
  startWalking() {
    this.startSwimming(); // forgets everything about the wave
    this.sit = this.effort = this.wobble = 0;
    this.sinceStep = 0;
  }

  /**
   * WALKING on the ground, dry or under a little water. Steers like swimming. The
   * ground decides our height, and whitewater round our legs shoves us up the beach.
   */
  walk(turn: number, go: number, dt: number) {
    const w = tuning.walk;
    const legs = 1 - w.wadeSlow * smoothstep(0, w.swimDeep, this.depth); // water is hard to run in
    const want = (go > 0 ? w.speed : go < 0 ? -w.backSpeed : 0) * legs;
    this.speed = lerp(this.speed, want, damp(w.startStop, dt));
    this.steer = lerp(this.steer, turn, damp(tuning.steering.attack, dt));
    this.heading += this.steer * w.turnRate * dt;

    const wave = this.wave.slice(this.ahead, this.slice);
    const washed = this.u < wave.width && this.u > -4 && this.sea.surface(this.u, this.z) > groundAt(this.x, this.z) + 0.2;
    const place = {
      x: this.x + (-Math.sin(this.heading) * this.speed + (washed ? w.shove * wave.foam : 0)) * dt,
      z: this.z + Math.cos(this.heading) * this.speed * dt,
    };
    bump(place, 0.5);
    // Our frame moves with the wave, see `swim`.
    this.u = place.x - this.wave.x - tuning.wave.travelSpeed * dt;
    this.z = place.z;
    this.y = groundAt(place.x, place.z);

    this.afoot = Math.min(1, this.afoot + w.pickUp * dt * 0.6);
    this.stand = lerp(this.stand, 1, damp(4, dt));
    this.carve = 0;
    this.slope.du = this.slope.dz = 0; // stand up straight
    this.updatePlace();
  }

  /** True once for every step, for a sound. In the water each one splashes. */
  steps(dt: number): boolean {
    this.sinceStep += Math.abs(this.speed) * dt;
    if (this.sinceStep < tuning.walk.step) return false;
    this.sinceStep = 0;
    if (this.isWet) this.splashes.push({ u: this.u, z: this.z, size: 0.14 });
    return true;
  }

  /** Is there water round our feet? */
  get isWet() {
    return this.sea.surface(this.u, this.z) > groundAt(this.x, this.z) + 0.05;
  }

  /** Anywhere below the surface, on the way down or up included. */
  get isUnder() {
    return this.diving || this.down > 0;
  }

  /** Just back from a ride or a fall, nothing can hit us for a moment. */
  isSafe(seconds: number) {
    return seconds < this.immune;
  }

  /** Turn to lie ready for a wave coming from behind. */
  lineUp(dt: number) {
    this.heading += offTurn(tuning.paddle.startHeadingDeg * DEG - this.heading) * damp(2.5, dt);
  }

  /** True once for every stroke of the arms, for a splash and a sound. */
  strokes(go: boolean, dt: number): boolean {
    this.sinceStroke = go ? this.sinceStroke + dt : 0;
    if (this.sinceStroke < tuning.paddle.strokeEvery) return false;
    this.sinceStroke = 0;
    this.splashes.push({ u: this.u, z: this.z, size: 0.12 });
    return true;
  }

  /** Lie down, facing the right way, for a wave that is nearly here. */
  startPaddling() {
    const pd = tuning.paddle;
    this.heading = clamp(offTurn(this.heading), pd.minHeadingDeg * DEG, pd.maxHeadingDeg * DEG);
    this.speed = clamp(this.speed, 0, pd.maxSpeed);
    this.surge = 0;
    this.surface();
  }

  /**
   * PADDLING. The wave comes from behind, faster than anyone can paddle. As it
   * lifts you, its slope pulls you along: that is `surge`. Paddling plus surge
   * has to match the wave's own speed before the crest slips underneath.
   *
   * Hold W to paddle. It takes a moment to get up to speed, so start early.
   *
   * Returns 'caught', 'missed', or null while still trying.
   */
  paddle(input: number, go: boolean, dt: number): 'caught' | 'missed' | null {
    const pd = tuning.paddle;
    const waveSpeed = tuning.wave.travelSpeed;

    this.sit = lerp(this.sit, 0, damp(5, dt));
    this.steer = lerp(this.steer, input, damp(tuning.steering.attack, dt));
    // Not aiming? Then the board swings to the best angle by itself, so a wave that comes before you have turned round is still yours.
    if (!input) this.heading = lerp(this.heading, pd.startHeadingDeg * DEG, damp(pd.selfTurn, dt));
    this.heading = clamp(this.heading + this.steer * pd.turnRate * dt, pd.minHeadingDeg * DEG, pd.maxHeadingDeg * DEG);

    this.speed = lerp(this.speed, go ? pd.maxSpeed : 0, damp(pd.getGoing, dt));
    this.effort = lerp(this.effort, this.speed / pd.maxSpeed, damp(6, dt));

    this.wave.gradient(this.u, this.z, this.slope);
    const downhill = Math.max(0, -this.slope.du); // > 0 on the front of the wave
    this.surge += downhill * pd.catchPull * dt;

    // In the wave's frame, standing still means being swept back at waveSpeed.
    const towardsBeach = -Math.sin(this.heading) * this.speed + this.surge;
    this.u += (towardsBeach - waveSpeed) * dt;
    this.z += Math.cos(this.heading) * this.speed * dt;
    this.updatePlace();

    if (towardsBeach >= waveSpeed) return 'caught';
    if (this.u < tuning.bounds.lipMin) return 'missed';
    return null;
  }

  /** POP-UP. Caught it, still lying down: slide into the face while the timing bar runs. */
  popUp(dt: number) {
    const pu = tuning.popup;
    this.effort = lerp(this.effort, 0, damp(6, dt));
    this.steer = lerp(this.steer, 0, damp(tuning.steering.release, dt));
    this.u = lerp(this.u, this.wave.faceWidth * pu.dropTo, damp(pu.dropRate, dt));
    this.heading = lerp(this.heading, pu.headingDeg * DEG, damp(pu.dropRate, dt));
    this.z += this.wave.peelSpeed * dt; // keep pace with the pocket
    this.wave.gradient(this.u, this.z, this.slope);
    this.updatePlace();
  }

  /** On your feet. */
  startRiding() {
    this.speed = tuning.popup.speed;
    this.absorb = 1; // spring up out of a crouch
    this.sinceSwing = 0;
  }

  /**
   * RIDING. `input` is -1 to drop down the face, +1 to climb it, 0 for neither.
   * `down` stalls, `jump` is Space.
   */
  ride(input: number, down: boolean, jump: boolean, dt: number): RideEvent {
    this.turn(input, dt);
    this.accelerate(dt);
    this.buildDrive(dt);
    this.stall(down, dt);
    this.move(dt);
    this.rideBarrel(down, dt);
    this.keepOnWave(input, dt);
    this.updateDanger(dt);
    this.stand = lerp(this.stand, 1, damp(tuning.popup.standRate, dt));
    this.absorb = Math.max(0, this.absorb - tuning.pose.absorbRate * dt);
    return this.checkLip(input, jump, dt);
  }

  /**
   * PUMPING, as surfers call it: drop down the face, swing back up, repeat. Each
   * full swing adds drive. Break the rhythm and it leaks away.
   */
  private buildDrive(dt: number) {
    const d = tuning.drive;
    this.sinceSwing += dt;
    if (this.heading < -d.downDeg * DEG) this.wentDown = true;
    if (this.wentDown && this.heading > d.upDeg * DEG && this.u > this.wave.faceWidth * d.minDepth) {
      this.wentDown = false;
      this.sinceSwing = 0;
      this.drive = Math.min(1, this.drive + d.perTurn);
      this.absorb = Math.max(this.absorb, 0.7);
    }
    if (this.sinceSwing > d.rhythm) this.drive = Math.max(0, this.drive - d.fade * dt);
  }

  /** S digs the tail in to slow down. */
  private stall(down: boolean, dt: number) {
    const { stall } = tuning;
    this.stalling = down;
    if (down && this.speed > stall.speed) this.speed = lerp(this.speed, stall.speed, damp(stall.drag, dt));
  }

  /** At the crest there are three ways to go: launch (hold climb), ease over the back (climb + S), or turn back down. */
  private checkLip(input: number, jump: boolean, dt: number): RideEvent {
    const a = tuning.air;
    this.jumpWanted = jump ? a.jumpBuffer : Math.max(0, this.jumpWanted - dt);
    if (this.jumpWanted > 0 && this.canJump) {
      this.launch(true);
      return 'launch';
    }
    const atLip = this.u <= tuning.bounds.lipMin + 0.05;
    if (!atLip || input <= 0 || this.inBarrel || this.tooSmall) {
      this.kickOut = 0;
      return null;
    }
    if (this.stalling) {
      this.kickOut += dt;
      return this.kickOut >= a.kickOutTime ? 'kickout' : null;
    }
    this.kickOut = 0;
    if (this.speed * Math.sin(this.heading) < a.minUpSpeed) return null;
    this.launch(false);
    return 'launch';
  }

  /** Hardly a wave any more, and the sand is coming up: no more jumps. */
  private get tooSmall() {
    return this.wave.phase === 'dying' && this.wave.amount < tuning.waveLife.noJumps;
  }

  /** About to slide in: the camera uses this to get in first. */
  get enteringBarrel() {
    return this.tubing && this.ahead < this.wave.lipStart + 3;
  }

  /** There is a barrel right behind us and we are not in it. */
  get canEnterBarrel() {
    const { barrelPhase } = this.wave;
    return (barrelPhase === 'forming' || barrelPhase === 'open') && !this.inBarrel && !this.tubing;
  }

  /** Stalling digs the tail in, which holds you up on the face. */
  private get grip() {
    return this.stalling ? tuning.stall.grip : 0;
  }

  /** Easing up to the crest with the brakes on: about to leave over the back. */
  get kickingOut() {
    return this.stalling && this.steer > 0.3 && this.u <= tuning.air.jumpZone && !this.inBarrel;
  }

  /** The last stretch: the wave has turned to foam and is carrying us to the beach. */
  get ridingIn() {
    return this.wave.phase === 'dying' && this.wave.amount < tuning.waveLife.rideIn;
  }

  /** Close enough to the lip for Space to work? */
  get canJump() {
    return !this.tooSmall && this.u <= tuning.air.jumpZone && !this.inBarrel && this.foam < tuning.air.foamCrash;
  }

  /**
   * AIR begins. We work out how long the flight will last, then pick the
   * sideways speed that brings us back to a nice spot on the face in exactly
   * that time. So you never have to aim: the skill is all in the rotation.
   */
  private launch(jumped: boolean) {
    const a = tuning.air;
    const climbing = Math.max(0, this.speed * Math.sin(this.heading));
    this.vy = Math.min(a.maxLift, a.baseLift + climbing * (a.speedLift + a.driveLift * this.drive) + (jumped ? a.jumpLift : 0));
    this.y = this.wave.height(this.u, this.z);

    const big = clamp((this.vy - a.baseLift) / (a.maxLift - a.baseLift), 0, 1);
    const target = Math.max(this.u, this.wave.faceWidth * lerp(a.landSmall, a.landBig, big));
    const drop = Math.max(0, this.y - this.wave.height(target, this.z));
    // Solve  y + vy*t - g*t*t/2 = landing height  for t.
    const flight = (this.vy + Math.sqrt(this.vy * this.vy + 2 * a.gravity * drop)) / a.gravity;
    this.vu = (target - this.u) / flight;
    this.vz = Math.max(Math.cos(this.heading) * this.speed, tuning.wave.peelSpeed * this.wave.spec.pace * a.keepUp);

    this.airborne = true;
    this.launchY = this.y;
    this.airHeight = 0;
    this.airTime = this.spin = this.flip = this.spinRate = this.flipRate = 0;
    this.carve = this.lipHit = this.jumpWanted = this.kickOut = 0;
    this.splashes.push({ u: this.u, z: this.z, size: 0.45 });
  }

  /** AIR. Returns how the landing went on the step we touch down, else null. */
  fly(spinInput: number, flipInput: number, dt: number): Landing | null {
    const a = tuning.air;
    this.airTime += dt;
    this.vy -= a.gravity * dt;
    this.y += this.vy * dt;
    this.airHeight = Math.max(this.airHeight, this.y - this.launchY);
    this.u += this.vu * dt;
    this.z += this.vz * dt;

    this.spinRate = lerp(this.spinRate, spinInput * a.spinRate, damp(a.rotateResponse, dt));
    this.flipRate = lerp(this.flipRate, flipInput * a.flipRate, damp(a.rotateResponse, dt));
    this.spin += this.spinRate * dt;
    this.flip += this.flipRate * dt;
    // Hands off an axis: drift towards the nearest straight landing.
    if (spinInput === 0) this.spin -= clamp(offTurn(this.spin), -a.alignAssist * dt, a.alignAssist * dt);
    if (flipInput === 0) this.flip -= clamp(offTurn(this.flip), -a.alignAssist * dt, a.alignAssist * dt);

    this.steer = lerp(this.steer, 0, damp(tuning.steering.release, dt));
    this.heading = lerp(this.heading, a.landHeadingDeg * DEG, damp(2, dt));
    this.wave.gradient(this.u, this.z, this.slope);
    this.updatePlace();
    this.foam = this.foamAt(this.ahead);

    if (this.vy > 0 || this.y > this.wave.height(this.u, this.z)) return null;
    return this.touchDown();
  }

  /** How would it go if we landed right now? Also drives the HUD hint. */
  judge(): Landing {
    const a = tuning.air;
    const off = Math.max(Math.abs(offTurn(this.spin)), Math.abs(offTurn(this.flip))) / DEG;
    if (off > a.sketchyDeg || this.foam > a.foamCrash) return 'crash';
    return off > a.cleanDeg ? 'sketchy' : 'clean';
  }

  private touchDown(): Landing {
    const a = tuning.air;
    const result = this.judge();
    this.airborne = false;
    this.absorb = 1;
    this.wentDown = false;
    this.sinceSwing = 0; // time in the air does not count against you
    this.drive *= tuning.drive.keptAfterAir;
    this.splashes.push({ u: this.u, z: this.z, size: result === 'clean' ? 0.6 : 0.8 });
    this.heading = a.landHeadingDeg * DEG;
    if (result === 'clean') this.speed = Math.max(this.speed, a.cleanSpeed);
    if (result === 'sketchy') {
      this.speed = a.sketchySpeed;
      this.wobble = a.sketchyWobble;
    }
    return result;
  }

  /**
   * BARRELS have one rule. Hold S and you slide back into the tunnel, deeper the
   * longer you hold. Let go and the wave shoots you out of the front again.
   * A and D still move you up and down a little in there.
   */
  private rideBarrel(down: boolean, dt: number) {
    const { wave } = this;
    const b = tuning.barrel;
    this.tubing = down && wave.tube > b.enterAt && this.ahead < wave.lipStart + b.enterFrom;
    if (this.tubing) {
      this.tubeHold += dt;
      const line = wave.curtainU * b.line - this.steer * b.wander;
      this.u = lerp(this.u, line, damp(b.slideRate, dt));
      this.heading = lerp(this.heading, 0, damp(b.slideRate, dt));
      this.speed = lerp(this.speed, wave.peelSpeed, damp(b.slideRate, dt));
      // Get in front of the mouth first, then drop back into it: never through the wall.
      const linedUp = Math.abs(this.u - line) < 1.5 || this.inBarrel;
      const spot = wave.pocketZ + (linedUp ? lerp(b.shallow, b.deep, clamp(this.tubeHold / b.deepTime, 0, 1)) : wave.lipStart + 1);
      this.z += clamp((spot - this.z) * 2.5, -b.slideSpeed, b.slideSpeed) * dt;
    } else {
      this.tubeHold = 0;
      const mouth = wave.lipStart + b.clear;
      if (wave.tube > 0 && this.ahead < mouth) {
        this.z += b.push * smoothstep(0, 4, mouth - this.ahead) * dt;
        if (this.inBarrel) this.speed = Math.max(this.speed, b.exitSpeed);
      }
    }
    this.ahead = this.z - wave.pocketZ;
    this.inBarrel = wave.covered(this.ahead) && this.u < wave.curtainU;
    this.barrelDepth = this.inBarrel ? clamp(1 - this.ahead / b.fullReach, 0, 1) : 0;
  }

  /** Skip straight to surfing. Used behind the menus. */
  startMidRide(ahead: number) {
    this.place(this.wave.x + this.wave.faceWidth * tuning.popup.dropTo, this.wave.pocketZ + ahead, 0);
    this.stand = 1;
    this.startRiding();
    this.updatePlace();
  }

  /** WIPEOUT begins: body and board fly off separately. */
  startTumble() {
    const w = tuning.wipeout;
    const y = Math.max(this.airborne ? this.y : 0, this.wave.height(this.u, this.z));
    const alongZ = Math.cos(this.heading) * this.speed * w.keepSpeed;
    Object.assign(this.body, {
      u: this.u, y: y + 0.6, z: this.z,
      vu: w.launchOut, vy: w.launchUp, vz: alongZ,
      spin: 0, spinRate: w.spin,
    });
    Object.assign(this.board, {
      u: this.u, y: y + 0.2, z: this.z,
      vu: w.launchOut + w.boardSide, vy: w.boardUp, vz: alongZ + w.boardSide,
      spin: 0, spinRate: -w.spin * 1.6,
    });
    this.tumbling = true;
    this.airborne = this.inBarrel = this.tubing = this.stalling = false;
    this.hitWater = false;
    this.steer = this.carve = this.lipHit = this.sit = 0;
    this.surface();
    this.splashes.push({ u: this.u, z: this.z, size: 0.7 });
  }

  /** WIPEOUT. Two objects on simple arcs that bounce once and then float. */
  tumble(dt: number) {
    const before = this.body.vy;
    this.drift(this.body, dt);
    this.drift(this.board, dt);
    if (!this.hitWater && before < 0 && this.body.vy >= 0) {
      this.hitWater = true;
      this.splashes.push({ u: this.body.u, z: this.body.z, size: 1 });
    }
    this.u = this.body.u; // the camera follows the body
    this.z = this.body.z;
    this.speed *= 1 - damp(tuning.wipeout.waterDrag, dt);
    this.updatePlace();
  }

  private drift(f: Floater, dt: number) {
    const w = tuning.wipeout;
    f.vy -= w.gravity * dt;
    f.u += f.vu * dt;
    f.y += f.vy * dt;
    f.z += f.vz * dt;
    f.spin += f.spinRate * dt;
    const water = this.wave.height(f.u, f.z);
    const ground = groundAt(f.u + this.wave.x, f.z);
    if (f.y > Math.max(water, ground)) return;
    f.y = Math.max(water, ground);
    f.vy = Math.abs(f.vy) * w.bounce;
    // Contact with water kills the slide and the spin a little each step.
    const slow = 1 - damp(w.waterDrag * 4, dt);
    // In water it is carried along with the wave. In the shallows it runs aground and stays there.
    const aground = ground > water - 0.5 ? -tuning.wave.travelSpeed : 0;
    f.vu = lerp(aground, f.vu, slow);
    f.vz *= slow;
    f.spinRate *= slow;
  }

  /** 1. Steering: rotate the heading. */
  private turn(input: number, dt: number) {
    const st = tuning.steering;

    // Keys are on/off. Easing them gives the board weight.
    this.steer = lerp(this.steer, input, damp(input !== 0 ? st.attack : st.release, dt));

    // Sluggish when crawling, sharp at cruising speed, a bit stiff flat out.
    const awake = lerp(st.slowTurnFactor, 1, smoothstep(0, st.fullTurnSpeed, this.speed));
    const stiff = 1 - st.fastStiffness * smoothstep(st.fullTurnSpeed, tuning.speed.max, this.speed);
    const steady = 1 - tuning.danger.wobbleSteer * this.wobble;
    const turnRate = this.steer * st.turnRate * awake * stiff * steady;
    this.heading += turnRate * dt;

    // Hands off: settle back to pointing down the line, or at the beach once the wave is running out.
    const straight = this.ridingIn ? tuning.waveLife.rideInDeg * DEG : 0;
    if (input === 0) this.heading = lerp(this.heading, straight, damp(st.trimRate, dt));

    // Climbing too slowly: the nose falls away, so you can never get stuck up high.
    if (this.heading > 0) {
      const stalled = 1 - smoothstep(tuning.speed.min, st.noseDropSpeed, this.speed);
      this.heading -= stalled * st.noseDropRate * (1 - this.grip) * dt;
    }

    const limit = st.maxHeadingDeg * DEG;
    this.heading = clamp(this.heading, -limit, limit);

    this.carve = Math.min(1, (Math.abs(turnRate) / st.turnRate) * (this.speed / st.fullCarveSpeed));
  }

  /** 2. Speed: gravity, plus the push of the wave, minus drag. */
  private accelerate(dt: number) {
    const sp = tuning.speed;
    this.wave.gradient(this.u, this.z, this.slope);

    // Gravity along our path. Uphill (climb > 0) costs speed, downhill gives it back.
    const climb = this.climb();
    const help = climb > 0 ? 1 - tuning.drive.climbHelp * this.drive : 1;
    const gravity = -sp.gravity * help * (climb / Math.sqrt(1 + climb * climb));

    // The wave's push: strongest high on the face, close to the pocket.
    // Stalling spills most of it, which is what lets a barrel catch you up.
    const push = this.wave.power(this.u, this.z) * (this.stalling ? 1 - tuning.stall.spill : 1);

    // Drag grows with speed squared, so every spot has a natural top speed.
    const drag =
      sp.drag * (1 - tuning.drive.dragCut * this.drive * this.pocket) * this.speed * this.speed +
      sp.carveDrag * this.carve * this.speed +
      sp.flatDrag * this.onFlat() * this.speed;

    this.speed = clamp(this.speed + (gravity + push - drag) * dt, sp.min, sp.max);
  }

  /** 3. Slide along the surface. */
  private move(dt: number) {
    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);

    // `speed` is measured along the slope. Dividing by the slope length turns it
    // into horizontal movement, so steep parts are not crossed unnaturally fast.
    const climb = this.climb();
    const step = (this.speed / Math.sqrt(1 + climb * climb)) * dt;
    this.u -= sin * step;
    this.z += cos * step;

    // Side-slip: the rail never holds perfectly, so gravity drags us sideways
    // down the face. This is why you must keep working to stay up high.
    const { du, dz } = this.slope;
    const sideways = -(du * cos + dz * sin) / Math.sqrt(1 + du * du + dz * dz);
    const slip = sideways * tuning.steering.slip * (1 - this.grip) * dt;
    this.u += cos * slip;
    this.z += sin * slip;
  }

  /** 4. Soft walls. The real danger is counted in `updateDanger` below. */
  private keepOnWave(input: number, dt: number) {
    const b = tuning.bounds;

    // TOP: near the crest while climbing, get whipped back down: a free top turn.
    // Holding climb means you want to go over it, so then we let you.
    const nearLip = 1 - smoothstep(b.lipMin, b.lipZone, this.u);
    const rising = Math.max(0, Math.sin(this.heading));
    this.lipHit = nearLip * rising * clamp(this.speed / tuning.steering.fullTurnSpeed, 0, 1);
    if (input <= 0) this.heading -= nearLip * rising * b.lipTurnRate * dt;
    this.u = Math.max(this.u, b.lipMin);

    // BOTTOM: out on the flat the wave rolls in underneath and picks you up again.
    this.u -= this.onFlat() * b.flatReturn * dt;
    this.u = Math.min(this.u, this.wave.faceWidth + b.flatMax);

    // BEHIND: the whitewater shoves you forwards. A light brush can be escaped.
    this.ahead = this.z - this.wave.pocketZ;
    this.foam = this.foamAt(this.ahead);
    this.z += this.foam * b.foamPush * dt;
    if (!this.ridingIn) this.heading = lerp(this.heading, 0, damp(b.foamStraighten * this.foam, dt));
    if (this.speed < b.foamSpeed) {
      this.speed = lerp(this.speed, b.foamSpeed, damp(b.foamStraighten * this.foam, dt));
    }
    this.z = Math.max(this.z, this.wave.pocketZ - b.foamMax);

    // AHEAD has no wall: the shoulder has so little push that you slow down by
    // yourself, and if you stay out there you lose the wave.
    this.updatePlace();
  }

  /** 5. Fill or drain the two danger meters. */
  private updateDanger(dt: number) {
    const d = tuning.danger;

    // Deeper foam fills the meter faster. Any clean water drains it. Near the beach it is all foam, and all harmless.
    const rate = this.wave.phase === 'dying' ? 0 : this.foam / d.foamTime;
    this.foamDanger += (rate > 0 ? rate : -1 / d.foamRecover) * dt;
    this.foamDanger = clamp(this.foamDanger, 0, 1);

    const { barrelPhase, barrelClock } = this.wave;
    const pushedOut = barrelPhase !== 'none' || barrelClock < tuning.barrel.grace;
    const tooFar = pushedOut ? 0 : Math.max(smoothstep(d.loseStart, d.loseFull, this.ahead), this.onFlat() * d.flatWeight);
    this.loseDanger += tooFar > 0.02 ? (tooFar / d.loseTime) * dt : -dt / d.loseRecover;
    this.loseDanger = clamp(this.loseDanger, 0, 1);

    // Being in trouble makes you wobble, and a wobble fades by itself.
    this.wobble = Math.max(this.wobble - dt / d.wobbleTime, this.foamDanger);
  }

  /** 0..1 depth of whitewater at this distance from the breaking point. */
  private foamAt(s: number) {
    return (1 - smoothstep(-tuning.bounds.foamMax, 0, s)) * this.wave.breaking * this.wave.amount;
  }

  /** Recalculate where we are relative to the pocket. */
  private updatePlace() {
    this.ahead = this.z - this.wave.pocketZ;
    this.pocket = this.wave.pocketness(this.ahead) * this.wave.breaking;
  }

  /** Metres gained per horizontal metre along our heading. Positive = uphill. */
  private climb() {
    return this.slope.du * -Math.sin(this.heading) + this.slope.dz * Math.cos(this.heading);
  }

  /** 0 on the face, 1 once fully out on the flat water in front. */
  private onFlat() {
    const w = this.wave.faceWidth;
    return smoothstep(w * tuning.bounds.flatStart, w * tuning.bounds.flatFull, this.u);
  }
}
