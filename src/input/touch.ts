import type { Game } from '../game/game';
import type { BallKey } from '../game/beachBall';
import { ARROWS, promptsFor } from '../hud/prompts';
import { tuning } from '../tuning';
import { clamp } from '../utils/math';
import './touch.css';

/** What a finger was doing when it landed. It keeps that job until it lifts. */
type Job = 'left' | 'right' | 'down' | 'up' | 'swim' | 'none';

/**
 * Thumbs. Walking and swimming: hold anywhere to go forwards, drag sideways to turn. Surfing:
 * hold the left or right half of the screen to steer, swipe up to pop up or jump. Two buttons whose labels change with the
 * situation do the rest.
 */
export class Touch {
  /** Switches on by itself the first time a finger is used. */
  active = window.matchMedia('(pointer: coarse)').matches;
  action = false;
  /** One of the four buttons of the beach ball game. */
  tap: BallKey | null = null;

  private layer = document.createElement('div');
  private downButton: HTMLButtonElement;
  private actionButton: HTMLButtonElement;
  private leftHint: HTMLElement;
  private rightHint: HTMLElement;
  private pads: HTMLElement;
  private fingers = new Map<number, { job: Job; startX: number; x: number; y: number; time: number }>();
  private labelAge = 0; // seconds the big button has had its current label
  private downAge = 0; // and the left one
  private seen = performance.now();

  constructor(private game: Game) {
    this.layer.id = 'touch';
    this.layer.innerHTML = `
      <span class="steer left"></span><span class="steer right"></span>
      <button class="down" type="button"></button><button class="action" type="button"></button>
      <div class="pads">${Object.entries(ARROWS).map(([key, arrow]) => `<button class="${key}" type="button" data-tap="${key}" aria-label="${key}">${arrow}</button>`).join('')}</div>`;
    document.body.appendChild(this.layer);
    this.downButton = this.layer.querySelector('.down')!;
    this.actionButton = this.layer.querySelector('.action')!;
    this.leftHint = this.layer.querySelector('.steer.left')!;
    this.rightHint = this.layer.querySelector('.steer.right')!;
    this.pads = this.layer.querySelector('.pads')!;

    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') this.active = true; }, { capture: true });
    this.layer.addEventListener('pointerdown', (e) => this.press(e));
    this.layer.addEventListener('pointermove', (e) => this.move(e));
    for (const end of ['pointerup', 'pointercancel'] as const) window.addEventListener(end, (e) => this.fingers.delete(e.pointerId));
    window.addEventListener('blur', () => this.fingers.clear());
    this.layer.addEventListener('contextmenu', (e) => e.preventDefault()); // long press
  }

  private holding(job: Job) {
    for (const f of this.fingers.values()) if (f.job === job) return true;
    return false;
  }
  /** In the states where you go wherever you like. */
  private get roaming() {
    const { state } = this.game;
    return state === 'walking' || state === 'swimming';
  }
  get up() { return this.holding('up') || (this.roaming && this.holding('swim')); }
  get down() { return this.holding('down'); }
  get steer() {
    if (this.roaming) {
      for (const f of this.fingers.values()) if (f.job === 'swim') return clamp((f.x - f.startX) / tuning.touch.dragFull, -1, 1);
    }
    return (this.holding('right') ? 1 : 0) - (this.holding('left') ? 1 : 0);
  }

  private press(e: PointerEvent) {
    e.preventDefault();
    this.layer.setPointerCapture(e.pointerId);
    const { state } = this.game;
    let job: Job = 'none';
    const { tap } = (e.target as HTMLElement).dataset;
    if (tap) {
      this.tap = tap as BallKey;
      if (state !== 'volley') job = this.tap; // in yoga and for throwing you hold them
    } else if (this.game.onStage && state !== 'chess') job = 'none';
    else if (e.target === this.downButton) {
      const { down, back } = promptsFor(this.game);
      if (down) job = 'down';
      else if (back && this.downAge > tuning.touch.newButtonDelay) this.game.back();
    }
    else if (e.target === this.actionButton) {
      if (state === 'airborne') job = 'up';
      // A thumb that was on its way to the old button must not press the new one.
      else if (this.labelAge > tuning.touch.newButtonDelay) this.action = true;
    } else if (state === 'chess') job = 'none'; // see pointing.ts
    else if (this.roaming) job = 'swim';
    else job = e.clientX < window.innerWidth / 2 ? 'left' : 'right';
    this.fingers.set(e.pointerId, { job, startX: e.clientX, x: e.clientX, y: e.clientY, time: e.timeStamp });
  }

  private move(e: PointerEvent) {
    const finger = this.fingers.get(e.pointerId);
    if (!finger) return;
    finger.x = e.clientX;
    if (finger.job === 'swim') return;
    const quick = e.timeStamp - finger.time < tuning.touch.swipeTime * 1000;
    if (quick && finger.y - e.clientY > tuning.touch.swipeDistance) {
      finger.time = -Infinity; // one swipe, one action
      this.action = true;
    }
  }

  /** `playing` is false behind menus, where the layer must not catch anything. */
  update(playing: boolean) {
    const now = performance.now();
    this.labelAge += (now - this.seen) / 1000;
    this.downAge += (now - this.seen) / 1000;
    this.seen = now;
    const show = this.active && playing;
    this.layer.style.display = show ? 'block' : 'none';
    document.body.classList.toggle('touching', this.active);
    if (!show) return this.fingers.clear();
    const chess = this.game.state === 'chess';
    const onStage = this.game.onStage && !chess; // there you play with the pads
    this.pads.classList.toggle('on', onStage);
    this.pads.classList.toggle('three', this.game.state === 'throwing');
    const p = promptsFor(this.game);
    if (this.label(this.downButton, onStage ? '' : p.down || p.back)) this.downAge = 0;
    if (this.label(this.actionButton, chess ? '' : p.up || p.action)) this.labelAge = 0;
    this.actionButton.classList.toggle('dim', !p.actionReady);
    this.actionButton.classList.toggle('now', p.now || (this.game.state === 'walking' && !!p.action));
    this.label(this.leftHint, p.left);
    this.label(this.rightHint, p.right);
  }

  /** True if the text changed. */
  private label(el: HTMLElement, text: string) {
    if (el.textContent === text) return false;
    el.textContent = text;
    el.style.visibility = text ? 'visible' : 'hidden';
    return true;
  }
}
