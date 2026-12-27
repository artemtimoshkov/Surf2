import * as THREE from 'three';
import type { Day } from '../game/day';
import { lerp, smoothstep } from '../utils/math';
import { skyColour, skyOnPaper } from './atmosphere';

/**
 * How strong and how warm the light is at certain hours. In between we blend.
 *   light, power    the key light: the sun, or the moon. PI = white paper facing it is exactly white
 *   sky             how bright white paper is in the light of the sky alone
 *   fill            a little extra soft light on top of what the sky's reflections give
 *   shine           how much of the sky and the sun you see back in the water
 * The colours of the sky itself are physics, see atmosphere.ts.
 */
const HOURS = [
  { at: 0, light: '#bfd2ff', power: 1.4, sky: 0.06, fill: 0.1, shine: 0.75 },
  { at: 4.7, light: '#bfd2ff', power: 1.4, sky: 0.06, fill: 0.1, shine: 0.75 },
  { at: 5.5, light: '#e8b7b4', power: 0.7, sky: 0.16, fill: 0.15, shine: 0.7 },
  { at: 6.3, light: '#ffbd88', power: 2.8, sky: 0.3, fill: 0.2, shine: 0.6 },
  { at: 7.6, light: '#ffe3bd', power: 3.5, sky: 0.33, fill: 0.2, shine: 0.1 },
  { at: 10, light: '#fff1dc', power: 3.9, sky: 0.32, fill: 0.2, shine: 0 },
  { at: 15.6, light: '#ffeccf', power: 3.9, sky: 0.32, fill: 0.2, shine: 0 },
  { at: 17.4, light: '#ffcf8f', power: 3.5, sky: 0.29, fill: 0.2, shine: 0.55 },
  { at: 18.4, light: '#ff9d55', power: 2.9, sky: 0.22, fill: 0.2, shine: 0.9 },
  { at: 18.9, light: '#ff7f45', power: 1.7, sky: 0.25, fill: 0.2, shine: 0.9 },
  { at: 19.3, light: '#ee7f86', power: 0.6, sky: 0.2, fill: 0.15, shine: 0.85 },
  { at: 19.9, light: '#a48fd8', power: 0.45, sky: 0.12, fill: 0.12, shine: 0.8 },
  { at: 20.9, light: '#bfd2ff', power: 1.4, sky: 0.06, fill: 0.1, shine: 0.75 },
  { at: 24, light: '#bfd2ff', power: 1.4, sky: 0.06, fill: 0.1, shine: 0.75 },
];
const KEYS = HOURS.map((h) => ({ ...h, light: new THREE.Color(h.light) }));

/** Moonlight is as white as sunlight, but eyes in the dark see it blue. The sky shader uses it too. */
export const MOONLIT = new THREE.Color('#a3b8e6');
/** What the sea and the sand throw back up. */
const BOUNCE = new THREE.Color('#8fa9a4');

const RAD = Math.PI / 180;
export const SUNRISE = 5.8;
export const SUNSET = 18.9;

/**
 * Turns the hour into colours, once per frame. Everything that is lit,
 * or looks up at the sky, reads them from here.
 */
export class Daylight {
  /** The sky high up, and just above the horizon where the camera looks. */
  top = new THREE.Color();
  horizon = new THREE.Color();
  /** The sky close to the sun or the moon. Never brighter than 1. */
  glow = new THREE.Color();
  /** The key light... */
  light = new THREE.Color();
  power = 0;
  /** ...and the soft light from the sky, and from the sea below. */
  above = new THREE.Color();
  below = new THREE.Color();
  fill = 0;
  /** How bright white paper is in the light of the sky alone. */
  sky = 0;
  shine = 0;
  /** What white paper lying on the beach looks like now. For things that take no light, like foam lines: multiply their own colour by this. */
  unlit = new THREE.Color();
  /** Direction of the sun and the moon. Below the horizon when y < 0. */
  sun = new THREE.Vector3();
  moon = new THREE.Vector3();
  /** 0..1 */
  night = 0;
  /** 1 all day and all night, but for a moment at dusk and dawn 0. That is when the light far away changes hands from the sun to the moon. */
  handover = 1;
  /** Which way the camera looks. Whoever moves the camera keeps this up to date. */
  readonly look = new THREE.Vector3(0, 0, 1);

  update({ hour }: Day) {
    // 1. Between the two nearest hours.
    const next = Math.max(1, KEYS.findIndex((k) => k.at >= hour));
    const a = KEYS[next - 1];
    const b = KEYS[next];
    const t = smoothstep(a.at, b.at, hour);
    this.light.lerpColors(a.light, b.light, t);
    this.power = lerp(a.power, b.power, t);
    this.sky = lerp(a.sky, b.sky, t);
    this.fill = lerp(a.fill, b.fill, t);
    this.shine = lerp(a.shine, b.shine, t);

    // 2. The sun comes up over the hills and goes down out at sea, the moon follows.
    // Angles along the horizon are measured from "straight down the line", + is towards the beach.
    const day = (hour - SUNRISE) / (SUNSET - SUNRISE); // 0 sunrise, 1 sunset
    const up = Math.sin(day * Math.PI) * 52;
    place(this.sun, lerp(75, -28, day), up < 0 ? up * 0.6 : up); // a slower dusk, because it is the best part
    const dark = ((hour + 24 - 19.4) % 24) / 10.4; // the same for the moon
    place(this.moon, lerp(48, -50, dark), Math.sin(dark * Math.PI) * 25);
    this.night = hour > 12 ? smoothstep(19.2, 20.7, hour) : 1 - smoothstep(4.6, 5.7, hour);

    this.handover = Math.min(1, Math.abs(this.night - 0.5) * 3);

    // 3. The sky follows from that.
    const { top, horizon, glow, above, sun, moon, night, look } = this;
    this.skyAt(top, UP);
    this.skyAt(horizon, flat.set(look.x, 0, look.z).normalize().setY(0.03));
    this.skyAt(glow, night > 0.5 ? moon : sun);
    glow.multiplyScalar(1 / Math.max(1, glow.r, glow.g, glow.b));
    skyOnPaper(above, sun).lerp(skyOnPaper(scratch, moon).multiply(MOONLIT), night);

    // 4. White paper on the beach: most of the key light, and the whole sky.
    this.unlit.copy(this.light).multiplyScalar((this.power / Math.PI) * 0.67).add(scratch.copy(above).multiplyScalar(this.sky));
    this.below.copy(this.unlit).multiply(BOUNCE);
  }

  /** The clear sky in a direction, as bright as it is now. The sky shader does the same sum. */
  private skyAt(out: THREE.Color, dir: THREE.Vector3) {
    skyColour(out, dir, this.sun);
    if (this.night > 0) out.lerp(skyColour(scratch, dir, this.moon).multiply(MOONLIT), this.night);
    return out.multiplyScalar(this.sky);
  }

  /** The blue you see under water. Never quite dark, or you could not find your way up. */
  dim(color: THREE.Color) {
    return scratch.copy(this.unlit).lerp(WHITE, 0.3).multiply(color);
  }
}

const WHITE = new THREE.Color('#ffffff');
const scratch = new THREE.Color();
const flat = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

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
