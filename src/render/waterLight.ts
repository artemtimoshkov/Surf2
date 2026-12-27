import * as THREE from 'three';
import { tuning } from '../tuning';
import { smoothstep } from '../utils/math';
import type { Daylight } from './daylight';

/**
 * The light on spray and foam. Drops and bubbles are not like other things: they do
 * not only reflect the sun, they also let it through. Look towards the sun through a
 * cloud of spray and it lights up. No ready-made material does that, so spray, foam
 * and the wake have small shaders of their own. This is the light they all share.
 */
export const waterLight = {
  uSun: { value: new THREE.Vector3(0, 1, 0) }, // where the sun (or the moon) stands
  uKey: { value: new THREE.Color() }, // light from there on something white
  uRim: { value: new THREE.Color() }, // the same coming straight through, for as long as it is up
  uSky: { value: new THREE.Color() }, // soft light from everywhere
};

/** Foam and spray are never turned full into the sun: this much of the light is what they get. */
const FACING = 0.67;
const WHITE = new THREE.Color('#ffffff');
const FROM_SKY = 0.28; // the share of the light that comes from all over the sky

export function lightWater(sky: Daylight) {
  const { uSun, uKey, uRim, uSky } = waterLight;
  const lamp = sky.power / Math.PI; // white paper facing the sun is this bright
  uSun.value.copy(sky.night > 0.5 ? sky.moon : sky.sun);
  // Light that has been round a million bubbles comes out paler than it went in.
  uKey.value.copy(sky.light).lerp(WHITE, 0.28).multiplyScalar(lamp * FACING);
  uRim.value.copy(sky.light).multiplyScalar(lamp * tuning.spray.rim * smoothstep(-0.06, 0.12, uSun.value.y));
  const { r, g, b } = sky.unlit;
  // Half of it has bounced off other foam, so it is not as blue as the sky.
  uSky.value.copy(sky.above).lerp(WHITE, 0.45).multiplyScalar(FROM_SKY * (0.3 * r + 0.6 * g + 0.1 * b));
}

/**
 * For the vertex shader. How brightly the sun shines through spray at `at`, a place as
 * the camera sees it: 1 when you look straight into the sun, next to nothing when it is behind you.
 */
export const THROUGH = /* glsl */ `
  uniform vec3 uSun;
  float shinesThrough(vec3 at, vec3 sun) {
    float c = max(0.0, dot(normalize(at), sun));
    return 0.05 + 0.3 * c * c + 0.65 * pow(c, 9.0);
  }`;
