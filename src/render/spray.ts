import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp } from '../utils/math';
import type { Cues } from '../game/cues';
import type { Player } from '../player/player';
import type { Sea } from '../wave/sea';
import { Curtains } from './curtains';
import type { Daylight } from './daylight';
import { Particles } from './particles';
import { lightWater } from './waterLight';
import { WaveSpray } from './waveSpray';

/** -1..1 */
const any = () => Math.random() * 2 - 1;

/**
 * The water you throw up: from the rail in a turn, off the lip, from your hands when you
 * paddle, and when you fall in. What the waves throw up by themselves is in waveSpray.ts.
 */
export class Spray {
  readonly group = new THREE.Group();
  private air: Particles;
  private curtains = new Curtains();
  private waves: WaveSpray;
  private owed = { board: 0, lip: 0, hand: 0 }; // fractions of a puff carried between frames
  private stroke = 0;
  private hand = new THREE.Vector3();

  constructor(
    private sea: Sea,
    private player: Player,
    cues: Cues,
    /** The middle of your right hand in the scene. */
    private yourPalm: (out: THREE.Vector3) => THREE.Vector3,
  ) {
    this.air = new Particles(sea);
    this.waves = new WaveSpray(this.air, sea, player, cues);
    this.group.add(this.curtains.mesh, this.air.mesh);
  }

  /** The scene moved over by `dx`: another wave is now the reference. */
  shift(dx: number) {
    this.air.shift(dx);
    this.curtains.shift(dx);
  }

  /** We are somewhere else all of a sudden: nothing in the air comes along. */
  reset() {
    this.air.reset();
    this.curtains.reset();
  }

  setLight(sky: Daylight) {
    lightWater(sky);
  }

  update(dt: number, riding: boolean, swimming: boolean) {
    this.curtains.update(dt, this.player.z);
    if (riding) this.fromBoard(dt);
    if (riding && this.player.inBarrel) this.fromTrailingHand(dt);
    if (swimming) this.fromHands(dt);
    for (const s of this.player.splashes) this.splash(s.u, s.z, s.size);
    this.player.splashes.length = 0;
    this.waves.update(dt);
    this.air.update(dt, this.player.z);
  }

  private fromBoard(dt: number) {
    const sp = tuning.spray;
    const p = this.player;
    const fast = p.speed / tuning.speed.max;
    const boost = 1 + p.pocket * sp.pocketBoost;
    const light = p.inBarrel ? 0.45 : 1;
    const wind = p.inBarrel ? 0 : 1;
    const gold = p.pocket * (0.3 + 0.7 * p.carve);

    const fwdX = -Math.sin(p.heading);
    const fwdZ = Math.cos(p.heading);
    // Water is flung to the OUTSIDE of the turn. Turning right (+) throws it left.
    const side = Math.sign(p.steer) || 1;
    const outX = fwdZ * side;
    const outZ = -fwdX * side;
    // The rail bites from the middle of the board back to the tail.
    const railX = p.u + outX * 0.28 - fwdX * 0.55;
    const railZ = p.z + outZ * 0.28 - fwdZ * 0.55;
    const y = this.sea.surface(railX, railZ);

    // 1. A fan of fine drops, with a bit of white water at its foot.
    this.owed.board += ((sp.carveRate * p.carve * p.carve + sp.cruiseRate * fast) * boost + (p.stalling ? sp.stallRate * fast : 0)) * dt;
    for (; this.owed.board >= 1; this.owed.board--) {
      const dice = Math.random();
      const kind = dice < 0.8 ? 'drops' : 'bursts';
      const throwing = 0.3 + 0.8 * Math.random();
      const out = sp.fan * (0.15 + p.carve) * throwing;
      const back = -Math.random() * 0.9;
      const d = this.air.spawn(kind);
      d.x = railX + fwdX * back + any() * 0.12;
      d.y = y + 0.08;
      d.z = railZ + fwdZ * back + any() * 0.12;
      d.vx = fwdX * p.speed * sp.inherit + outX * out + any() * 0.7;
      d.vy = sp.lift * (0.22 + p.carve * 0.95) * throwing;
      d.vz = fwdZ * p.speed * sp.inherit + outZ * out + any() * 0.7;
      d.size *= 0.45 + 0.55 * p.carve;
      if (kind === 'bursts') {
        d.size *= 0.45;
        d.vy *= 0.5;
        d.life *= 0.6;
      }
      d.light = light;
      d.wind = wind;
      d.gold = gold;
    }

    // 2. Smacking the lip sends it up over the back of the wave.
    this.owed.lip += sp.lipHitRate * p.lipHit * dt;
    for (; this.owed.lip >= 1; this.owed.lip--) {
      const dice = Math.random();
      const d = this.air.spawn(dice < 0.55 ? 'drops' : dice < 0.75 ? 'threads' : dice < 0.93 ? 'bursts' : 'mist');
      d.x = p.u - Math.random() * 0.5;
      d.y = y + 0.15;
      d.z = p.z + any() * 0.6;
      d.vx = -1.5 - Math.random() * 3;
      d.vy = sp.lift * (0.5 + Math.random() * 0.75);
      d.vz = p.speed * sp.inherit + any() * 2.5;
      d.size *= 0.7;
      d.gold = p.pocket;
    }
  }

