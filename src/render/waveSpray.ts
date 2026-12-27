import { tuning } from '../tuning';
import { clamp, lerp, smoothstep } from '../utils/math';
import type { Cues } from '../game/cues';
import type { Player } from '../player/player';
import type { Sea } from '../wave/sea';
import { makeSlice, type Wave } from '../wave/wave';
import type { Particles } from './particles';

/** -1..1, most often near 0. */
const near = () => Math.random() + Math.random() - 1;

/**
 * The water that the waves throw into the air by themselves.
 *
 * Some of it is only there to look good. Some of it tells you something, so that
 * part listens to `cues`: feathers of spray over the place where the next wave will
 * break, a bead along the lip when you can jump, and the breath of a barrel as it shuts.
 */
export class WaveSpray {
  private owed = { feather: 0, crest: 0, landing: 0, front: 0, mist: 0, spit: 0, drip: 0, bead: 0 }; // fractions carried between frames
  private slice = makeSlice();

  constructor(
    private air: Particles,
    private sea: Sea,
    private player: Player,
    private cues: Cues,
  ) {}

  update(dt: number) {
    this.nextWave(dt);
    this.crest(dt);
    this.landing(dt);
    this.fronts(dt);
    if (this.sea.wave.tube > 0.2) this.barrel(dt);
  }

  /** How many are due now, at `rate` a second. */
  private due(what: keyof WaveSpray['owed'], rate: number, dt: number) {
    this.owed[what] += rate * dt;
    const n = Math.floor(this.owed[what]);
    this.owed[what] -= n;
    return n;
  }

  /** THE WAVE STARTS HERE: the wind tears spray off the top of the coming wave, right where it will break. */
  private nextWave(dt: number) {
    const { catch: signal, peakZ } = this.cues;
    const next = signal > 0.02 ? this.sea.incoming(this.player.u) : null;
    if (!next) return;
    const u = this.player.u - next.distance;
    for (let n = this.due('feather', tuning.spray.feather * signal * (0.35 + 0.65 * signal), dt); n > 0; n--) {
      const off = near();
      this.blowOff(next.wave, u, peakZ + off * lerp(8, 15, signal), (1 - Math.abs(off) * 0.6) * (0.6 + 0.4 * signal), 1.9);
    }
  }

  /** A little of the same off the wave you ride, just ahead of the breaking point, and a bead of it over your head when you can jump. */
  private crest(dt: number) {
    const { wave } = this.sea;
    const { player: p, cues } = this;
    for (let n = this.due('crest', tuning.spray.crest * wave.breaking * wave.amount, dt); n > 0; n--) {
      const s = Math.random() * 20 - 2;
      this.blowOff(wave, 0, wave.pocketZ + s, 0.75 - s * 0.025, 0.8);
    }
    for (let n = this.due('bead', tuning.spray.bead * cues.jump, dt); n > 0; n--) {
      const kind = n % 3 ? 'drops' : 'mist';
      const d = this.air.spawn(kind);
      d.x = 0.7 - Math.random() * 0.7;
      d.z = p.z + near() * 4.5 + 1.5;
      d.y = wave.height(Math.max(0, d.x), d.z) + 0.1;
      d.vx = -1.2 * Math.random();
      d.vy = 2.4 + Math.random() * 2.4;
      d.vz = p.speed * 0.6;
      d.size *= kind === 'mist' ? 0.6 : 0.8;
      if (kind === 'mist') d.thick = 1.7;
      d.gold = 0.8;
    }
  }

  private blowOff(wave: Wave, crestU: number, z: number, strength: number, size: number) {
    const top = wave.height(0, z);
    if (top < 1.2) return; // only what stands up tall
    const dice = Math.random();
    const kind = dice < 0.5 ? 'mist' : dice < 0.8 ? 'drops' : 'threads';
    const d = this.air.spawn(kind);
    d.x = crestU + 0.9 - Math.random() * 1.5;
    d.y = wave.height(Math.max(0, d.x - crestU), z) + 0.1;
    d.z = z;
    d.vx = -0.5 - Math.random() * 2.5;
    d.vy = (kind === 'mist' ? 2.5 + Math.random() * 4.5 : 4 + Math.random() * 5) * (0.5 + 0.5 * strength);
    d.vz = near() * 0.8;
    d.size *= size * (0.55 + 0.6 * strength);
    d.thick = strength * (kind === 'mist' ? 2.3 : 1.2);
    d.wind = 1.6;
    d.gold = 0.35 * strength;
  }

  /** The lip lands in front of the wave, and the water explodes. */
  private landing(dt: number) {
    const { wave } = this.sea;
    const { tube } = wave;
    const power = wave.breaking * wave.amount * (1 - smoothstep(0.5, 1, 1 - wave.amount));
    for (let n = this.due('landing', tuning.spray.lipLanding * (1 + tube) * power, dt); n > 0; n--) {
      const s = lerp(lerp(wave.lipStart * 0.35, tuning.barrel.fullReach + 1, tube), -9, Math.random()); // back from where it first touches down
      const z = wave.pocketZ + s;
      const u = wave.lipThrow * (lerp(0.9, 1.15, Math.random()) + 0.15 * this.cues.inside); // seen from in there it stays outside
      const dice = Math.random();
      const d = this.air.spawn(dice < 0.42 ? 'bursts' : dice < 0.55 ? 'mist' : dice < 0.75 ? 'threads' : 'drops');
      d.x = u;
      d.y = wave.height(u, z) + 0.15;
      d.z = z;
      d.vx = 1 + Math.random() * 3.5;
      d.vy = (2.5 + Math.random() * 5) * (0.7 + 0.45 * tube);
      d.vz = -1 + Math.random() * 4;
      d.size *= 1 + 0.35 * tube;
      d.wind = 0.4;
    }
  }

