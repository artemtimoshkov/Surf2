import type { Game, StateName } from '../game/game';
import type { Popup } from '../game/score';
import { tuning } from '../tuning';
import { mirrored } from '../game/beachBall';
import { ARROWS, LETTERS, nameOf, promptsFor } from './prompts';
import './hud.css';

const LEARNING = 9; // seconds each state shows all its keys. After that only the ones that matter

type Part = 'timing' | 'sweet' | 'marker' | 'note' | 'offer' | 'ball' | 'balance' | 'keys' | 'fade' | 'score' | 'popups' | 'vignette';
export const number = (n: number) => Math.round(n).toLocaleString('en-GB');

/**
 * As little as possible on top of the sea: your score in a corner, what the keys do
 * right now at the bottom, and a word when you have earned something. The rest you
 * can see for yourself.
 */
export class Hud {
  private root = document.createElement('div');
  private parts = {} as Record<Part, HTMLElement>;
  private last = new Map<HTMLElement, string>();
  private practice = new Map<StateName, number>(); // seconds spent in each state so far
  private seen = 0;

  constructor(
    private game: Game,
    private isTouch: () => boolean,
  ) {
    this.root.id = 'hud';
    this.root.innerHTML = `
      <div data-part="vignette"></div>
      <div data-part="score"></div>
      <div data-part="timing"><i data-part="sweet"></i><b data-part="marker"></b></div>
      <div class="news"><p data-part="note"></p><div data-part="popups"></div></div>
      <div data-part="balance"><kbd>A</kbd><p><i></i><b></b></p><kbd>D</kbd></div>
      <div data-part="ball"><b></b><i></i></div>
      <div data-part="offer"></div>
      <div data-part="keys"></div>
      <div data-part="fade"></div>`;
    document.body.appendChild(this.root);
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-part]')) this.parts[el.dataset.part as Part] = el;
  }

  update(paused: boolean) {
    const { game, parts } = this;
    const { player, score, state } = game;
    // Behind a menu there is no HUD, only the white-out between waves.
    this.root.classList.toggle('menu', game.mode !== 'playing' || paused);
    parts.fade.style.opacity = String(game.fade);
    if (game.mode !== 'playing') {
      score.popups.length = 0;
      return;
    }
    this.set(parts.keys, this.keys());
    const offer = game.atShack ? 'to buy a shake' : game.ballParty ? 'to play ball' : game.atYoga ? 'to join the yoga class' : game.atChess ? 'to solve a chess puzzle' : state === 'walking' && game.throwGame ? `to ${nameOf(game, game.throwGame)}` : '';
    this.set(parts.offer, offer && !this.isTouch() ? `Press <kbd>E</kbd> ${offer}` : '');
    this.set(parts.note, state === 'wipeout' && !game.washed ? game.wipeoutReason : state === 'volley' ? this.verdict() : state === 'yoga' ? this.namaste() : state === 'throwing' ? this.result() : state === 'chess' ? this.solved() : '');
    this.ball();
    this.balance();

    const onWave = state === 'riding' || state === 'airborne';
    const stake = onWave && score.pot >= 1 ? ` <i>+${number(score.pot)}${score.multiplier > 1 ? ` ×${score.multiplier}` : ''}</i>` : '';
    const stands = state === 'throwing' && game.throwGame ? game.throwGame.standing : state === 'chess' && game.chess.phase !== 'solved' ? game.chess.goal : '';
    const standing = stands && ` <i>${stands}</i>`;
    this.set(parts.score, (score.total ? number(score.total) : '') + stake + standing);
    // Even the words sway after a Magic Shake.
    const { level, time } = game.trip;
    this.root.classList.toggle('magic', level > 0.15);
    this.root.style.transform = level > 0 ? `rotate(${Math.sin(time * 0.7) * 1.6 * level}deg) scale(${1 + Math.sin(time * 0.9) * 0.02 * level})` : '';
    parts.vignette.style.opacity = player.inBarrel ? '1' : '0'; // CSS does the fading
    for (const p of score.popups) this.pop(p);
    score.popups.length = 0;

    const timing = state === 'popup';
    parts.timing.style.visibility = timing ? 'visible' : 'hidden';
    if (timing) {
      const { sweetStart, sweetEnd } = tuning.popup;
      span(parts.sweet, sweetStart, sweetEnd);
      parts.marker.style.left = `${game.popupProgress * 100}%`;
    }
  }

  /** What Space does is always there. The keys for moving about go once you have used them for a bit. */
  private keys() {
    const { state, time } = this.game;
    const practice = (this.practice.get(state) ?? 0) + Math.max(0, time - this.seen);
    this.practice.set(state, practice);
    this.seen = time;
    if (this.isTouch()) return ''; // the buttons say it already

    const does = promptsFor(this.game);
    const hints: string[] = [];
    if (practice < LEARNING) {
      if (state === 'walking') hints.push(hint('walk', 'W'), hint('turn', 'A D'));
      if (state === 'swimming') hints.push(hint('swim', 'W'), hint('turn', 'A D'));
      if (state === 'riding') hints.push(hint(does.left, 'A'), hint(does.right, 'D'));
      if (state === 'yoga') hints.push(hint('hold the pose', 'W S'), hint('balance', 'A D'));
      if (state === 'airborne') hints.push(hint('spin', 'A D'), hint('flip', 'W S'));
    }
    if (state === 'chess' && practice < LEARNING * 2 && this.game.chess.yourTurn) hints.push(hint('choose a square', 'W A S D'));
    if (state === 'throwing' && this.game.throwGame?.aiming) hints.push(hint(this.game.rings.joined ? 'pick a lane' : 'aim', 'A D'), hint('hold, and let go to throw', 'W'));
    if (state === 'riding' && does.down) hints.push(hint(does.down, 'S'));
    // What you can buy is written larger, see `offer`.
    if (does.action && state !== 'walking') hints.push(hint(does.action, 'Space', does.actionReady ? (does.now ? 'now' : '') : 'off'));
    // On the beach you may want to stay, so there it goes away like the others.
    if (does.back && (state !== 'walking' || practice < LEARNING)) hints.push(hint(does.back, 'R'));
    return hints.join('');
  }

  /** How the ball game ended. */
  private verdict() {
    const { ball, ballPrize, magicWin } = this.game;
    if (!ball.won) return ball.verdict;
    return `${magicWin ? 'You win on magic!' : ball.verdict} <b>+${number(ballPrize)}</b>`;
  }

  /** Pétanque and rings: who got the points, or who won. */
  private result() {
    const { throwGame, throwPrize, magicWin } = this.game;
    if (!throwGame) return '';
    return throwGame.won ? `${magicWin ? 'You win on magic!' : throwGame.verdict} <b>+${number(throwPrize)}</b>` : throwGame.verdict;
  }

  /** The chess player says nothing. He shakes your hand. */
  private solved() {
    const { chess, chessPrize, magicWin } = this.game;
    return chess.phase === 'solved' ? `${magicWin ? 'Solved on magic!' : 'Solved!'} <b>+${number(chessPrize)}</b>` : '';
  }

  /** The key to press, and a ring that closes round it. When they meet, that is the moment. */
  private ball() {
    const { ball, wave } = this.game;
    const el = this.parts.ball;
    const [key, ring] = el.children as unknown as HTMLElement[];
    const { asking, touch } = ball;
    // After your touch the key pops, or shakes if it was no good.
    const after = ball.playing && !asking && touch.age < 0.35;
    const good = after && !ball.verdict;
    el.className = asking ? (Math.abs(ball.left) < ball.window ? 'hit' : 'wait') : after ? (good ? (touch.perfect ? 'perfect' : 'good') : 'bad') : '';
    if (asking || after) {
      const shown = mirrored(asking ? ball.key : touch.key, wave.spec.dir);
      this.set(key, (this.isTouch() ? ARROWS : LETTERS)[shown]);
    }
    this.dizzy(el, key);
    if (asking) ring.style.transform = `scale(${1 + Math.max(-0.25, ball.left) * tuning.ball.ringSize})`;
  }

  /**
   * The yoga class: the key to hold lies on a bar, and rolls to the side you are leaning to. Yellow = press it now,
   * green = yes, keep holding. In the middle of the bar you are calm.
   */
  private balance() {
    const { state, yoga, wave } = this.game;
    const el = this.parts.balance;
    el.classList.toggle('strength', state === 'throwing');
    if (state === 'throwing') return this.strength(el);
    const { step } = yoga;
    const on = state === 'yoga' && !!step && !yoga.sitting;
    el.classList.toggle('on', on);
    if (!on || !step) return;
    const [left, bar, right] = el.children as unknown as HTMLElement[];
    const [calm, key] = bar.children as unknown as HTMLElement[];
    const lean = yoga.lean * wave.spec.dir; // on a left the picture is mirrored
    left.className = lean > tuning.yoga.calm ? 'help' : '';
    right.className = lean < -tuning.yoga.calm ? 'help' : '';
    span(calm, 0.5 - tuning.yoga.calm / 2, 0.5 + tuning.yoga.calm / 2);
    this.set(key, (this.isTouch() ? ARROWS : LETTERS)[step.key]);
    key.className = yoga.holding ? 'held' : 'press';
    key.style.left = `${50 + 50 * Math.max(-1, Math.min(1, lean))}%`;
    this.dizzy(el, key, 0.4); // it is long, and must not go under the thumbs
  }

  /** Throwing: hold W and it rolls along the bar, the further the stronger. Let go in the green. */
  private strength(el: HTMLElement) {
    const game = this.game.petanque; // with the rings you see where they land
    const on = game.aiming;
    el.classList.toggle('on', on);
    if (!on) return;
    const [left, bar, right] = el.children as unknown as HTMLElement[];
    const [green, key] = bar.children as unknown as HTMLElement[];
    left.className = right.className = '';
    const { arm, sweet } = game;
    span(green, ...(sweet ?? [0, 0]));
    this.set(key, (this.isTouch() ? ARROWS : LETTERS).up);
    key.className = arm.swinging ? 'held' : 'press';
    key.style.left = `${100 * (arm.swinging ? arm.power : 0)}%`;
    this.dizzy(el, key, 0.4);
  }

  /** What the teacher says at the end, or when you fall over. */
  private namaste() {
    const { yoga, yogaPrize } = this.game;
    if (yoga.sitting) return 'Oops!';
    if (!yoga.resting) return '';
    return yogaPrize ? `Perfect class! <b>+${number(yogaPrize)}</b>` : 'Namaste';
  }

  /** After a Magic Shake the key wanders about, leans, swells and blurs. A ring goes along, so the timing stays honest. */
  private dizzy(el: HTMLElement, key: HTMLElement, far = 1) {
    const { level, time: t } = this.game.trip;
    const { keyBlur } = tuning.trip;
    const keyDrift = tuning.trip.keyDrift * far;
    el.style.translate = `${(Math.sin(t * 2.3) + 0.5 * Math.sin(t * 5.1)) * keyDrift * level}px ${(Math.cos(t * 1.9) - 0.6) * 0.6 * keyDrift * level}px`;
    key.style.rotate = `${Math.sin(t * 3.7) * 28 * level}deg`;
    key.style.scale = `${1 + 0.16 * Math.sin(t * 4.3) * level} ${1 - 0.16 * Math.sin(t * 4.3) * level}`;
    el.style.filter = level > 0 ? `blur(${(keyBlur * level * (0.8 + 0.2 * Math.sin(t * 2.9))).toFixed(1)}px)` : '';
  }

  /** A few words that float up and remove themselves. */
  private pop({ text, points }: Popup) {
    const el = document.createElement('p');
    el.textContent = `${text} `;
    const worth = document.createElement('b');
    worth.textContent = `+${number(points)}`;
    el.append(worth);
    el.addEventListener('animationend', () => el.remove());
    this.parts.popups.append(el);
    while (this.parts.popups.children.length > 3) this.parts.popups.firstChild!.remove();
  }

  /** Touch the page only when the text really changed. */
  private set(el: HTMLElement, html: string) {
    if (this.last.get(el) === html) return;
    this.last.set(el, html);
    el.innerHTML = html;
  }
}

/** `look`: '' as usual, 'now' = do it now, 'off' = does nothing at the moment. */
const hint = (does: string, keys: string, look = '') => `<span class="${look}">${keys.split(' ').map((k) => `<kbd>${k}</kbd>`).join('')}${does}</span>`;

function span(el: HTMLElement, from: number, to: number) {
  el.style.left = `${from * 100}%`;
  el.style.width = `${(to - from) * 100}%`;
}