  /** In the barrel you drag a hand through the wall: it cuts the water open and throws up a small fan. */
  private fromTrailingHand(dt: number) {
    const p = this.player;
    const { x, y, z } = this.yourPalm(this.hand);
    if (y - this.sea.surface(x, z) > 0.3) return; // not in the water
    this.owed.hand += tuning.spray.handRate * (p.speed / tuning.speed.max) * dt;
    const fwdX = -Math.sin(p.heading);
    const fwdZ = Math.cos(p.heading);
    for (; this.owed.hand >= 1; this.owed.hand--) {
      const dice = Math.random();
      const d = this.air.spawn(dice < 0.8 ? 'drops' : 'threads');
      const throwing = 0.3 + 0.7 * Math.random();
      d.x = x + any() * 0.08;
      d.y = y + 0.02;
      d.z = z + any() * 0.08;
      // Along with you, but slower, so it stays behind. And off the wall, towards the open side.
      d.vx = fwdX * p.speed * 0.55 + 1.5 * throwing + any() * 0.4;
      d.vy = 2.6 * throwing;
      d.vz = fwdZ * p.speed * 0.55 + any() * 0.6;
      d.size *= 0.5;
      d.life *= 0.7;
      d.light = 0.75;
      d.wind = 0;
    }
  }

  /** Your hands dip in on either side in turn. */
  private fromHands(dt: number) {
    const p = this.player;
    if (p.isUnder) return;
    const before = Math.floor(this.stroke / Math.PI);
    this.stroke += p.effort * dt * tuning.pose.strokeRate; // the same beat as the arms, see surfer.ts
    const beat = Math.floor(this.stroke / Math.PI);
    if (beat === before || p.effort < 0.25) return;
    const side = beat % 2 ? 1 : -1;
    const fwdX = -Math.sin(p.heading);
    const fwdZ = Math.cos(p.heading);
    const x = p.u + fwdZ * 0.5 * side + fwdX * 0.75;
    const z = p.z - fwdX * 0.5 * side + fwdZ * 0.75;
    const y = this.sea.surface(x, z);
    for (let i = 0; i < 4; i++) {
      const d = this.air.spawn(i ? 'drops' : 'threads');
      d.x = x + any() * 0.1;
      d.y = y + 0.05;
      d.z = z + any() * 0.1;
      d.vx = -fwdX * (0.4 + Math.random()) + fwdZ * side * Math.random();
      d.vy = 1.1 + Math.random() * 1.4;
      d.vz = -fwdZ * (0.4 + Math.random()) - fwdX * side * Math.random();
      d.size *= 0.5;
      d.thick = 0.8;
    }
  }

  /** Something falls in: a crown opens round it, a column shoots up in the middle, and mist drifts off. */
  private splash(u: number, z: number, size: number) {
    const sp = tuning.spray;
    const y = this.sea.surface(u, z);
    const force = sp.splashSpeed * Math.sqrt(size);
    const big = clamp(size * 1.3, 0, 1);
    if (size > 0.2) this.curtains.crown(u, y - 0.05, z, force * 0.42, force * 0.8, 0.55 + 0.45 * big);

    for (let i = 0; i < 7 * size * size + 1; i++) {
      const d = this.air.spawn('bursts');
      d.x = u + any() * 0.5 * size;
      d.y = y - 0.1;
      d.z = z + any() * 0.5 * size;
      d.vx = any() * 1.6 * size;
      d.vy = force * (0.35 + 0.75 * Math.random());
      d.vz = any() * 1.3 * size;
      d.size *= 0.3 + 0.5 * size;
    }
    for (let i = 0; i < 2 + sp.splashDrops * size; i++) {
      const d = this.air.spawn(i % 3 ? 'drops' : 'threads');
      const angle = Math.random() * Math.PI * 2;
      const out = force * (0.1 + Math.random() * 0.55);
      d.x = u;
      d.y = y + 0.1;
      d.z = z;
      d.vx = Math.cos(angle) * out;
      d.vy = force * (0.4 + Math.random() * 0.8);
      d.vz = Math.sin(angle) * out;
      d.size *= 0.4 + 0.5 * big;
    }
    for (let i = 0; i < 6 * size - 1; i++) {
      const d = this.air.spawn('mist');
      d.x = u + any() * size;
      d.y = y + 0.4 + Math.random() * size;
      d.z = z + any() * size;
      d.vy = force * 0.35 * Math.random();
      d.size *= 0.5 + 0.4 * size;
      d.thick = sp.boardMist;
      d.life *= sp.boardMistLife;
    }
  }
}
