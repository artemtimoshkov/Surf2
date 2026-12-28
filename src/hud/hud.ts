import type { Game, StateName } from '../game/game';
import type { Popup } from '../game/score';
import { tuning } from '../tuning';
import { promptsFor } from './prompts';
import './hud.css';

const LEARNING = 9; // seconds each state shows all its keys. After that only the ones that matter

type Part = 'timing' | 'sweet' | 'marker' | 'note' | 'offer' | 'keys' | 'fade' | 'score' | 'popups' | 'vignette';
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
      <div data-part="popups"></div>
      <div data-part="timing"><i data-part="sweet"></i><b data-part="marker"></b></div>
      <div data-part="note"></div>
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
    this.set(parts.offer, game.atShack && !this.isTouch() ? 'Press <kbd>E</kbd> to buy a shake' : '');
    this.set(parts.note, state === 'wipeout' && !game.washed ? game.wipeoutReason : '');

    const onWave = state === 'riding' || state === 'airborne';
    const stake = onWave && score.pot >= 1 ? ` <i>+${number(score.pot)}${score.multiplier > 1 ? ` ×${score.multiplier}` : ''}</i>` : '';
    this.set(parts.score, (score.total ? number(score.total) : '') + stake);
    // Even the words sway after a Magic Shake.
    const { level, time } = game.trip;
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
      if (state === 'airborne') hints.push(hint('spin', 'A D'), hint('flip', 'W S'));
    }
    if (state === 'riding' && does.down) hints.push(hint(does.down, 'S'));
    // What you can buy is written larger, see `offer`.
    if (does.action && state !== 'walking') hints.push(hint(does.action, 'Space', does.actionReady ? (does.now ? 'now' : '') : 'off'));
    // On the beach you may want to stay, so there it goes away like the others.
    if (does.back && (state !== 'walking' || practice < LEARNING)) hints.push(hint(does.back, 'R'));
    return hints.join('');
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
