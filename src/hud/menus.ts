import type { Game } from '../game/game';
import './menus.css';

export interface MenuActions {
  go: () => void;
  resume: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
}

const number = (n: number) => Math.round(n).toLocaleString('en-GB');

/** Title and pause screens. At most one shows at a time. */
export class Menus {
  private root = document.createElement('div');
  private shown = '';

  constructor(
    private game: Game,
    private actions: MenuActions,
    /** Current settings, for the button labels. */
    private settings: () => { muted: boolean; camera: string; touch: boolean },
  ) {
    this.root.id = 'menus';
    document.body.appendChild(this.root);
    this.root.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest('button');
      const name = button?.dataset.do;
      if (!button || !name) return;
      if (name === 'share') void this.share(button);
      else {
        this.actions[name as keyof MenuActions]();
        this.refresh();
      }
    });
  }

  /** A setting changed: redraw the labels. */
  refresh() {
    this.shown = '';
  }

  update(paused: boolean) {
    const { mode } = this.game;
    const screen = mode === 'playing' ? (paused ? 'pause' : 'none') : 'title';
    if (screen === this.shown) return;
    this.shown = screen;
    this.root.className = screen;
    this.root.innerHTML = { title: () => this.title(), pause: () => this.pause(), none: () => '' }[screen]();
    this.root.scrollTop = 0;
  }

  private title() {
    const { bestWave } = this.game;
    return `
      <h1><span>Surfing</span> <span>Game</span></h1>
      <div class="foot">
        ${bestWave ? `<p class="best">Your best wave: <b>${number(bestWave)}</b></p>` : ''}
        <button class="go" data-do="go" type="button">GO!</button>
        <div class="row">
          ${this.soundButton()}
        </div>
      </div>`;
  }

  private pause() {
    const { touch, camera } = this.settings();
    const { score, bestWave } = this.game;
    const stat = (name: string, value: string) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
    return `
      <div class="card">
        <h2>Paused</h2>
        <button class="go" data-do="resume" type="button">Carry on</button>
        <dl>
          ${stat('Best wave', number(score.best))}
          ${stat('Longest barrel', score.longestBarrel ? `${score.longestBarrel.toFixed(1)} s` : 'None')}
          ${stat('Biggest air', score.biggestAir > 0.05 ? `${score.biggestAir.toFixed(1)} m` : 'None')}
        </dl>
        ${bestWave ? `<p class="best">Your best wave ever: <b>${number(bestWave)}</b></p>` : ''}
        <div class="row">
          <button data-do="go" type="button">Start over</button>
          ${this.soundButton()}
          <button data-do="toggleCamera" type="button">Camera: ${camera}</button>
          ${score.best ? `<button data-do="share" type="button">${this.canShare() ? 'Share' : 'Copy score'}</button>` : ''}
        </div>
        ${touch ? '' : '<p class="keys"><kbd>P</kbd> pause <kbd>R</kbd> start over <kbd>C</kbd> camera <kbd>M</kbd> mute</p>'}
      </div>`;
  }

  private shareLine() {
    const { best, longestBarrel, biggestAir } = this.game.score;
    const extras = [
      longestBarrel ? `a ${longestBarrel.toFixed(1)}s barrel` : '',
      biggestAir > 0.05 ? `a ${biggestAir.toFixed(1)}m air` : '',
    ].filter(Boolean).join(' and ');
    return `I scored ${number(best)} on one wave in Surfing Game${extras ? ` with ${extras}` : ''}. Beat that!`;
  }

  private soundButton() {
    return `<button data-do="toggleMute" type="button">Sound: ${this.settings().muted ? 'off' : 'on'}</button>`;
  }

  /** The game's own address, unless it is running inside somebody else's page. */
  private link() {
    return window.top === window && location.protocol.startsWith('http') ? location.origin + location.pathname : '';
  }

  /** Phones have a proper share sheet. On a computer, copying is quicker. */
  private canShare() {
    return this.settings().touch && window.top === window && 'share' in navigator;
  }

  private async share(button: HTMLButtonElement) {
    const text = this.shareLine();
    const url = this.link();
    if (this.canShare()) {
      try {
        return await navigator.share(url ? { text, url } : { text });
      } catch (error) {
        if ((error as Error).name === 'AbortError') return; // they closed the sheet: fine
      }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`.trim());
      button.textContent = 'Copied!';
    } catch {
      button.textContent = "Can't copy here";
    }
  }
}
