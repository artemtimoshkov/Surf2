import type { Game } from '../game/game';
import { tuning } from '../tuning';
import { waveName } from '../wave/sets';
import './hud.css';

const PLACE = { perfect: 'PERFECT!', ok: 'NICE', early: 'TOO EARLY!', late: 'TOO LATE!' } as const;
const ANNOUNCE = 1.0; // seconds the pop-up verdict stays up

/**
 * Just enough HUD to understand the ride loop: what is happening, what your
 * keys do right now, and why you are in danger. Scores come later.
 */
export class Hud {
  private root = document.createElement('div');
  private parts: Record<'title' | 'sub' | 'timing' | 'sweet' | 'ok' | 'marker' | 'status' | 'keys' | 'fade', HTMLElement>;
  private last = new Map<HTMLElement, string>();

  constructor(private game: Game) {
    this.root.id = 'hud';
    this.root.innerHTML = `
      <div data-part="title"></div>
      <div data-part="sub"></div>
      <div data-part="timing"><i data-part="ok"></i><i data-part="sweet"></i><b data-part="marker"></b></div>
      <div data-part="status"></div>
      <div data-part="keys"></div>
      <div data-part="fade"></div>`;
    document.body.appendChild(this.root);
    const find = (name: string) => this.root.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
    this.parts = {
      title: find('title'), sub: find('sub'), timing: find('timing'), sweet: find('sweet'), ok: find('ok'),
      marker: find('marker'), status: find('status'), keys: find('keys'), fade: find('fade'),
    };
  }

  update() {
    const { game, parts } = this;
    const { player, wave } = game;
    let title = '';
    let sub = '';
    let status = '';
    let mood = ''; // colours the status pill: good, warn or bad
    let keys = '';

    switch (game.state) {
      case 'paddling': {
        const side = wave.spec.dir === 1 ? 'right' : 'left';
        title = waveName(wave.spec);
        sub = `Set ${wave.spec.set}, wave ${wave.spec.indexInSet} of ${tuning.sets.wavesPerSet}. The wave is on your ${side}`;
        keys = hint('hold to paddle', 'W') + hint('aim', 'A', 'D');
        break;
      }
      case 'popup':
        title = 'Caught it!';
        keys = hint('pop up in the green', 'Space');
        break;
      case 'riding':
        if (game.time < ANNOUNCE) title = PLACE[game.popupResult];
        keys = wave.spec.dir === 1 ? hint('drop', 'A') + hint('climb', 'D') : hint('climb', 'A') + hint('drop', 'D');
        if (wave.phase === 'dying') [status, mood] = ['Wave is fading, ride it out', 'good'];
        else if (player.foamDanger > tuning.danger.warnAt) [status, mood] = ['Whitewater! Go straight!', 'bad'];
        else if (player.loseDanger > tuning.danger.warnAt) [status, mood] = ['Losing the wave! Get back to the foam', 'warn'];
        else if (player.pocket > 0.75 && player.foam === 0) [status, mood] = ['In the pocket', 'good'];
        break;
      case 'wipeout':
        title = 'WIPEOUT!';
        sub = game.rideTime > 0 ? `You lasted ${game.rideTime.toFixed(1)}s` : PLACE[game.popupResult];
        if (game.canSkip) keys = hint('paddle back out', 'Space');
        break;
      case 'rideEnd':
        if (game.canSkip) keys = hint('next wave', 'Space');
        if (game.endReason === 'missed') {
          title = 'Missed it';
          sub = 'Hold W to paddle harder';
          break;
        }
        title = game.endReason === 'finished' ? 'Rode it all the way!' : 'Lost the wave';
        sub = `${game.rideTime.toFixed(1)}s ride. ${game.isNewBest ? 'Your best yet!' : `Best ${game.bestRide.toFixed(1)}s`}`;
        break;
    }

    this.set(parts.title, title);
    this.set(parts.sub, sub);
    this.set(parts.status, status);
    this.set(parts.keys, keys);
    parts.status.className = mood;
    parts.fade.style.opacity = String(game.fade);

    const timing = game.state === 'popup';
    parts.timing.style.visibility = timing ? 'visible' : 'hidden';
    if (timing) {
      const { sweetStart, sweetEnd, okMargin } = tuning.popup;
      span(parts.ok, sweetStart - okMargin, sweetEnd + okMargin);
      span(parts.sweet, sweetStart, sweetEnd);
      parts.marker.style.left = `${game.popupProgress * 100}%`;
    }
  }

  /** Touch the page only when the text really changed. */
  private set(el: HTMLElement, html: string) {
    if (this.last.get(el) === html) return;
    this.last.set(el, html);
    el.innerHTML = html;
    el.style.visibility = html ? 'visible' : 'hidden';
  }
}

const hint = (does: string, ...keys: string[]) => `<span>${keys.map((k) => `<kbd>${k}</kbd>`).join('')} ${does}</span>`;

function span(el: HTMLElement, from: number, to: number) {
  el.style.left = `${from * 100}%`;
  el.style.width = `${(to - from) * 100}%`;
}
