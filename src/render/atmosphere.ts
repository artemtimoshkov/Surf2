import * as THREE from 'three';
import baked from '../assets/sky/scatter.json';

const { suns: SUNS, elevations: UPS, azimuths: AROUND, sunLow: SUN_LOW, sunHigh: SUN_HIGH } = baked;
const RAD = Math.PI / 180;
/** How much haze throws light forwards. The same number as in tools/bake_sky.py. */
const FORWARD = 0.78;

/** Half floats, red green blue. */
function unpack(text: string) {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return new Uint16Array(bytes.buffer);
}

/** A block of colours: around the sun x up from the horizon x height of the sun. */
function makeBlock(rgb: Uint16Array) {
  const ONE = THREE.DataUtils.toHalfFloat(1);
  const rgba = new Uint16Array((rgb.length / 3) * 4);
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    rgba.set([rgb[i], rgb[i + 1], rgb[i + 2], ONE], j);
  }
  const block = new THREE.Data3DTexture(rgba, AROUND, UPS, SUNS);
  block.type = THREE.HalfFloatType;
  block.minFilter = block.magFilter = THREE.LinearFilter;
  block.needsUpdate = true;
  return block;
}

const halves = { air: unpack(baked.air), haze: unpack(baked.haze) };
const numbers = {
  air: Float32Array.from(halves.air, THREE.DataUtils.fromHalfFloat),
  haze: Float32Array.from(halves.haze, THREE.DataUtils.fromHalfFloat),
};

/** What a shader needs before it can call `atmosphere()`. */
export const atmosphereUniforms = {
  tAir: { value: makeBlock(halves.air) },
  tHaze: { value: makeBlock(halves.haze) },
};

/**
 * The colour of the clear sky in a direction, while the sun (or the moon, which is only
 * a weaker sun) stands at `sun`. A sheet of paper lit by all of it together is exactly 1.
 */
export const ATMOSPHERE = /* glsl */ `
  uniform highp sampler3D tAir, tHaze;
  vec3 atmosphere(vec3 dir, vec3 sun) {
    float height = asin(clamp(sun.y, -1.0, 1.0)) / ${(SUN_HIGH * RAD).toFixed(5)};
    float row = (sign(height) * sqrt(abs(height)) + ${Math.sqrt(-SUN_LOW / SUN_HIGH).toFixed(5)}) / ${(1 + Math.sqrt(-SUN_LOW / SUN_HIGH)).toFixed(5)};
    float up = sqrt(asin(clamp(dir.y, 0.0, 1.0)) / 1.570796);
    float around = acos(clamp(dot(normalize(dir.xz + 1e-5), normalize(sun.xz)), -1.0, 1.0)) / 3.141593;
    const vec3 size = vec3(${AROUND}.0, ${UPS}.0, ${SUNS}.0);
    vec3 at = (clamp(vec3(around, up, row), 0.0, 1.0) * (size - 1.0) + 0.5) / size; // the middle of the first cell is 0
    float g = ${FORWARD};
    float ahead = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * dot(dir, sun), 1.5);
    return texture(tAir, at).rgb + texture(tHaze, at).rgb * ahead;
  }`;

/** The row of the table for a sun this high. Not a whole number. */
function rowOf(sunUp: number) {
  const h = Math.asin(THREE.MathUtils.clamp(sunUp, -1, 1)) / RAD / SUN_HIGH;
  const low = Math.sqrt(-SUN_LOW / SUN_HIGH);
  return THREE.MathUtils.clamp((Math.sign(h) * Math.sqrt(Math.abs(h)) + low) / (1 + low), 0, 1) * (SUNS - 1);
}

/**
 * The same as `atmosphere()` above, for the few colours we need outside of a shader.
 * Good enough: smooth over the sun's height, to the nearest cell otherwise.
 */
export function skyColour(out: THREE.Color, dir: THREE.Vector3, sun: THREE.Vector3) {
  const row = rowOf(sun.y);
  const up = Math.round(Math.sqrt(Math.asin(THREE.MathUtils.clamp(dir.y, 0, 1)) / (Math.PI / 2)) * (UPS - 1));
  const flat = Math.hypot(dir.x, dir.z) * Math.hypot(sun.x, sun.z) || 1;
  const turn = (Math.acos(THREE.MathUtils.clamp((dir.x * sun.x + dir.z * sun.z) / flat, -1, 1)) / Math.PI) * (AROUND - 1);
  const ahead = (1 - FORWARD ** 2) / (1 + FORWARD ** 2 - 2 * FORWARD * dir.dot(sun)) ** 1.5;
  const r0 = Math.min(SUNS - 2, Math.floor(row));
  const a0 = Math.min(AROUND - 2, Math.floor(turn));
  out.setRGB(0, 0, 0);
  for (let i = 0; i < 4; i++) {
    const r = r0 + (i >> 1);
    const a = a0 + (i & 1);
    const share = (1 - Math.abs(row - r)) * (1 - Math.abs(turn - a));
    const at = ((r * UPS + up) * AROUND + a) * 3;
    out.r += share * (numbers.air[at] + numbers.haze[at] * ahead);
    out.g += share * (numbers.air[at + 1] + numbers.haze[at + 1] * ahead);
    out.b += share * (numbers.air[at + 2] + numbers.haze[at + 2] * ahead);
  }
  return out;
}

/** What colour paper gets when only the sky shines on it, one for every row of the table. */
const PAPER = Array.from({ length: SUNS }, (_, row) => {
  const c = new THREE.Color(0, 0, 0);
  for (let up = 1; up < UPS; up++) {
    const elevation = (Math.PI / 2) * (up / (UPS - 1)) ** 2;
    const share = Math.sin(2 * elevation) * up;
    for (let a = 0; a < AROUND; a++) {
      const at = ((row * UPS + up) * AROUND + a) * 3;
      c.r += numbers.air[at] * share;
      c.g += numbers.air[at + 1] * share;
      c.b += numbers.air[at + 2] * share;
    }
  }
  return c.multiplyScalar(1 / (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b));
});

export function skyOnPaper(out: THREE.Color, sun: THREE.Vector3) {
  const row = rowOf(sun.y);
  const r = Math.min(SUNS - 2, Math.floor(row));
  return out.copy(PAPER[r]).lerp(PAPER[r + 1], row - r);
}
