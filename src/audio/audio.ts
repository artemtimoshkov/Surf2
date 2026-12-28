import type { Game, Sound } from '../game/game';
import { tuning } from '../tuning';
import { clamp, lerp } from '../utils/math';
import { load, save } from '../utils/storage';

/** A happy scale: any two of these sound fine together. */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];
const note = (step: number) => 392 * Math.pow(2, SCALE[clamp(step, 0, SCALE.length - 1)] / 12);

/**
 * Every sound is made from scratch out of two things: a wobbling tone (an
 * oscillator) and filtered noise. No audio files.
 *
 *   ocean, roar, hiss, whoosh  -> endless noise, we only move volume and filter
 *   everything in `play`       -> short one-offs
 *
 * It all runs through `muffle`, a filter that closes when you are in a barrel.
 * After a Magic Shake everything also goes through an echo whose length keeps
 * changing, which bends the pitch, and a slow chord hums along: see `drift`.
 * Browsers only allow sound after a click or key, so nothing exists until `unlock`.
 */
export class GameAudio {
  muted = load('muted', 0) === 1;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private muffle!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private ocean!: Loop;
  private roar!: Loop;
  private hiss!: Loop;
  private whoosh!: Loop;
  private lastTurn = 0;
  private echo!: { gain: AudioParam; time: AudioParam };
  private hum!: { gain: AudioParam; voices: AudioParam[] };

  constructor(private game: Game) {}

  /** Call from a real click or key press. Safe to call again and again. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !this.paused) void this.ctx.resume().catch(() => {});
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : tuning.audio.master;
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = tuning.audio.openHz;
    const limiter = ctx.createDynamicsCompressor(); // stops pile-ups from crackling
    this.muffle.connect(limiter).connect(this.master).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.makeDrift(ctx, limiter);
    this.ocean = this.loop('lowpass', 420, 0.6);
    this.roar = this.loop('lowpass', 900, 0.5);
    this.hiss = this.loop('highpass', 3200, 0.7);
    this.whoosh = this.loop('bandpass', 900, 1.4);
  }

  private paused = false;
  pause(paused: boolean) {
    this.paused = paused;
    if (paused) void this.ctx?.suspend().catch(() => {});
    else void this.ctx?.resume().catch(() => {});
  }

  toggleMute() {
    this.muted = !this.muted;
    save('muted', this.muted ? 1 : 0);
    if (this.ctx) this.glide(this.master.gain, this.muted ? 0 : tuning.audio.master);
  }

  /** Every frame: steer the endless sounds, then play whatever just happened. */
  update(dt: number, time: number, underwater: boolean) {
    const { game } = this;
    const { player: p, wave, sounds } = game;
    const queue = sounds.splice(0);
    if (!this.ctx || dt <= 0) return;
    const a = tuning.audio;
    const playing = game.mode === 'playing';
    const quiet = playing ? 1 : a.menuVolume;
    const riding = game.state === 'riding';

    // Two slow, unrelated swells make the wash feel endless.
    const wash = 0.65 + 0.2 * Math.sin(time * 0.55) + 0.15 * Math.sin(time * 0.23 + 1);
    this.glide(this.ocean.gain, a.ocean * wash);
    const near = wave.breaking * wave.amount * (1 - clamp(p.ahead / 40, 0, 0.85)) * (1 + wave.tube) * (1 - clamp((Math.abs(p.u) - 12) / 60, 0, 1));
    this.glide(this.roar.gain, a.roar * near * quiet);
    this.glide(this.roar.filter.frequency, lerp(500, 1500, clamp(p.foam + (p.inBarrel ? 0.5 : 0), 0, 1)));
    const fast = p.speed / tuning.speed.max;
    const spray = riding ? p.carve * p.carve * 0.9 + fast * 0.15 + (p.stalling ? 0.35 : 0) : 0;
    this.glide(this.hiss.gain, a.hiss * spray * quiet);

    // Wind in the air, rising with how fast you rotate.
    const turned = p.spin + p.flip;
    const rate = p.airborne ? Math.min(1, Math.abs(turned - this.lastTurn) / dt / tuning.air.spinRate) : 0;
    this.lastTurn = turned;
    this.glide(this.whoosh.gain, p.airborne ? a.whoosh * (0.15 + rate) * quiet : 0);
    this.glide(this.whoosh.filter.frequency, 500 + 1400 * rate);

    this.glide(this.muffle.frequency, playing && (p.inBarrel || underwater) ? a.muffledHz : a.openHz);

    this.drift(game.trip.level * tuning.trip.sound, game.trip.time);

    if (!playing) return; // the demo surfs in silence
    const big = queue.includes('bigScore');
    for (const s of new Set(queue)) if (!(big && s === 'score')) this.play(s);
  }

