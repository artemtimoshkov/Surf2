import type { BallKey } from '../game/beachBall';
import type { Touch } from './touch';

const DIRECTIONS: Record<string, BallKey> = { KeyW: 'up', ArrowUp: 'up', KeyA: 'left', ArrowLeft: 'left', KeyS: 'down', ArrowDown: 'down', KeyD: 'right', ArrowRight: 'right' };

/** True while the user is typing a number into the tuning panel. */
export const isTyping = (e: Event) => e.target instanceof HTMLInputElement;

/** Everything the player is pressing, from keyboard and touch together. */
export class Input {
  private held = new Set<string>();
  private spaceQueued = false;
  private useQueued = false;
  private tapQueued: BallKey | null = null;
  private shortcuts = new Map<string, () => void>();

  constructor(private touch: Touch) {
    // `capture` lets us see keys before the tuning panel, which would otherwise
    // swallow them whenever it has focus.
    window.addEventListener(
      'keydown',
      (e) => {
        if (isTyping(e) || e.metaKey || e.ctrlKey) return; // leave Ctrl+R and friends to the browser
        if (e.code.startsWith('Arrow')) e.preventDefault(); // no page scrolling
        if (e.code === 'Space') {
          e.preventDefault(); // no scrolling, no re-clicking a focused button
          if (!e.repeat) this.spaceQueued = true;
        }
        if (e.code === 'KeyE' && !e.repeat) this.useQueued = true;
        if (e.code in DIRECTIONS && !e.repeat) this.tapQueued = DIRECTIONS[e.code];
        if (!e.repeat) this.shortcuts.get(e.code)?.();
        this.held.add(e.code);
      },
      { capture: true },
    );
    window.addEventListener(
      'keyup',
      (e) => {
        if (e.code === 'Space' && !isTyping(e)) e.preventDefault();
        this.held.delete(e.code);
      },
      { capture: true },
    );
    // Losing focus means we never see the keyup, so let go of everything.
    window.addEventListener('blur', () => this.held.clear());
  }

  /** Run something once each time a key goes down: pause, mute, restart... */
  onKey(codes: string[], run: () => void) {
    for (const code of codes) this.shortcuts.set(code, run);
  }

  /** Forget presses made on a menu, so they do not leak into the game. */
  flush() {
    this.takeAction();
    this.takeUse();
    this.takeTap();
  }

  get up(): boolean {
    return this.held.has('KeyW') || this.held.has('ArrowUp') || this.touch.up;
  }

  get down(): boolean {
    return this.held.has('KeyS') || this.held.has('ArrowDown') || this.touch.down;
  }

  /** True once per press of Space. Reading it clears it. */
  takeAction(): boolean {
    const pressed = this.spaceQueued || this.touch.action;
    this.spaceQueued = this.touch.action = false;
    return pressed;
  }

  /** The same for E. */
  takeUse(): boolean {
    const pressed = this.useQueued;
    this.useQueued = false;
    return pressed;
  }

  /** The direction that was pressed last, once per press. Left is left on the screen. */
  takeTap(): BallKey | null {
    const tap = this.tapQueued ?? this.touch.tap;
    this.tapQueued = this.touch.tap = null;
    return tap;
  }

  /** -1 = carve left, +1 = carve right, 0 = neither or both. */
  get carve(): number {
    const left = this.held.has('KeyA') || this.held.has('ArrowLeft');
    const right = this.held.has('KeyD') || this.held.has('ArrowRight');
    return (right ? 1 : 0) - (left ? 1 : 0) || this.touch.steer;
  }
}
