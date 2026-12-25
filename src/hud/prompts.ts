import type { Game } from '../game/game';

/** What each control does at this very moment. The key hints and the touch buttons both read this. */
export interface Prompts {
  /** Space, or the big button. */
  action: string;
  /** False = it exists here, but would do nothing right now. */
  actionReady: boolean;
  /** S, or the left button. */
  down: string;
  /** W, or the big button in the air. */
  up: string;
  /** What steering left and right does. */
  left: string;
  right: string;
}

export function promptsFor(game: Game): Prompts {
  const { player, wave } = game;
  const p: Prompts = { action: '', actionReady: true, down: '', up: '', left: '', right: '' };
  switch (game.state) {
    case 'popup':
      p.action = 'pop up';
      break;
    case 'riding':
      p.action = 'jump';
      p.actionReady = player.canJump;
      p.down = player.canJump && player.steer > 0.3 ? 'kick out' : 'stall';
      [p.left, p.right] = wave.spec.dir === 1 ? ['drop', 'climb'] : ['climb', 'drop'];
      break;
    case 'airborne':
      p.up = 'front flip';
      p.down = 'back flip';
      p.left = p.right = 'spin';
      break;
    case 'wipeout':
    case 'rideEnd':
      if (game.canSkip) p.action = game.isLastWave ? 'finish' : 'next wave';
      break;
  }
  return p;
}
