import type { BallKey } from '../game/beachBall';
import type { Game } from '../game/game';
import type { ThrowGame } from '../game/throwing';
import { tuning } from '../tuning';

/** The four keys of the beach ball game, as letters and for thumbs. */
export const LETTERS: Record<BallKey, string> = { left: 'A', right: 'D', up: 'W', down: 'S' };
export const ARROWS: Record<BallKey, string> = { left: '←', right: '→', up: '↑', down: '↓' };

/** What each control does at this very moment. The key hints and the touch buttons both read this. */
export interface Prompts {
  /** Space, or the big button. */
  action: string;
  /** False = it exists here, but would do nothing right now. */
  actionReady: boolean;
  /** True = this is the moment. */
  now: boolean;
  /** S, or the left button. */
  down: string;
  /** R, or the left button when S has nothing to do. */
  back: string;
  /** W, or the big button in the air. */
  up: string;
  /** What steering left and right does. */
  left: string;
  right: string;
}

export function promptsFor(game: Game): Prompts {
  const { player, wave } = game;
  const p: Prompts = { action: '', actionReady: true, now: false, down: '', back: game.canGoBack ? 'back to the waves' : '', up: '', left: '', right: '' };
  switch (game.state) {
    case 'walking':
      if (game.atShack) p.action = 'buy a shake';
      else if (game.ballParty) p.action = 'play ball';
      else if (game.atYoga) p.action = 'do yoga';
      else if (game.atChess) p.action = 'play chess';
      else if (game.throwGame) p.action = nameOf(game, game.throwGame);
      break;
    case 'volley':
      p.back = 'stop playing';
      break;
    case 'throwing':
      p.back = 'stop playing';
      break;
    case 'chess':
      p.back = 'stand up';
      if (game.chess.yourTurn) p.action = game.chess.picked < 0 ? 'pick up' : 'put down';
      break;
    case 'yoga':
      p.back = 'stop';
      break;
    case 'swimming':
      p.action = player.diving ? 'come up' : 'dive';
      p.now = !player.isUnder && game.secondsToImpact < tuning.swim.diveNow;
      break;
    case 'popup':
      p.action = 'pop up';
      break;
    case 'riding':
      p.action = 'jump';
      p.actionReady = player.canJump;
      // S only gets a label when it does something worth knowing about.
      if (player.inBarrel) p.down = 'stay in';
      else if (player.canEnterBarrel || player.tubing) p.down = 'go inside';
      else if (player.canJump && player.steer > 0.3) p.down = 'kick out';
      [p.left, p.right] = wave.spec.dir === 1 ? ['drop', 'climb'] : ['climb', 'drop'];
      break;
    case 'airborne':
      p.up = 'front flip';
      p.down = 'back flip';
      p.left = p.right = 'spin';
      break;
  }
  return p;
}

export const nameOf = (game: Game, which: ThrowGame) => (which === game.petanque ? 'play pétanque' : 'play three in a row');