  private play(sound: Sound) {
    const m = this.game.score.multiplier; // chimes climb as the combo grows
    switch (sound) {
      case 'popup': this.tone('sine', 190, 55, 0.2, 0.9); return this.burst(0.2, 1600, 500, 0.35);
      case 'launch': return this.burst(0.4, 500, 2600, 0.5);
      case 'land': this.tone('sine', 150, 45, 0.22, 0.9); return this.burst(0.35, 2400, 500, 0.55);
      case 'sketchy': this.boing(150, 0.45, 0.45); return this.burst(0.4, 1500, 350, 0.55);
      case 'score': return this.chime(m, 1);
      case 'bigScore': return this.chime(m, 3);
      case 'bank': return this.chime(3, 5);
      case 'missed': this.tone('triangle', 260, 240, 0.22, 0.4); return this.tone('triangle', 205, 150, 0.5, 0.4, 0.22);
      case 'barrel': // a deep rumble rising up, then a shimmer
        this.tone('sine', 50, 130, 1.5, 0.9);
        this.burst(1.6, 200, 1400, 0.7);
        return this.chime(6, 4);
      case 'wipeout': // slide whistle on the way down, splash, boing
        this.tone('sine', 1500, 260, 0.8, 0.4, 0.05, 9);
        this.burst(0.7, 2600, 260, 0.95, 0.75);
        return this.boing(120, 0.6, 0.5, 0.9);
      case 'dive': this.tone('sine', 320, 90, 0.5, 0.5, 0.08, 14); return this.burst(0.45, 1500, 250, 0.7);
      case 'surface': this.tone('sine', 110, 330, 0.3, 0.35, 0, 12); return this.burst(0.3, 500, 2000, 0.4, 0.15);
      case 'bump': this.boing(170, 0.35, 0.5); this.tone('triangle', 330, 150, 0.22, 0.45, 0.03); return this.burst(0.25, 1400, 400, 0.5);
      case 'slurp': // up the straw, then the gurgle at the bottom
        for (let i = 0; i < 5; i++) this.tone('sine', 240 + i * 40, 420 + i * 60, 0.3, 0.3, 0.35 + i * 0.3, 24);
        this.burst(1.5, 500, 1500, 0.35, 0.35);
        return this.burst(0.4, 1700, 300, 0.6, 1.9);
      case 'woah': // up, and up
        this.tone('sine', 180, 900, 1.8, 0.35, 0, 5);
        this.tone('triangle', 270, 1350, 1.8, 0.15, 0.15, 6);
        return this.chime(2, 6);
      case 'dolphins': // "eh-eh-eh-eeek!"
        for (let i = 0; i < 4; i++) this.tone('sine', 1500 + i * 180, 2500 + i * 260, 0.09, 0.1, i * 0.12);
        this.tone('sine', 1700, 3300, 0.32, 0.1, 0.52, 26);
        return this.tone('sine', 3100, 1900, 0.25, 0.08, 0.86, 26);
      case 'bowl': // a singing bowl: two notes so close together that they throb
        this.tone('sine', 262, 262, 3.2, 0.3);
        this.tone('sine', 264.5, 264.5, 3.2, 0.3);
        return this.tone('sine', 707, 705, 1.8, 0.08);
      case 'calm': return this.chime(3, 3);
      case 'plop': this.boing(150, 0.35, 0.45); return this.burst(0.2, 800, 250, 0.4);
      case 'namaste': this.tone('sine', 196, 196, 4, 0.35); this.tone('sine', 294.5, 294, 3.6, 0.25, 0.25); return this.chime(4, 6);
      case 'ball': { // "pock", a little higher as it gets faster
        const f = 210 + 130 * this.game.ball.heat;
        this.tone('sine', f * 1.5, f, 0.13, 0.75);
        return this.burst(0.05, 1500, 700, 0.3);
      }
      case 'smash': this.tone('sine', 520, 170, 0.18, 0.9); this.burst(0.12, 2600, 700, 0.55); return this.chime(6, 2);
      case 'thud': this.tone('sine', 170, 90, 0.14, 0.5); return this.burst(0.12, 700, 250, 0.3);
      case 'throw': return this.burst(0.22, 500, 1500, 0.2);
      case 'clack': this.tone('triangle', 1250, 1050, 0.07, 0.35); return this.tone('sine', 2100, 1900, 0.12, 0.12);
      case 'ringOn': this.tone('triangle', 620, 560, 0.09, 0.4); return this.chime(4, 2);
      case 'chessPick': return this.tone('triangle', 900, 700, 0.05, 0.14);
      case 'chessPut': this.tone('sine', 330, 210, 0.09, 0.5); this.tone('triangle', 1150, 900, 0.04, 0.2); return this.burst(0.05, 1800, 600, 0.25); // wood on wood
      case 'chessWrong': this.tone('triangle', 190, 150, 0.22, 0.4, 0.05, 6); return this.tone('triangle', 165, 125, 0.32, 0.4, 0.36, 6); // "mm-mm"
      case 'ballOut': return this.boing(140, 0.5, 0.5);
      case 'ballWon': return this.chime(4, 8);
      case 'step': return this.burst(0.07, 900, 300, 0.16);
      case 'wetStep': return this.burst(0.16, 1300, 500, 0.28);
      case 'ashore': this.tone('sine', 150, 330, 0.16, 0.3); return this.burst(0.3, 1800, 600, 0.35);
      case 'washed': this.boing(110, 0.5, 0.35, 0.3); return this.burst(1.2, 2200, 220, 0.95);
      case 'start': return this.tone('sine', 420, 1500, 0.4, 0.35, 0, 7);
    }
  }

