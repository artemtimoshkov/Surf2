import type { Game } from '../game/game';
import { number } from './hud';
import { LOOKS, wear, worn } from './looks';
import './menus.css';

export interface MenuActions {
  go: () => void;
  resume: () => void;
  toggleMute: () => void;
  reverseX: () => void;
  reverseY: () => void;
}

const icon = (paths: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const SPEAKER = '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/>';
const ICONS = {
  soundOn: icon(`${SPEAKER}<path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/>`),
  soundOff: icon(`${SPEAKER}<path d="m16 9.5 5 5m0-5-5 5"/>`),
  bigger: icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  smaller: icon('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
};

/** [keys, what they do] */
const KEYS = [
  ['W', 'walk, swim, catch a wave'],
  ['A D', 'turn and carve'],
  ['Space', 'dive, pop up, jump'],
  ['S', 'hide in the barrel'],
  ['W A S D', 'flip and spin in the air'],
  ['E', 'buy something'],
  ['Drag', 'look around'],
  ['Esc', 'pause'],
];
const TOUCHES = [
  ['Hold', 'walk, swim, catch a wave'],
  ['Drag', 'turn'],
  ['Left, right side', 'carve and spin'],
  ['Buttons', 'dive, pop up, jump, flip'],
];

/** Letter by letter, so that a look can make them dance. */
let letter = 0;
const TITLE = ['Surfing', 'Game'].map((word) => `<span aria-hidden="true">${[...word].map((c) => `<i style="--i:${letter++}">${c}</i>`).join('')}</span>`).join(' ');

/** Title and pause screens. At most one shows at a time. */
export class Menus {
  private root = document.createElement('div');
  private shown = '';
  private showKeys = false;

  constructor(
    private game: Game,
    actions: MenuActions,
    private settings: () => { muted: boolean; reverseX: boolean; reverseY: boolean; touch: boolean },
  ) {
    this.root.id = 'menus';
    document.body.appendChild(this.root);
    const { root } = this;
    const buttons: Record<string, () => void> = {
      ...actions,
      controls: () => (this.showKeys = !this.showKeys),
      fullscreen: () => void this.toggleFullscreen(),
    };
    root.addEventListener('click', (e) => {
      const name = (e.target as HTMLElement).closest('button')?.dataset.do;
      if (!name) return;
      if (name.startsWith('look')) wear(Number(name.slice(4)));
      else buttons[name]();
      this.refresh(name);
    });
    document.addEventListener('fullscreenchange', () => this.refresh());
  }

  /** Something changed: draw it again. The button that was pressed keeps the keyboard. */
  refresh(pressed = '') {
    this.shown = '';
    this.focus = pressed;
  }
  private focus = '';

  update(paused: boolean) {
    const { mode } = this.game;
    const screen = mode === 'playing' ? (paused ? 'pause' : 'none') : 'title';
    if (screen === this.shown) return;
    if (screen !== 'pause') this.showKeys = false;
    this.shown = screen;
    this.root.className = screen;
    this.root.innerHTML = { title: () => this.title(), pause: () => this.pause(), none: () => '' }[screen]();
    if (this.focus) this.root.querySelector<HTMLElement>(`[data-do="${this.focus}"]`)?.focus();
    this.focus = '';
  }

  private title() {
    const { bestWave } = this.game;
    return `
      <h1 aria-label="Surfing Game">${TITLE}</h1>
      <div class="foot">
        ${bestWave ? `<p>Best wave ${number(bestWave)}</p>` : ''}
        <button class="go" data-do="go" type="button">Go</button>
        <div class="row">${this.icons()}</div>
        ${this.looks()}
      </div>`;
  }

  private pause() {
    const { score } = this.game;
    const stat = (name: string, value: string) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
    const stats = `
      <dl class="stats">
        ${stat('Best wave', number(score.best))}
        ${stat('Longest barrel', score.longestBarrel ? `${score.longestBarrel.toFixed(1)} s` : '–')}
        ${stat('Biggest air', score.biggestAir > 0.05 ? `${score.biggestAir.toFixed(1)} m` : '–')}
      </dl>`;
    const { touch, reverseX, reverseY } = this.settings();
    const row = ([keys, does]: string[]) => `<div><dt>${touch ? keys : keys.split(' ').map((k) => `<kbd>${k}</kbd>`).join('')}</dt><dd>${does}</dd></div>`;
    // Fingers do not move the camera, so there is nothing to reverse.
    const flip = (action: string, name: string, on: boolean) => `<button class="switch" data-do="${action}" type="button" role="switch" aria-checked="${on}">${name}<i></i></button>`;
    const reverse = touch ? '' : `<div class="switches">${flip('reverseX', 'Reverse X axis', reverseX)}${flip('reverseY', 'Reverse Y axis', reverseY)}</div>`;
    const controls = `<dl class="controls">${(touch ? TOUCHES : KEYS).map(row).join('')}</dl>${reverse}`;
    return `
      <div class="card">
        ${this.showKeys ? controls : stats}
        <button class="go" data-do="resume" type="button">Continue</button>
        <div class="row">
          ${this.icons()}
          <button data-do="controls" type="button" aria-pressed="${this.showKeys}">Controls</button>
        </div>
        ${this.looks()}
      </div>`;
  }

  /** Only here until one of them is chosen. */
  private looks() {
    return `<div class="row looks">${LOOKS.map(({ name }, i) => `<button data-do="look${i}" type="button" aria-pressed="${i === worn()}">${name}</button>`).join('')}</div>`;
  }

  private icons() {
    const { muted } = this.settings();
    const full = !!document.fullscreenElement;
    const button = (action: string, label: string, picture: string) =>
      `<button class="icon" data-do="${action}" type="button" aria-label="${label}" title="${label}">${picture}</button>`;
    return (
      button('toggleMute', muted ? 'Sound on' : 'Sound off', muted ? ICONS.soundOff : ICONS.soundOn) +
      // Not every browser can: an iPhone, for one, only does it for videos.
      (document.fullscreenEnabled ? button('fullscreen', full ? 'Leave full screen' : 'Full screen', full ? ICONS.smaller : ICONS.bigger) : '')
    );
  }

  private async toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      // The page we are inside does not allow it. Nothing changes.
    }
  }
}
