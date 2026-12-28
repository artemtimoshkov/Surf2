import { tuning } from '../tuning';

/**
 * Keeps the game smooth on slow graphics chips by drawing fewer pixels, and sharp whenever it can.
 *
 * Every second or two it looks at the frame rate:
 *
 *   slow, twice in a row  -> one step blurrier. The further from smooth, the bigger the step.
 *   smooth for a while    -> try one step sharper. Too slow again? Then back, and wait twice
 *                            as long before the next try.
 *
 * So one hiccup (a loading tab, a busy computer) changes nothing, and a slow minute does not leave
 * the picture blurry for ever.
 *
 * If even the lowest resolution did not help, pixels were never the problem (some phones cap everything
 * at 30 fps to save battery), so we put the full resolution back and leave it alone.
 */
export class Quality {
  /** 1 = full resolution, 0.5 = half as many pixels each way. */
  scale = 1;
  private frames: number[] = []; // how long each one took, seconds
  private elapsed = 0;
  private skip: number = tuning.quality.settle; // seconds to ignore: loading, or a change that just happened
  private slow = 0; // slow looks in a row
  private smooth = 0; // seconds without a slow look
  private patience: number = tuning.quality.retry; // so many smooth seconds until we try to be sharper
  private trying = false; // the last change was such a try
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
    this.frames.push(realDt);
    this.elapsed += realDt;
    if (this.elapsed < q.window) return;

    // The frame in the middle, not the average: a single long one says nothing about the others.
    const fps = 1 / this.frames.sort((a, b) => a - b)[this.frames.length >> 1];
    const seconds = this.elapsed;
    this.frames.length = this.elapsed = 0;
    if (fps < q.lowFps) this.tooSlow(fps);
    else this.fine(seconds);
  }

  private tooSlow(fps: number) {
    const q = tuning.quality;
    this.smooth = 0;
    if (++this.slow < 2) return;
    if (this.trying) this.patience *= 2; // that was too sharp for this machine
    this.trying = false;
    if (this.scale === 1) this.fpsAtFull = fps;
    if (this.scale > this.lowest) {
      // Half the frame rate means twice too many pixels, and pixels are width times height.
      this.change(Math.max(this.lowest, this.scale * Math.min(q.step, Math.sqrt(fps / 60))));
    } else if (fps < this.fpsAtFull * q.worthIt) {
      this.done = true;
      this.change(1);
    }
  }

  private fine(seconds: number) {
    this.slow = 0;
    this.smooth += seconds;
    if (this.scale === 1 || this.smooth < this.patience) return;
    this.trying = true;
    this.change(Math.min(1, this.scale / tuning.quality.step));
  }

  /** Never blurrier than this. A screen with few pixels has none to spare. */
  private get lowest() {
    const q = tuning.quality;
    const full = Math.min(window.devicePixelRatio, q.maxPixelRatio);
    return Math.min(1, Math.max(q.minScale, q.minPixelRatio / full));
  }

  /** Something heavy begins: remember what was right until now. */
  remember() {
    this.before = this.scale;
  }

  /** Something heavy is over: go back to how it was before, and judge again. */
  again() {
    this.done = false;
    this.frames.length = this.elapsed = 0;
    if (this.scale < this.before) this.change(this.before);
  }

  private change(scale: number) {
    this.scale = scale;
    this.slow = this.smooth = 0;
    this.skip = tuning.quality.settle;
    this.apply(scale);
  }
}
