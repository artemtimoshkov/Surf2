import type { Controls, Game } from './game';

/** Surfs by itself behind the title screen. Good, but not greedy. */
export class Autopilot {
  private climbing = false;
  private swings = 0;

  steer(game: Game): Controls {
    const { player, wave } = game;
    const c: Controls = { steer: 0, up: false, down: false, stroke: false, action: false };
    if (game.state === 'airborne') {
      this.swings = 0;
      if (player.airTime > 0.15 && player.spin < 5.4 && player.drive > 0.2) c.steer = 1; // one lazy 360
      return c;
    }
    if (game.state !== 'riding') return c;
    // Swing between a high line and a low one. Every few swings, keep going and fly.
    const where = player.u / wave.faceWidth; // 0 crest, 1 trough
    const top = this.swings >= 3 && player.ahead > 6 ? -1 : 0.24;
    if (this.climbing && where < top) this.climbing = false;
    else if (!this.climbing && where > 0.62) {
      this.climbing = true;
      this.swings++;
    }
    c.down = player.ahead > 16 && wave.tube === 0; // too far in front: wait for the wave
    const off = (this.climbing ? 1 : -0.75) - player.heading;
    c.steer = Math.abs(off) < 0.12 ? 0 : Math.sign(off);
    return c;
  }
}
