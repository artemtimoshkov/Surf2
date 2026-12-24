import type { Game } from '../game/game';
import { tuning } from '../tuning';
import type { EndReason } from '../game/game';
import { waveName } from '../wave/sets';
import './hud.css';

const PLACE = { perfect: 'PERFECT!', ok: 'NICE', early: 'TOO EARLY!', late: 'TOO LATE!' } as const;
const END_TITLE: Record<EndReason, string> = {
  finished: 'Rode it all the way!',
  kickout: 'Clean kick-out!',
  lost: 'Lost the wave',
  missed: 'Missed it',
};
const JUDGED = {
  clean: ['Lined up, land it!', 'good'],
  sketchy: ['Nearly straight', 'warn'],
  crash: ['Not straight!', 'bad'],
} as const;
const number = (n: number) => Math.round(n).toLocaleString('en-GB');
const ANNOUNCE = 1.0; // seconds the pop-up verdict stays up

/**
 * Just enough HUD to understand the ride loop: what is happening, what your
 * keys do right now, why you are in danger, and what is at stake.
 */
export class Hud {
  private root = document.createElement('div');
  private parts: Record<'title' | 'sub' | 'timing' | 'sweet' | 'ok' | 'marker' | 'status' | 'keys' | 'fade' | 'total' | 'pot' | 'popups' | 'vignette', HTMLElement>;
  private last = new Map<HTMLElement, string>();

  constructor(private game: Game) {
    this.root.id = 'hud';
    this.root.innerHTML = `
      <div data-part="vignette"></div>
      <div data-part="total"></div>
      <div data-part="pot"></div>
      <div data-part="popups"></div>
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
      total: find('total'), pot: find('pot'), popups: find('popups'), vignette: find('vignette'),
    };
  }

  update() {
    const { game, parts } = this;
    const { player, wave, score } = game;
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
        if (game.rideTime < ANNOUNCE) title = PLACE[game.popupResult];
        keys = wave.spec.dir === 1 ? hint('drop', 'A') + hint('climb', 'D') : hint('climb', 'A') + hint('drop', 'D');
        keys += hint('pump', 'W') + hint(player.canJump && player.steer > 0.3 ? 'kick out' : 'stall', 'S') + hint('jump', 'Space').replace('<span', player.canJump ? '<span' : '<span class="off"');
        [status, mood] = this.ridingStatus();
        break;
      case 'airborne':
        keys = hint('spin', 'A', 'D') + hint('flip', 'W', 'S') + hint('grab', '1', '2', '3');
        [status, mood] = player.foam > tuning.air.foamCrash ? ['Whitewater below!', 'bad'] : JUDGED[player.judge()];
        break;
      case 'wipeout':
        title = 'WIPEOUT!';
        sub = game.wipeoutReason + (score.lastLost ? `. ${number(score.lastLost)} points gone` : '');
        if (game.canSkip) keys = hint('paddle back out', 'Space');
        break;
      case 'rideEnd':
        if (game.canSkip) keys = hint('next wave', 'Space');
        title = END_TITLE[game.endReason];
        if (game.endReason === 'missed') sub = 'Hold W to paddle harder';
        else {
          sub = `${number(score.lastBank)} points banked`;
          if (game.endReason === 'lost' && score.lastLost) sub += ', multiplier lost';
          else if (score.isNewBest) sub += '. Your best wave yet!';
        }
        break;
    }

    this.set(parts.title, title);
    this.set(parts.sub, sub);
    this.set(parts.status, status);
    this.set(parts.keys, keys);
    parts.status.className = mood;
    this.set(parts.total, number(score.total));
    const onWave = game.state === 'riding' || game.state === 'airborne';
    this.set(parts.pot, onWave ? `+${number(score.pot)} <b>x${score.multiplier}</b>` : '');
    parts.vignette.style.opacity = player.inBarrel ? '1' : '0'; // CSS does the fading
    for (const p of score.popups) this.pop(p.text, p.big);
    score.popups.length = 0;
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

  /** The most urgent thing the player should know, and how alarming it is. */
  private ridingStatus(): [text: string, mood: string] {
    const { player, wave } = this.game;
    const { warnAt } = tuning.danger;
    if (player.clipped) return ['Mind the lip!', 'bad'];
    if (player.foamDanger > warnAt) return ['Whitewater! Go straight!', 'bad'];
    if (player.inBarrel) {
      if (wave.barrelPhase === 'closing') return ['Closing! Get out!', 'bad'];
      return player.ahead < 2.5 ? ['Too deep! Speed up!', 'warn'] : ['In the barrel!', 'good'];
    }
    if (player.kickingOut) return ['Kicking out, bank it!', 'good'];
    if (wave.barrelPhase === 'forming' || wave.barrelPhase === 'open') return ['Barrel! Hold S to stall', 'barrel'];
    if (wave.phase === 'dying') return ['Wave is fading, ride it out', 'good'];
    if (player.loseDanger > warnAt) return ['Losing the wave! Get back to the foam', 'warn'];
    if (player.pocket > 0.75 && player.foam === 0) return ['In the pocket', 'good'];
    return ['', ''];
  }

  /** A line of text that floats up and removes itself. */
  private pop(text: string, big: boolean) {
    const el = document.createElement('p');
    el.textContent = text;
    if (big) el.className = 'big';
    el.addEventListener('animationend', () => el.remove());
    this.parts.popups.append(el);
    while (this.parts.popups.children.length > 5) this.parts.popups.firstChild!.remove();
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