  /** White water keeps exploding along its front: a cloud jumps up here, then there. */
  private fronts(dt: number) {
    const { sea, player: p } = this;
    const sp = tuning.spray;
    const nearest = Math.round(p.u / tuning.sea.spacing);
    for (let k = nearest - 1; k <= nearest + 1; k++) {
      const wave = sea.at(k);
      if (!wave || wave.phase === 'swell') continue;
      for (let n = this.due('front', sp.front, dt); n > 0; n--) {
        const z = p.z + near() * sp.frontReach;
        const cut = wave.slice(z - wave.pocketZ, this.slice);
        if (cut.foam < 0.6 || cut.crest < 0.7) continue;
        const tall = clamp(cut.crest / 3.5, 0.2, 1.2);
        // Louder when it is coming for you.
        this.explode(wave, k * tuning.sea.spacing, z, tall * (1 + 0.5 * this.cues.dive), cut.width);
      }
    }
  }

  /** `tall`: about 1 for a big wall of white water, much less near the beach. */
  private explode(wave: Wave, crestU: number, z: number, tall: number, width: number) {
    const foot = Math.random() < 0.55; // the rest jumps off the top
    const at = foot ? width * lerp(0.22, 0.42, Math.random()) : width * 0.06;
    const y = wave.height(at, z);
    for (let i = 0; i < 7; i++) {
      const d = this.air.spawn(i < 2 && tall > 0.45 ? 'bursts' : i < 3 ? 'mist' : i < 5 ? 'threads' : 'drops'); // no big ones on little waves
      d.x = crestU + at + near() * 0.6;
      d.z = z + near() * 3 * tall;
      d.y = y - 0.25; // out of the foam, not on top of it
      d.vx = (foot ? 1.5 : -0.5) + Math.random() * 2.2;
      d.vy = (2 + Math.random() * 4) * tall;
      d.vz = near() * 1.6;
      d.size *= (0.35 + Math.random() * 0.75) * tall;
      d.wind = 0.5;
      if (i < 3) d.thick = 0.25 + 0.75 * smoothstep(0.35, 0.8, tall);
    }
  }

  /** Mist hanging in the mouth, water dripping from the roof, and its last breath. */
  private barrel(dt: number) {
    const { wave } = this.sea;
    const { player: p, cues } = this;
    const sp = tuning.spray;
    const width = wave.curtainU;

    for (let n = this.due('mist', sp.barrelMist * wave.tube, dt); n > 0; n--) {
      const d = this.air.spawn('mist');
      d.x = width * lerp(0.3, 0.75, Math.random());
      d.z = wave.pocketZ + lerp(2, wave.lipStart, Math.random());
      d.y = wave.height(d.x, d.z) + 0.3 + Math.random();
      d.vz = wave.peelSpeed + Math.random() * 3;
      d.thick = 0.5;
      d.light = 0.6;
      d.wind = 0;
    }

    // Out of time: the roof lets go...
    const late = Math.max(cues.closing, 1 - smoothstep(0.05, 0.4, cues.left)) * wave.tube;
    if (cues.inside > 0.1) {
      for (let n = this.due('drip', sp.drips * late, dt); n > 0; n--) {
        const d = this.air.spawn(n % 4 ? 'drops' : 'threads');
        d.x = width * lerp(0.3, 0.9, Math.random());
        d.z = p.z + lerp(-1, 11, Math.random());
        const roof = wave.roof(d.x, d.z);
        d.y = Number.isFinite(roof) ? roof - 0.2 : wave.height(0, d.z) * 0.9;
        d.vy = -1 - Math.random() * 2;
        d.vz = wave.peelSpeed;
        d.size *= 0.5;
        d.light = 0.7;
        d.wind = 0;
      }
    }
    // ...and all the air in there is blown out past you.
    for (let n = this.due('spit', sp.spit * cues.closing * wave.tube, dt); n > 0; n--) {
      const dice = Math.random();
      const kind = dice < 0.42 ? 'mist' : dice < 0.86 ? 'drops' : 'threads';
      const d = this.air.spawn(kind);
      d.x = width * lerp(0.15, 0.62, Math.random());
      if (kind === 'mist' && Math.abs(d.x - p.u) < 1.4) d.x = p.u + 1.5; // past you, not through you
      d.z = wave.pocketZ + lerp(-3, 5, Math.random());
      d.y = lerp(wave.height(d.x, d.z) + 0.4, wave.height(0, d.z) * 0.8, Math.random() * 0.8);
      d.vx = near();
      d.vy = Math.random() * 1.5;
      d.vz = wave.peelSpeed + sp.spitSpeed * (0.7 + 0.6 * Math.random());
      d.size *= 1.15;
      d.thick = 1.2;
      d.light = 0.85;
      d.wind = 0;
    }
  }
}
