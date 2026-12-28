import type { Game } from '../game/game';

/**
 * Chess with a mouse or a finger: tap a piece and then a square, or drag it there. Both end up in the same two calls,
 * `press` and `release`, see game/chess.ts. Which square lies under a place on the screen is for the camera to know: `find`.
 */
export class Pointing {
  constructor(private game: Game, private find: (x: number, y: number) => number, private playing: () => boolean) {
    const on = (event: 'pointerdown' | 'pointermove' | 'pointerup', run: (square: number, e: PointerEvent) => void) =>
      window.addEventListener(event, (e) => {
        if (!this.active || (e.target instanceof HTMLButtonElement && event !== 'pointerup')) return;
        run(this.find(e.clientX, e.clientY), e);
      });
    const { chess } = game;
    on('pointerdown', (square) => chess.press(square));
    on('pointermove', (square) => { if (square >= 0) chess.cursor = square; });
    on('pointerup', (square) => chess.release(square));
  }

  get active() {
    return this.game.state === 'chess' && this.playing();
  }
}
