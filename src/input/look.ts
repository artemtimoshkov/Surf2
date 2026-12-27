import { tuning } from '../tuning';
import { load, save } from '../utils/storage';

/**
 * Click and drag to look around. This only counts how far you dragged, in
 * radians: the camera does the rest. Fingers steer instead, see touch.ts.
 */
export class Look {
  /** Is the button down right now? */
  held = false;
  /** Settings: the camera moves with your hand, instead of the world. X = sideways, Y = up and down. */
  reverseX = load('reverseX', 0) === 1;
  reverseY = load('reverseY', 0) === 1;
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

  toggle(axis: 'reverseX' | 'reverseY') {
    this[axis] = !this[axis];
    save(axis, this[axis] ? 1 : 0);
  }

  /** How far the mouse has dragged since last asked. */
  take() {
    const yaw = this.reverseX ? -this.yaw : this.yaw;
    const pitch = this.reverseY ? -this.pitch : this.pitch;
    this.yaw = this.pitch = 0;
    return { yaw, pitch };
  }
}
