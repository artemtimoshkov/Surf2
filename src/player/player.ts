import { tuning } from '../tuning';
import { clamp, damp, lerp, smoothstep } from '../utils/math';
import type { Wave } from '../wave/wave';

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
 * Milestone 1 has a single state, "riding". The full state machine (paddle,
 * pop-up, air, wipeout...) arrives in milestones 2 and 3; `ride` below will
 * become its Riding state.
 */
export class Player {
  // --- Where we are and where we are going
  u = 0; // distance in front of the crest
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

  constructor(private wave: Wave) {
    this.reset();
  }

  reset() {
    this.u = tuning.wave.faceWidth * tuning.speed.startHeight;
    this.z = this.wave.pocketZ + tuning.speed.startAhead;
    this.heading = 0;
    this.speed = tuning.speed.start;
    this.steer = 0;
  }

  /** `input` is -1 for A/left, +1 for D/right, 0 for neither. */
  ride(input: number, dt: number) {
    this.turn(input, dt);
    this.accelerate(dt);
    this.move(dt);
    this.keepOnWave(dt);
  }

  /** 1. Steering: rotate the heading. */
  private turn(input: number, dt: number) {
    const st = tuning.steering;

    // Keys are on/off. Easing them gives the board weight.
    this.steer = lerp(this.steer, input, damp(input !== 0 ? st.attack : st.release, dt));

    // Sluggish when crawling, sharp at cruising speed, a bit stiff flat out.
    const awake = lerp(st.slowTurnFactor, 1, smoothstep(0, st.fullTurnSpeed, this.speed));
    const stiff = 1 - st.fastStiffness * smoothstep(st.fullTurnSpeed, tuning.speed.max, this.speed);
    const turnRate = this.steer * st.turnRate * awake * stiff;
    this.heading += turnRate * dt;

    // Hands off: settle back to pointing down the line.
    if (input === 0) this.heading = lerp(this.heading, 0, damp(st.trimRate, dt));

    // Climbing too slowly: the nose falls away, so you can never get stuck up high.
    if (this.heading > 0) {
      const stalled = 1 - smoothstep(tuning.speed.min, st.noseDropSpeed, this.speed);
      this.heading -= stalled * st.noseDropRate * dt;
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
    const gravity = -sp.gravity * (climb / Math.sqrt(1 + climb * climb));

    // The wave's push: strongest high on the face, close to the pocket.
    const push = this.wave.power(this.u, this.z);

    // Drag grows with speed squared, so every spot has a natural top speed.
    const drag =
      sp.drag * this.speed * this.speed +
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
    const slip = sideways * tuning.steering.slip * dt;
    this.u += cos * slip;
    this.z += sin * slip;
  }

  /** 4. Soft walls. Milestone 2 turns two of these into real danger. */
  private keepOnWave(dt: number) {
    const b = tuning.bounds;

    // TOP: near the crest while climbing, get whipped back down: a free top turn.
    const nearLip = 1 - smoothstep(b.lipMin, b.lipZone, this.u);
    const rising = Math.max(0, Math.sin(this.heading));
    this.lipHit = nearLip * rising * clamp(this.speed / tuning.steering.fullTurnSpeed, 0, 1);
    this.heading -= nearLip * rising * b.lipTurnRate * dt;
    this.u = Math.max(this.u, b.lipMin);

    // BOTTOM: out on the flat the wave rolls in underneath and picks you up again.
    this.u -= this.onFlat() * b.flatReturn * dt;
    this.u = Math.min(this.u, tuning.wave.faceWidth + b.flatMax);

    // BEHIND: the whitewater shoves you back out in front.
    this.ahead = this.z - this.wave.pocketZ;
    this.foam = 1 - smoothstep(-b.foamMax, 0, this.ahead);
    this.z += this.foam * b.foamPush * dt;
    this.heading = lerp(this.heading, 0, damp(b.foamStraighten * this.foam, dt));
    if (this.speed < b.foamSpeed) {
      this.speed = lerp(this.speed, b.foamSpeed, damp(b.foamStraighten * this.foam, dt));
    }
    this.z = Math.max(this.z, this.wave.pocketZ - b.foamMax);

    // AHEAD needs no wall: the shoulder has so little push that you slow down
    // below the peel speed and the pocket catches you up by itself.

    this.ahead = this.z - this.wave.pocketZ;
    this.pocket = this.wave.pocketness(this.ahead);
  }

  /** Metres gained per horizontal metre along our heading. Positive = uphill. */
  private climb() {
    return this.slope.du * -Math.sin(this.heading) + this.slope.dz * Math.cos(this.heading);
  }

  /** 0 on the face, 1 once fully out on the flat water in front. */
  private onFlat() {
    const w = tuning.wave.faceWidth;
    return smoothstep(w * tuning.bounds.flatStart, w * tuning.bounds.flatFull, this.u);
  }
}
