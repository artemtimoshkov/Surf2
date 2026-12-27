import { tuning } from '../tuning';
import { load, save } from '../utils/storage';

/**
 * Click and drag to look around. This only counts how far you dragged, in
 * radians: the camera does the rest. Fingers steer instead, see touch.ts.
 */
export class Look {
  /** Is the button down right now? */
  held = false;
  /** Setting: the camera moves with your hand, instead of the world. */
  reversed = load('reverseCamera', 0) === 1;
  private yaw = 0;
  private pitch = 0;

  constructor(canvas: HTMLElement) {
    canvas.style.cursor = 'grab';
    const release = () => {
      this.held = false;
      canvas.style.cursor = 'grab';
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      this.held = true;
      canvas.setPointerCapture(e.pointerId); // keep following outside the window
      canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.held) return;
      this.yaw -= e.movementX * tuning.look.speed; // the world follows your hand
      this.pitch += e.movementY * tuning.look.speed;
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(end, release);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault()); // dragging with the right button works too
    window.addEventListener('blur', release);
  }

  reverse() {
    this.reversed = !this.reversed;
    save('reverseCamera', this.reversed ? 1 : 0);
  }

  /** How far the mouse has dragged since last asked. */
  take() {
    const way = this.reversed ? -1 : 1;
    const yaw = this.yaw * way;
    const pitch = this.pitch * way;
    this.yaw = this.pitch = 0;
    return { yaw, pitch };
  }
}
