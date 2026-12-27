import * as THREE from 'three';
import cumulusUrl from '../assets/sky/cumulus.webp';
import highUrl from '../assets/sky/high.webp';
import { tuning } from '../tuning';
import { texture } from './assets';
import { lerp, smoothstep } from '../utils/math';
import type { Daylight } from './daylight';

/** Baked by tools/bake_clouds.py, which explains what is in each colour. */
const cumulus = texture(cumulusUrl);
cumulus.wrapT = THREE.ClampToEdgeWrapping;
export const highClouds = texture(highUrl);

/** What a shader needs before it can call `lowClouds()` and `thinClouds()`. */
export const cloudUniforms = {
  tCumulus: { value: cumulus },
  tHigh: { value: highClouds },
  /** How far they have drifted, in turns of the picture. */
  uDrift: { value: 0 },
  uCloudSun: { value: new THREE.Vector3(0, 1, 0) },
  /** Sunlight on the low clouds, on the high ones, and the light of the sky on both. */
  uLowLight: { value: new THREE.Color() },
  uHighLight: { value: new THREE.Color() },
  uCloudShade: { value: new THREE.Color() },
  uMackerel: { value: 0 },
};

/** Light on a cloud. There are no shapes up there, only pictures, but the pictures know how light gets through each cloud from three sides. */
export const CLOUD_LIGHT = /* glsl */ `
  uniform vec3 uCloudSun, uLowLight, uCloudShade;
  vec3 cloudLight(vec4 cloud, vec3 dir) {
    vec2 sun = normalize(uCloudSun.xz + 1e-4), here = normalize(dir.xz + 1e-4);
    float right = dot(sun, vec2(-here.y, here.x)); // which side of the cloud the sun is on: -1 left, 1 right
    float behind = dot(sun, here); // 1 = the sun is behind the cloud, -1 = behind us
    float lit = mix(cloud.r, cloud.g, 0.5 + 0.5 * right);
    lit = mix(max(cloud.r, cloud.g) * 0.6 + cloud.b * 0.4, lit, 0.35 + 0.65 * abs(right)); // straight on, it is the whole front
    lit = smoothstep(0.12, 0.92, lit) * mix(1.0, 0.5, smoothstep(0.2, 1.0, behind) * (1.0 - smoothstep(0.2, 0.7, uCloudSun.y)));
    // The silver lining: thin edges let the sun right through.
    float ahead = max(dot(dir, uCloudSun), 0.0);
    float lining = (1.0 - cloud.a) * (0.25 * pow(ahead, 4.0) + 2.5 * pow(ahead, 60.0));
    return uLowLight * (lit + lining) + uCloudShade * (0.45 + 0.65 * cloud.b);
  }`;

/** Clouds in a direction: the colour, and how much of the sky they hide. */
export const CLOUDS = /* glsl */ `
  uniform sampler2D tCumulus, tHigh;
  uniform float uDrift, uMackerel;
  uniform vec3 uHighLight;
  ${CLOUD_LIGHT}

  vec2 cumulusAt(vec3 dir) {
    return vec2(uDrift - atan(dir.x, dir.z) / 3.141593, asin(clamp(dir.y, -1.0, 1.0)) / ${((28.13 * Math.PI) / 180).toFixed(5)});
  }

  vec4 lowClouds(vec3 dir) {
    vec2 at = cumulusAt(dir);
    // Where the picture closes its circle, neighbouring pixels are a whole turn apart. The
    // graphics chip would take that for a blur, so tell it the real distance.
    float away = max(dot(dir.xz, dir.xz), 0.01);
    vec2 dx = vec2(-(dir.z * dFdx(dir.x) - dir.x * dFdx(dir.z)) / away / 3.141593, dFdx(at.y));
    vec2 dy = vec2(-(dir.z * dFdy(dir.x) - dir.x * dFdy(dir.z)) / away / 3.141593, dFdy(at.y));
    vec4 cloud = textureGrad(tCumulus, at, dx, dy);
    if (cloud.a < 0.004 || at.y > 0.99) return vec4(0.0);
    return vec4(cloudLight(cloud, dir), cloud.a);
  }

  vec4 thinClouds(vec3 dir) {
    float fade = smoothstep(0.03, 0.22, dir.y);
    if (fade <= 0.0) return vec4(0.0);
    vec2 at = dir.xz / (dir.y + 0.1) * 0.14 + vec2(uDrift * 0.8, 0.13);
    vec3 thin = texture2D(tHigh, at).rgb;
    float ice = thin.r * 0.75;
    float solid = max(ice, thin.g * uMackerel) * fade;
    float ahead = max(dot(dir, uCloudSun), 0.0);
    return vec4(uHighLight * (0.75 + 1.2 * pow(ahead, 5.0)) + uCloudShade * 0.6, solid);
  }`;

/** The colour of high clouds lit from below by a sun that is just going down. */
const EMBER = new THREE.Color('#ff6a45').multiplyScalar(1.2);

let turned = 0;

/** Once per frame: the wind, and the colours of this hour. */
export function lightClouds(d: Daylight, dt: number) {
  const u = cloudUniforms;
  turned = (turned + dt * tuning.sky.wind) % 5; // both pictures repeat after a whole number
  u.uDrift.value = turned;
  u.uCloudSun.value.copy(d.night > 0.5 ? d.moon : d.sun);
  u.uCloudShade.value.copy(d.above).multiplyScalar(d.sky);
  u.uLowLight.value.copy(d.light).multiplyScalar((d.power / Math.PI) * 0.85 * d.handover);
  // The high ones still see the sun when we no longer do. That is what makes a sunset.
  const last = smoothstep(-0.11, -0.02, d.sun.y) * (1 - smoothstep(0.02, 0.16, d.sun.y));
  u.uHighLight.value.copy(u.uLowLight.value).multiplyScalar(lerp(0.9, 0.5, d.night)).lerp(EMBER, last * 0.85);
  u.uMackerel.value = (1 - smoothstep(0.12, 0.4, d.sun.y)) * smoothstep(-0.16, -0.05, d.sun.y) * tuning.sky.mackerel;
}
