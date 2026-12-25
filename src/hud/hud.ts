import type { Game } from '../game/game';
import { tuning } from '../tuning';
import type { EndReason } from '../game/game';
import { promptsFor } from './prompts';
import './hud.css';

const END_TITLE: Record<EndReason, string> = {
  finished: 'Rode it all the way!',
  kickout: 'Clean kick-out!',
  lost: 'Lost the wave',
  missed: 'Not enough paddling!',
  early: 'Too early!',
  late: 'Too late!',
};
const JUDGED = {
  clean: ['Lined up, land it!', 'good'],
  sketchy: ['Nearly straight', 'warn'],
  crash: ['Not straight!', 'bad'],
} as const;
const number = (n: number) => Math.round(n).toLocaleString('en-GB');
const ANNOUNCE = 1.0; // seconds the "You're up!" stays up

/**
 * Just enough HUD to understand the ride loop: what is happening, what your
 * keys do right now, why you are in danger, and what is at stake.
 */
export class Hud {
  private root = document.createElement('div');
  private parts: Record<'title' | 'sub' | 'timing' | 'sweet' | 'meter' | 'fill' | 'marker' | 'status' | 'keys' | 'fade' | 'total' | 'pot' | 'popups' | 'vignette' | 'clock' | 'waveNumber', HTMLElement>;
  private last = new Map<HTMLElement, string>();

  constructor(
    private game: Game,
    private isTouch: () => boolean,
  ) {
    this.root.id = 'hud';
    this.root.innerHTML = `
      <div data-part="vignette"></div>
      <div data-part="total"></div>
      <div data-part="clock"></div>
      <div data-part="waveNumber"></div>
      <div data-part="pot"></div>
      <div data-part="popups"></div>
      <div data-part="banner"><div data-part="title"></div><div data-part="sub"></div></div>
      <div data-part="timing"><i data-part="sweet"></i><b data-part="marker"></b></div>
      <div data-part="status"></div>
      <div data-part="meter"><i data-part="fill"></i><span>SPEED</span></div>
      <div data-part="keys"></div>
      <div data-part="fade"></div>`;
    document.body.appendChild(this.root);
    const find = (name: string) => this.root.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
    this.parts = {
      title: find('title'), sub: find('sub'), timing: find('timing'), sweet: find('sweet'), meter: find('meter'), fill: find('fill'),
      marker: find('marker'), status: find('status'), keys: find('keys'), fade: find('fade'),
      total: find('total'), pot: find('pot'), popups: find('popups'), vignette: find('vignette'),
      clock: find('clock'), waveNumber: find('waveNumber'),
    };
  }

  update() {
    const { game, parts } = this;
    const { player, score } = game;
    // Behind a menu there is no HUD, only the white-out between waves.
    this.root.classList.toggle('menu', game.mode !== 'playing');
    parts.fade.style.opacity = String(game.fade);
    if (game.mode !== 'playing') {
      score.popups.length = 0;
      return;
    }
    const touch = this.isTouch();
    const does = promptsFor(game);
    let title = '';
    let sub = '';
    let status = '';
    let mood = ''; // colours the status pill: good, warn or bad
    let keys = '';

    switch (game.state) {
      case 'waiting':
        if (game.waveIsClose) {
          title = game.isBigWave ? 'Big one coming!' : 'Here comes your wave';
          sub = touch ? 'Get ready to tap fast' : 'Get ready to tap W';
        } else sub = 'Waiting for a wave...';
        break;
      case 'paddling':
        title = 'Paddle!';
        if (touch) sub = 'Tap, tap, tap!';
        keys = hint('tap, tap, tap!', 'W') + hint('aim', 'A', 'D');
        break;
      case 'popup':
        title = 'Caught it!';
        if (touch) sub = 'Hit the button in the green';
        keys = hint(`${does.action} in the green`, 'Space');
        break;
      case 'riding':
        if (game.rideTime < ANNOUNCE) title = "You're up!";
        keys = hint(does.left, 'A') + hint(does.right, 'D') + hint(does.down, 'S');
        keys += hint(does.action, 'Space').replace('<span', does.actionReady ? '<span' : '<span class="off"');
        [status, mood] = this.ridingStatus();
        break;
      case 'airborne':
        keys = hint('spin', 'A', 'D') + hint('flip', 'W', 'S');
        [status, mood] = player.foam > tuning.air.foamCrash ? ['Whitewater below!', 'bad'] : JUDGED[player.judge()];
        break;
      case 'wipeout':
        title = 'WIPEOUT!';
        sub = game.wipeoutReason + (score.lastLost ? `. ${number(score.lastLost)} points gone` : '');
        if (does.action) keys = hint(does.action, 'Space');
        break;
      case 'rideEnd':
        if (does.action) keys = hint(does.action, 'Space');
        title = END_TITLE[game.endReason];
        if (game.endReason === 'missed') sub = 'Tap faster to catch the next one';
        else if (game.neverStood) sub = 'The wave rolled under you. Pop up in the green';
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
    this.set(parts.pot, onWave ? `This wave ${number(score.pot)} <b>x${score.multiplier}</b>` : '');
    parts.vignette.style.opacity = player.inBarrel ? '1' : '0'; // CSS does the fading
    for (const p of score.popups) this.pop(p.text, p.big);
    score.popups.length = 0;

    this.set(parts.clock, game.isLastWave ? 'LAST WAVE' : clock(game.timeLeft));
    parts.clock.className = game.timeLeft <= tuning.session.lastSeconds ? 'hurry' : game.state === 'waiting' ? 'stopped' : '';
    this.set(parts.waveNumber, `Wave ${game.waveCount}`);

    // One meter, two jobs: how hard you paddle, then how much speed you have built.
    const paddling = game.state === 'paddling';
    parts.meter.style.visibility = paddling || (onWave && !player.inBarrel) ? 'visible' : 'hidden';
    parts.fill.style.width = `${Math.min(1, paddling ? player.effort : player.drive) * 100}%`;

    const timing = game.state === 'popup';
    parts.timing.style.visibility = timing ? 'visible' : 'hidden';
    if (timing) {
      const { sweetStart, sweetEnd } = tuning.popup;
      span(parts.sweet, sweetStart, sweetEnd);
      parts.marker.style.left = `${game.popupProgress * 100}%`;
    }
  }

  /** The most urgent thing the player should know, and how alarming it is. */
  private ridingStatus(): [text: string, mood: string] {
    const { player, wave } = this.game;
    const { warnAt } = tuning.danger;
    if (player.clipped) return ['Mind the lip!', 'bad'];
    const { threat } = this.game.toys;
    if (threat) return [threat.kind === 'turtle' ? 'Turtle! Go round!' : 'Look out! Go round!', 'bad'];
    if (player.foamDanger > warnAt) return ['Whitewater! Go straight!', 'bad'];
    if (player.inBarrel) {
      if (wave.barrelPhase === 'closing') return ['Closing! Get out!', 'bad'];
      return player.ahead < 2.5 ? ['Too deep! Speed up!', 'warn'] : ['In the barrel!', 'good'];
    }
    if (player.kickingOut) return ['Kicking out, bank it!', 'good'];
    if (wave.barrelPhase === 'forming' || wave.barrelPhase === 'open') return [this.isTouch() ? 'Barrel! Hold stall' : 'Barrel! Hold S to stall', 'barrel'];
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

/** 125.2 -> "2:06" */
function clock(seconds: number) {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function span(el: HTMLElement, from: number, to: number) {
  el.style.left = `${from * 100}%`;
  el.style.width = `${(to - from) * 100}%`;
}
