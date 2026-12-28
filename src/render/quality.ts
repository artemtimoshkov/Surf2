import { tuning } from '../tuning';

/**
 * Keeps the game smooth on slow graphics chips by drawing fewer pixels.
 *
 * It watches the frame rate. Too low? Draw at a lower resolution and look again. The further
 * it is from smooth, the bigger the step, so a slow phone is not left stuttering for long.
 * If even the lowest resolution did not help, pixels were never the problem
 * (some phones cap everything at 30 fps to save battery), so we put the full
 * resolution back and leave it alone.
 */
export class Quality {
  /** 1 = full resolution, 0.5 = half as many pixels each way. */
  scale = 1;
  private frames = 0;
  private elapsed = 0;
  private skip: number = tuning.quality.settle; // seconds to ignore: loading, or a change that just happened
  private fpsAtFull = 0;
  private before = 1; // the scale that was right before something heavy began
  private done = false;

  constructor(private apply: (scale: number) => void) {}

  /** `realDt` is the true time since the last frame. */
  update(realDt: number) {
    const q = tuning.quality;
    if (this.done || realDt > 0.5) return; // a gap that long means the tab was asleep
    if (this.skip > 0) {
      this.skip -= realDt;
      return;
    }
    this.frames++;
    this.elapsed += realDt;
    if (this.elapsed < q.window) return;

    const fps = this.frames / this.elapsed;
    this.frames = this.elapsed = 0;
    if (fps >= q.lowFps) return;

    if (this.scale === 1) this.fpsAtFull = fps;
    if (this.scale > q.minScale) {
      // Half the frame rate means twice too many pixels, and pixels are width times height.
      this.change(Math.max(q.minScale, this.scale * Math.min(q.step, Math.sqrt(fps / 60))));
    } else {
      this.done = true;
      if (fps < this.fpsAtFull * q.worthIt) this.change(1);
    }
  }

  /** Something heavy begins: remember what was right until now. */
  remember() {
    this.before = this.scale;
  }

  /** Something heavy is over: go back to how it was before, and judge again. */
  again() {
    this.done = false;
    this.frames = this.elapsed = 0;
    if (this.scale < this.before) this.change(this.before);
  }

  private change(scale: number) {
    this.scale = scale;
    this.skip = tuning.quality.settle;
    this.apply(scale);
  }
}