  // ------------------------------------------------------- after a Magic Shake

  private makeDrift(ctx: AudioContext, out: AudioNode) {
    // The echo: what comes out goes back in, a little softer.
    const delay = ctx.createDelay(1.5);
    delay.delayTime.value = 0.35;
    const again = ctx.createGain();
    again.gain.value = 0.55;
    const echo = ctx.createGain();
    echo.gain.value = 0;
    this.muffle.connect(delay);
    delay.connect(again).connect(delay);
    delay.connect(echo).connect(out);
    this.echo = { gain: echo.gain, time: delay.delayTime };

    // The hum: four soft voices, each swelling at its own pace.
    const all = ctx.createGain();
    all.gain.value = 0;
    all.connect(out);
    const voices = [110, 164.8, 220, 277.2].map((hz, i) => {
      const osc = ctx.createOscillator();
      osc.type = i < 2 ? 'triangle' : 'sine';
      osc.frequency.value = hz;
      const g = ctx.createGain();
      osc.connect(g).connect(all);
      osc.start();
      return { gain: g.gain, detune: osc.detune };
    });
    this.hum = { gain: all.gain, voices: voices.flatMap((v) => [v.gain, v.detune]) };
  }

  private drift(level: number, time: number) {
    const a = tuning.audio;
    this.glide(this.echo.gain, a.echo * level);
    this.glide(this.echo.time, 0.35 + 0.05 * Math.sin(time * 0.8) * level);
    this.glide(this.hum.gain, a.hum * level);
    if (level <= 0) return;
    this.hum.voices.forEach((param, i) => {
      const voice = i >> 1;
      if (i % 2) this.glide(param, 35 * Math.sin(time * (0.5 + voice * 0.13) + voice)); // out of tune, in cents
      else this.glide(param, 0.25 + 0.2 * Math.sin(time * (0.31 + voice * 0.11) + voice * 2));
    });
  }

  // ------------------------------------------------------- building blocks

  /** A tone that slides from one pitch to another. `vibrato` is wobbles per second. */
  private tone(type: OscillatorType, from: number, to: number, length: number, volume: number, delay = 0, vibrato = 0) {
    const ctx = this.ctx!;
    const at = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length);
    if (vibrato) this.wobble(osc, vibrato, from * 0.03, at, length);
    osc.connect(this.envelope(volume, length, at));
    osc.start(at);
    osc.stop(at + length + 0.05);
  }

  /** A springy "boing": the pitch wobbles fast, and the wobble slows down. */
  private boing(pitch: number, length: number, volume: number, delay = 0) {
    const ctx = this.ctx!;
    const at = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch * 1.5, at);
    osc.frequency.exponentialRampToValueAtTime(pitch, at + length);
    this.wobble(osc, 22, pitch * 0.45, at, length);
    osc.connect(this.envelope(volume, length, at));
    osc.start(at);
    osc.stop(at + length + 0.05);
  }

  private wobble(osc: OscillatorNode, rate: number, depth: number, at: number, length: number) {
    const lfo = this.ctx!.createOscillator();
    const amount = this.ctx!.createGain();
    lfo.frequency.setValueAtTime(rate, at);
    amount.gain.setValueAtTime(depth, at);
    amount.gain.linearRampToValueAtTime(depth * 0.2, at + length);
    lfo.connect(amount).connect(osc.frequency);
    lfo.start(at);
    lfo.stop(at + length + 0.05);
  }

  /** A puff of filtered noise: splashes and swishes. */
  private burst(length: number, from: number, to: number, volume: number, delay = 0) {
    const ctx = this.ctx!;
    const at = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + length);
    src.connect(filter).connect(this.envelope(volume, length, at));
    src.start(at, Math.random() * 2);
    src.stop(at + length + 0.05);
  }

  /** `count` bells going up the scale from `step`. */
  private chime(step: number, count: number) {
    for (let i = 0; i < count; i++) {
      const f = note(step + i);
      this.tone('triangle', f, f, 0.32, 0.4, i * 0.075);
      this.tone('sine', f * 2, f * 2, 0.18, 0.15, i * 0.075);
    }
  }

  /** Quick fade in, smooth fade out, so nothing clicks. */
  private envelope(volume: number, length: number, at: number) {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(volume * tuning.audio.effects, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    g.connect(this.muffle);
    return g;
  }

  private loop(type: BiquadFilterType, hz: number, q: number): Loop {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(filter).connect(g).connect(this.muffle);
    src.start(0, Math.random() * 2);
    return { gain: g.gain, filter };
  }

  private glide(param: AudioParam, value: number) {
    param.setTargetAtTime(value, this.ctx!.currentTime, 0.06);
  }
}

interface Loop { gain: AudioParam; filter: BiquadFilterNode }
