/** True while the user is typing a number into the tuning panel. */
export const isTyping = (e: Event) => e.target instanceof HTMLInputElement;

/** Keyboard state. Touch arrives in milestone 4. */
export class Input {
  private held = new Set<string>();
  private spaceQueued = false;
  private strokes = 0; // taps of W not yet used

  constructor() {
    // `capture` lets us see keys before the tuning panel, which would otherwise
    // swallow them whenever it has focus.
    window.addEventListener(
      'keydown',
      (e) => {
        if (isTyping(e)) return;
        if (e.code.startsWith('Arrow')) e.preventDefault(); // no page scrolling
        if (e.code === 'Space') {
          e.preventDefault(); // no scrolling, no re-clicking a focused panel button
          if (!e.repeat) this.spaceQueued = true;
        }
        if (!e.repeat && (e.code === 'KeyW' || e.code === 'ArrowUp')) this.strokes++;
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

  get up(): boolean {
    return this.held.has('KeyW') || this.held.has('ArrowUp');
  }

  get down(): boolean {
    return this.held.has('KeyS') || this.held.has('ArrowDown');
  }

  /** True once per press of Space. Reading it clears it. */
  takeAction(): boolean {
    const pressed = this.spaceQueued;
    this.spaceQueued = false;
    return pressed;
  }

  /** How many times W went down since last asked. Counting presses means none get lost between frames. */
  takeStrokes(): number {
    const taps = this.strokes;
    this.strokes = 0;
    return taps;
  }

  /** -1 = carve left, +1 = carve right, 0 = neither or both. */
  get carve(): number {
    const left = this.held.has('KeyA') || this.held.has('ArrowLeft');
    const right = this.held.has('KeyD') || this.held.has('ArrowRight');
    return (right ? 1 : 0) - (left ? 1 : 0);
  }
}
