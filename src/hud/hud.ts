import type { Game } from '../game/game';
import { tuning } from '../tuning';
import type { EndReason } from '../game/game';
import { promptsFor } from './prompts';
import './hud.css';

const END_TITLE: Record<EndReason, string> = {
  finished: 'All the way to the beach!',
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
const FEELING = 5; // seconds of wondering what was in that shake
const SHACK_NEAR = 130; // metres
const HELLO = 6; // seconds the very first instruction stays up

/** Which way to turn. 0 = straight ahead, + = right. */
const arrow = (turn: number) => '↑↗→↘↓↙←↖'[(Math.round(turn / (Math.PI / 4)) + 8) % 8];

/**
 * Just enough HUD to understand the ride loop: what is happening, what your
 * keys do right now, why you are in danger, and what is at stake.
 */
export class Hud {
  private root = document.createElement('div');
  private parts: Record<'title' | 'sub' | 'timing' | 'sweet' | 'marker' | 'status' | 'keys' | 'fade' | 'total' | 'pot' | 'popups' | 'vignette', HTMLElement>;
  private last = new Map<HTMLElement, string>();

  constructor(
    private game: Game,
    private isTouch: () => boolean,
  ) {
    this.root.id = 'hud';
    this.root.innerHTML = `
      <div data-part="vignette"></div>
      <div data-part="total"></div>
      <div data-part="pot"></div>
      <div data-part="popups"></div>
      <div data-part="banner"><div data-part="title"></div><div data-part="sub"></div></div>
      <div data-part="timing"><i data-part="sweet"></i><b data-part="marker"></b></div>
      <div data-part="status"></div>
      <div data-part="keys"></div>
      <div data-part="fade"></div>`;
    document.body.appendChild(this.root);
    const find = (name: string) => this.root.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
    this.parts = {
      title: find('title'), sub: find('sub'), timing: find('timing'), sweet: find('sweet'),
      marker: find('marker'), status: find('status'), keys: find('keys'), fade: find('fade'),
      total: find('total'), pot: find('pot'), popups: find('popups'), vignette: find('vignette'),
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
      case 'walking':
        [title, sub] = this.walkingBanner();
        status = this.theWay() + this.theShack();
        keys = hint('walk', 'W') + hint('turn', 'A', 'D') + (does.action && hint(does.action, 'E'));
        break;
      case 'drinking':
        title = 'Slurrrrp...';
        break;
      case 'swimming':
        [title, sub] = this.swimmingBanner();
        if (!game.inLineup) status = this.theWay();
        keys = hint('swim', 'W') + hint('turn', 'A', 'D');
        keys += hint(does.action, 'Space');
        break;
      case 'paddling':
        title = 'Paddle!';
        sub = touch ? 'Hold the screen' : 'Hold W';
        if (game.shove === 'shoved') [title, sub] = ['You shoved them out!', touch ? 'Keep holding' : 'Keep holding W'];
        else if (game.shove === 'shovedYou') title = 'They shoved you!';
        else if (game.crowd.rival) [title, sub] = ['They want your wave!', touch ? 'Hold, and drag towards them to shove' : 'Hold W, and steer into them to shove'];
        keys = hint('paddle', 'W') + hint('aim', 'A', 'D');
        break;
      case 'popup':
        title = 'Caught it!';
        if (touch) sub = 'Hit the button in the green';
        keys = hint(`${does.action} in the green`, 'Space');
        break;
      case 'riding':
        if (game.rideTime < ANNOUNCE) title = "You're up!";
        else if (player.canEnterBarrel && !game.barrelPaid) {
          title = 'BARREL!';
          sub = touch ? 'Hold the left button to go inside' : 'Hold S to go inside';
        }
        keys = hint(does.left, 'A') + hint(does.right, 'D') + (does.down && hint(does.down, 'S'));
        keys += hint(does.action, 'Space').replace('<span', does.actionReady ? '<span' : '<span class="off"');
        [status, mood] = this.ridingStatus();
        break;
      case 'airborne':
        keys = hint('spin', 'A', 'D') + hint('flip', 'W', 'S');
        [status, mood] = player.foam > tuning.air.foamCrash ? ['Whitewater below!', 'bad'] : JUDGED[player.judge()];
        break;
      case 'wipeout':
        title = game.washed ? 'Washed back!' : 'WIPEOUT!';
        if (game.washed) sub = touch ? 'Hit dive just before the next one' : 'Press Space just before the next one';
        else sub = game.wipeoutReason + (score.lastLost ? `. ${number(score.lastLost)} points gone` : '');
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
    // Even the words sway after a Magic Shake.
    const { level, time } = game.trip;
    this.root.style.transform = level > 0 ? `rotate(${Math.sin(time * 0.7) * 1.6 * level}deg) scale(${1 + Math.sin(time * 0.9) * 0.02 * level})` : '';
    parts.vignette.style.opacity = player.inBarrel ? '1' : '0'; // CSS does the fading
    for (const p of score.popups) this.pop(p.text, p.big);
    score.popups.length = 0;

    const timing = game.state === 'popup';
    parts.timing.style.visibility = timing ? 'visible' : 'hidden';
    if (timing) {
      const { sweetStart, sweetEnd } = tuning.popup;
      span(parts.sweet, sweetStart, sweetEnd);
      parts.marker.style.left = `${game.popupProgress * 100}%`;
    }
  }

  /** Which way to the surfers, and how far. */
  private theWay() {
    const { distance, turn } = this.game.toLineup;
    return `${arrow(turn)} ${Math.round(distance / 5) * 5} m ${this.isTouch() ? 'to go' : 'to the surf spot'}`;
  }

  /** The same for the Magic Shake, once you are in the neighbourhood. */
  private theShack() {
    const { distance, turn } = this.game.toShack;
    if (distance > SHACK_NEAR || this.game.atShack) return '';
    return `<br>${arrow(turn)} ${Math.round(distance / 5) * 5} m ${this.isTouch() ? 'to a shake' : 'to the Magic Shake'}`;
  }

  private walkingBanner(): [title: string, sub: string] {
    const { game } = this;
    if (game.trip.active && game.trip.time < FEELING) return ['', 'You feel a little funny...'];
    if (game.atShack && !game.trip.active) return ['', this.isTouch() ? 'Hit the button to buy a Magic Shake' : 'Press E to buy a Magic Shake'];
    if (game.hasNews) return [END_TITLE[game.endReason], this.howItEnded()];
    if (!game.foundLineup && !game.trip.active && game.time < HELLO) return ['Swim out to the surfers', this.isTouch() ? 'Hold to walk into the sea, drag to turn' : 'Hold W to walk into the sea'];
    return ['', ''];
  }

  /** While swimming: most urgent first. */
  private swimmingBanner(): [title: string, sub: string] {
    const { game } = this;
    const touch = this.isTouch();
    const { warnTime, diveNow } = tuning.swim;
    const impact = !game.player.isUnder ? game.secondsToImpact : Infinity;
    if (impact < diveNow) return ['DIVE!', touch ? 'Hit the button' : 'Press Space'];
    if (game.hasNews) return [END_TITLE[game.endReason], this.howItEnded()];
    if (impact < warnTime) return ['', 'Wave coming, get ready to dive'];
    if (game.isWaiting) {
      const next = game.nextWave;
      const wait = next?.seconds ?? Infinity;
      if (game.weather.storm > 0.6 && wait > tuning.paddle.readyTime) return ['', 'Big waves are coming with this storm...'];
      if (wait > tuning.swim.breath) return ['', 'Waiting for a wave... or dive and look around'];
      if (!next || wait > tuning.paddle.readyTime) return ['', 'Waiting for a wave...'];
      if (game.crowd.rival) return ['They want your wave!', touch ? 'Hold the screen to paddle' : 'Hold W to paddle'];
      return [next.big ? 'Big one coming!' : 'Here comes your wave', touch ? 'Hold the screen to paddle' : 'Hold W to paddle'];
    }
    if (game.player.isUnder) return ['', ''];
    if (game.inLineup) return ['', touch ? 'Let go and wait here for a wave' : 'Stop and wait here for a wave'];
    if (!game.foundLineup && game.time < HELLO) return ['', touch ? 'Dive under the waves with the button' : 'Dive under the waves with Space'];
    return ['', ''];
  }

  private howItEnded() {
    const { game } = this;
    const { score } = game;
    if (game.endReason === 'missed') return this.isTouch() ? 'Hold the screen as soon as the wave comes' : 'Hold W as soon as the wave comes';
    if (game.neverStood) return 'The wave rolled under you. Pop up in the green';
    let text = `${number(score.lastBank)} points banked`;
    if (game.endReason === 'lost' && score.lastLost) text += ', multiplier lost';
    else if (game.isRecord) text += '. Your best wave ever!';
    return text;
  }

  /** The most urgent thing the player should know, and how alarming it is. */
  private ridingStatus(): [text: string, mood: string] {
    const { player, wave } = this.game;
    const { warnAt } = tuning.danger;
    if (player.foamDanger > warnAt) return ['Whitewater! Go straight!', 'bad'];
    if (this.game.crowd.inTheWay) return ['Surfer ahead!', 'bad'];
    if (player.inBarrel) {
      if (wave.barrelPhase === 'closing') return [this.isTouch() ? 'Closing! Let go!' : 'Closing! Let go of S!', 'bad'];
      return ['In the barrel!', 'good'];
    }
    if (player.canEnterBarrel) return ['', '']; // the big title says it all
    if (player.kickingOut) return ['Kicking out, bank it!', 'good'];
    if (this.game.crowd.sharing(wave)) return ["They're on your wave! Knock them off", 'warn'];
    if (wave.phase === 'dying') return ['Ride it to the beach!', 'good'];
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
