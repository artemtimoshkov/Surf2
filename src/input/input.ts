/** True while the user is typing a number into the tuning panel. */
export const isTyping = (e: Event) => e.target instanceof HTMLInputElement;

/** Keyboard state. Milestone 1 only needs carving; touch arrives in milestone 4. */
export class Input {
  private held = new Set<string>();

  constructor() {
    // `capture` lets us see keys before the tuning panel, which would otherwise
    // swallow them whenever it has focus.
    window.addEventListener(
      'keydown',
      (e) => {
        if (isTyping(e)) return;
        if (e.code.startsWith('Arrow')) e.preventDefault(); // no page scrolling
        this.held.add(e.code);
      },
      { capture: true },
    );
    window.addEventListener('keyup', (e) => this.held.delete(e.code), { capture: true });
    // Losing focus means we never see the keyup, so let go of everything.
    window.addEventListener('blur', () => this.held.clear());
  }

  /** -1 = carve left, +1 = carve right, 0 = neither or both. */
  get carve(): number {
    const left = this.held.has('KeyA') || this.held.has('ArrowLeft');
    const right = this.held.has('KeyD') || this.held.has('ArrowRight');
    return (right ? 1 : 0) - (left ? 1 : 0);
  }
}
