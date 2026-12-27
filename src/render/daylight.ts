import * as THREE from 'three';
import type { Day } from '../game/day';
import { lerp, smoothstep } from '../utils/math';

/**
 * What the light looks like at certain hours. In between we blend.
 *   top, horizon    the sky
 *   glow            the sky around the sun or moon
 *   light, power    what shines from the side
 *   above, below    what comes from the sky, and bounces back from the sea...
 *   fill            ...and how much of that
 *   shine           how much of the sky and the sun you see back in the water
 */
const HOURS = [
  { at: 0, top: '#0b1547', horizon: '#2b4a8f', glow: '#7f9be8', light: '#8eb2ff', power: 1.25, above: '#6284ee', below: '#23468a', fill: 1.15, shine: 0.75 },
  { at: 4.7, top: '#0b1547', horizon: '#2b4a8f', glow: '#7f9be8', light: '#8eb2ff', power: 1.25, above: '#6284ee', below: '#23468a', fill: 1.15, shine: 0.75 },
  { at: 6.1, top: '#5b7fd4', horizon: '#ffc0a6', glow: '#ff9c86', light: '#ffc6a4', power: 1.6, above: '#ffdcd6', below: '#7498b8', fill: 1.35, shine: 0.6 },
  { at: 7.8, top: '#2f9fe0', horizon: '#c9f3f2', glow: '#fff3c4', light: '#fff4dc', power: 2.2, above: '#f2fcff', below: '#7cc4cc', fill: 1.75, shine: 0 },
  { at: 15.8, top: '#2f9fe0', horizon: '#c9f3f2', glow: '#fff3c4', light: '#fff4dc', power: 2.2, above: '#f2fcff', below: '#7cc4cc', fill: 1.75, shine: 0 },
  { at: 17.4, top: '#4a90d8', horizon: '#ffdfa6', glow: '#ffbe4d', light: '#ffd494', power: 2.3, above: '#fff0dc', below: '#8fb4b8', fill: 1.55, shine: 0.55 },
  { at: 18.6, top: '#5d55b4', horizon: '#ff9a5e', glow: '#ff6a35', light: '#ffa566', power: 2.05, above: '#ffcdb8', below: '#7a78b0', fill: 1.35, shine: 0.9 },
  { at: 19.6, top: '#2c2c80', horizon: '#bb66a0', glow: '#ff6f78', light: '#cf95d8', power: 1.35, above: '#b0a0ea', below: '#404f88', fill: 1.2, shine: 0.85 },
  { at: 20.9, top: '#0b1547', horizon: '#2b4a8f', glow: '#7f9be8', light: '#8eb2ff', power: 1.25, above: '#6284ee', below: '#23468a', fill: 1.15, shine: 0.75 },
  { at: 24, top: '#0b1547', horizon: '#2b4a8f', glow: '#7f9be8', light: '#8eb2ff', power: 1.25, above: '#6284ee', below: '#23468a', fill: 1.15, shine: 0.75 },
];
const COLORS = ['top', 'horizon', 'glow', 'light', 'above', 'below'] as const;
type ColorName = (typeof COLORS)[number];
const KEYS = HOURS.map((h) => ({ ...h, colors: Object.fromEntries(COLORS.map((name) => [name, new THREE.Color(h[name])])) as Record<ColorName, THREE.Color> }));

const RAD = Math.PI / 180;

/**
 * Turns the hour into colours, once per frame. Everything that is lit,
 * or looks up at the sky, reads them from here.
 */
export class Daylight {
  top = new THREE.Color();
  horizon = new THREE.Color();
  glow = new THREE.Color();
  light = new THREE.Color();
  above = new THREE.Color();
  below = new THREE.Color();
  power = 0;
  fill = 0;
  shine = 0;
  /** For things that take no light, like foam lines: multiply their own colour by this. */
  unlit = new THREE.Color();
  /** Direction of the sun and the moon. Below the horizon when y < 0. */
  sun = new THREE.Vector3();
  moon = new THREE.Vector3();
  /** 0..1 */
  night = 0;

  update({ hour }: Day) {
    // 1. Between the two nearest hours.
    const next = Math.max(1, KEYS.findIndex((k) => k.at >= hour));
    const a = KEYS[next - 1];
    const b = KEYS[next];
    const t = smoothstep(a.at, b.at, hour);
    for (const name of COLORS) this[name].lerpColors(a.colors[name], b.colors[name], t);
    this.power = lerp(a.power, b.power, t);
    this.fill = lerp(a.fill, b.fill, t);
    this.shine = lerp(a.shine, b.shine, t);

    // 2. The sun comes up over the hills and goes down out at sea, the moon follows.
    // Angles along the horizon are measured from "straight down the line", + is towards the beach.
    const day = (hour - 5.8) / (18.9 - 5.8); // 0 sunrise, 1 sunset
    place(this.sun, lerp(75, -28, day), Math.sin(day * Math.PI) * 52);
    const dark = ((hour + 24 - 19.4) % 24) / 10.4; // the same for the moon
    place(this.moon, lerp(48, -50, dark), Math.sin(dark * Math.PI) * 25);
    this.night = hour > 12 ? smoothstep(19, 20.9, hour) : 1 - smoothstep(4.6, 6, hour);

    this.unlit.copy(this.above).multiplyScalar(Math.min(1, this.fill / 1.75));
  }

  /** The blue you see under water. Never quite dark, or you could not find your way up. */
  dim(color: THREE.Color) {
    return scratch.copy(this.unlit).lerp(WHITE, 0.3).multiply(color);
  }
}

const WHITE = new THREE.Color('#ffffff');
const scratch = new THREE.Color();

function place(out: THREE.Vector3, along: number, up: number) {
  const flat = Math.cos(up * RAD);
  out.set(Math.sin(along * RAD) * flat, Math.sin(up * RAD), Math.cos(along * RAD) * flat);
}

/** Materials that take light and can glow. */
type Lit = THREE.MeshLambertMaterial | THREE.MeshStandardMaterial;

/**
 * Some things glow a little by themselves: foam, clouds, wakes. In daylight that keeps
 * them crisp, at night they would shine like lamps. This turns them all down together.
 * Anything marked `userData.neon` does the opposite, and lights up in the dark.
 */
export class Glowing {
  private emissive: { material: Lit; own: THREE.Color }[] = [];
  private flat: { material: THREE.MeshBasicMaterial; own: THREE.Color }[] = [];
  private neon = new Set<Lit>();

  constructor(root: THREE.Object3D) {
    const seen = new Set<THREE.Material>();
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const material = o.material as THREE.Material;
      if (seen.has(material)) return;
      seen.add(material);
      if (material instanceof THREE.MeshBasicMaterial) this.flat.push({ material, own: material.color.clone() });
      if (!(material instanceof THREE.MeshLambertMaterial || material instanceof THREE.MeshStandardMaterial)) return;
      if (material.userData.neon) this.neon.add(material);
      else if (material.emissive.getHex() !== 0) this.emissive.push({ material, own: material.emissive.clone() });
    });
  }

  update(sky: Daylight) {
    for (const { material, own } of this.emissive) material.emissive.copy(own).multiply(sky.unlit);
    for (const { material, own } of this.flat) material.color.copy(own).multiply(sky.unlit);
    for (const material of this.neon) material.emissiveIntensity = lerp(0.25, 1.1, sky.night);
  }
}
