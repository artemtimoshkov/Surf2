import type { Game } from '../game/game';
import './menus.css';

export interface MenuActions {
  go: () => void;
  resume: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
}

const number = (n: number) => Math.round(n).toLocaleString('en-GB');

/** Title, pause and end screens. At most one shows at a time. */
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
      if (name === 'copy') void this.copy(button);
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
    const screen = mode === 'playing' ? (paused ? 'pause' : 'none') : mode;
    if (screen === this.shown) return;
    this.shown = screen;
    this.root.className = screen;
    this.root.innerHTML = screen === 'title' ? this.title() : screen === 'pause' ? this.pause() : screen === 'over' ? this.over() : '';
  }

  private title() {
    const { localBest } = this.game;
    const help = this.settings().touch
      ? 'Tap fast to paddle. Hold left or right to carve. Swipe up to jump.'
      : '<kbd>W</kbd> tap to paddle <kbd>A</kbd><kbd>D</kbd> carve <kbd>Space</kbd> jump';
    return `
      <h1><span>Surfing</span> <span>Game</span></h1>
      <div class="foot">
        ${localBest ? `<p class="best">Your best: <b>${number(localBest)}</b></p>` : ''}
        <button class="go" data-do="go" type="button">GO!</button>
        <p class="help">${help}</p>
        ${this.soundButton()}
      </div>`;
  }

  private pause() {
    const { touch } = this.settings();
    return `
      <div class="card">
        <h2>Paused</h2>
        <button class="go" data-do="resume" type="button">Carry on</button>
        <div class="row">
          <button data-do="go" type="button">Restart</button>
          ${this.soundButton()}
          <button data-do="toggleCamera" type="button">Camera: ${this.settings().camera}</button>
        </div>
        ${touch ? '' : '<p class="help"><kbd>P</kbd> pause <kbd>R</kbd> restart <kbd>C</kbd> camera <kbd>M</kbd> mute</p>'}
      </div>`;
  }

  private over() {
    const { score, isRecord, localBest } = this.game;
    const stat = (name: string, value: string) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
    return `
      <div class="card">
        <h2>${isRecord ? 'New record!' : "Time's up!"}</h2>
        <p class="total">${number(score.total)}</p>
        ${isRecord ? '' : `<p class="best">Your best: <b>${number(localBest)}</b></p>`}
        <dl>
          ${stat('Best wave', number(score.best))}
          ${stat('Longest barrel', score.longestBarrel ? `${score.longestBarrel.toFixed(1)} s` : 'None')}
          ${stat('Biggest air', score.biggestAir > 0.05 ? `${score.biggestAir.toFixed(1)} m` : 'None')}
        </dl>
        <button class="go" data-do="go" type="button">One more wave</button>
        <p class="share"><span>${this.shareLine()}</span> <button data-do="copy" type="button">Copy</button></p>
      </div>`;
  }

  private shareLine() {
    const { total, longestBarrel, biggestAir } = this.game.score;
    const extras = [
      longestBarrel ? `a ${longestBarrel.toFixed(1)}s barrel` : '',
      biggestAir > 0.05 ? `a ${biggestAir.toFixed(1)}m air` : '',
    ].filter(Boolean).join(' and ');
    return `I scored ${number(total)} in Surfing Game${extras ? ` with ${extras}` : ''}. Beat that!`;
  }

  private soundButton() {
    return `<button data-do="toggleMute" type="button">Sound: ${this.settings().muted ? 'off' : 'on'}</button>`;
  }

  private async copy(button: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(this.shareLine());
      button.textContent = 'Copied!';
    } catch {
      // Not allowed here: select the line, so it can be copied by hand.
      const line = this.root.querySelector('.share span');
      if (line) getSelection()?.selectAllChildren(line);
      button.textContent = 'Selected';
    }
  }
}
