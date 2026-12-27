import * as THREE from 'three';
import causticsUrl from '../assets/sea/caustics.webp';
import { tuning } from '../tuning';
import { lerp, smoothstep } from '../utils/math';
import type { Sea } from '../wave/sea';
import { texture } from './assets';
import type { Daylight } from './daylight';

/**
 * WHAT WATER DOES TO LIGHT
 * ========================
 * Three things, and together they are the whole look of being under water:
 *
 *   1. It swallows red first, then green. The deeper something lies, the bluer it is.
 *   2. The wavy surface works like a thousand lenses. They draw a dancing web of light
 *      on everything below: caustics.
 *   3. It is never quite clear. Far things melt into a haze that is light when you look
 *      up and dark when you look down.
 *
 * `litBySea` teaches this to any ordinary lit material. Everything reads the same
 * numbers from here, so the web of light runs on from the sand over a turtle's back.
 */
const shared = {
  tCaustics: { value: texture(causticsUrl) },
  /** x: how far the scene has moved with the wave, y: a nearby z to measure from, z: -1 when the picture is mirrored. */
  uSeaPlace: { value: new THREE.Vector3(0, 0, 1) },
  uSeaTime: { value: 0 },
  uCaustics: { value: 0 },
  uCausticsFade: { value: 1 },
  /** How far the light travels sideways for every metre down. */
  uSlant: { value: new THREE.Vector2() },
  /** How quickly red, green and blue get lost. */
  uAbsorb: { value: new THREE.Vector3() },
  /** 1 = the camera itself is under water. */
  uUnder: { value: 0 },
  uSight: { value: 1 },
  uSun: { value: 1 },
  uHazeDeep: { value: new THREE.Color() },
  uHazeLight: { value: new THREE.Color() },
  /** Towards the sun, as seen from below. */
  uSunUp: { value: new THREE.Vector3(0, 1, 0) },
};
export const seaLight: Readonly<typeof shared> = shared;

/** The caustics texture repeats after this many metres, and the pattern once more, turned, at another size. */
const WEB = 5.5;
/** Numbers for the GPU are measured from a point nearby. It moves in steps in which the web repeats exactly. */
const HOP = WEB * 60;

/** Once per frame, before drawing. */
export function updateSeaLight(sea: Sea, time: number, cameraZ: number, submerged: boolean, sky: Daylight) {
  const u = tuning.under;
  const { sun } = sky;
  shared.uSeaPlace.value.set(sea.wave.x % HOP, Math.round(cameraZ / HOP) * HOP, sea.wave.spec.dir);
  shared.uSeaTime.value = time % 1000;
  // Low sun: the light is soft and most of it bounces off the surface. By moonlight there is only a hint left.
  shared.uCaustics.value = u.caustics * lerp(smoothstep(-0.05, 0.5, sun.y) * 0.65 + 0.35, u.moonCaustics, sky.night);
  shared.uCausticsFade.value = u.causticsFade;
  shared.uAbsorb.value.fromArray(u.absorb);
  shared.uUnder.value = submerged ? 1 : 0;
  shared.uSight.value = u.sight;
  shared.uSun.value = u.light;
  // The same side as the light that makes the shadows, see scene.ts. Water bends it steeper.
  const steep = lerp(0.62, 0.36, smoothstep(0, 0.6, Math.max(sun.y, sky.night * 0.5)));
  shared.uSlant.value.set(0.857 * steep, -0.514 * steep);
  shared.uSunUp.value.set(0.857 * steep * sea.wave.spec.dir, 1, -0.514 * steep).normalize();
  const haze = (out: THREE.Color, color: string) => out.copy(sky.dim(scratch.set(color)));
  haze(shared.uHazeDeep.value, u.hazeDeep);
  haze(shared.uHazeLight.value, u.hazeLight);
}
const scratch = new THREE.Color();

/** GLSL: the colour of the water itself, looking in some direction. `horizon` is the scene's fog colour, so it matches everything else. */
export const HAZE = /* glsl */ `
  uniform vec3 uHazeDeep, uHazeLight, uSunUp;
  vec3 seaHaze(vec3 way, vec3 horizon) {
    vec3 haze = mix(horizon, uHazeDeep, smoothstep(0.05, -0.75, way.y));
    haze = mix(haze, uHazeLight, smoothstep(-0.1, 0.9, way.y) * 0.8);
    float sun = max(dot(way, uSunUp), 0.0);
    return haze + uHazeLight * (0.35 * sun * sun * sun);
  }`;

const VERTEX_HEAD = /* glsl */ `
  uniform vec3 uSeaPlace;
  varying vec3 vSeaAt;`;

const VERTEX = /* glsl */ `
  #include <project_vertex>
  vec4 seaAt = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    seaAt = batchingMatrix * seaAt;
  #endif
  #ifdef USE_INSTANCING
    seaAt = instanceMatrix * seaAt;
  #endif
  vSeaAt = (modelMatrix * seaAt).xyz - vec3(0.0, 0.0, uSeaPlace.y);`;

const FRAGMENT_HEAD = /* glsl */ `
  uniform sampler2D tCaustics;
  uniform vec3 uSeaPlace, uAbsorb;
  uniform vec2 uSlant;
  uniform float uSeaTime, uCaustics, uCausticsFade, uUnder, uSight, uSun;
  varying vec3 vSeaAt;
  ${HAZE}
  /** The web of light, 1 on average. Two sheets of it drift through each other: only where both are bright, it is bright. */
  float causticWeb(vec3 at, float deep) {
    vec2 p = vec2(at.x * uSeaPlace.z + uSeaPlace.x, at.z) - uSlant * at.y;
    p /= ${WEB.toFixed(1)};
    float soft = min(deep * 0.1, 2.0); // deep down it is out of focus
    float t = uSeaTime * 0.045;
    float a = texture2D(tCaustics, p + vec2(t, t * 0.6), soft).r;
    float b = texture2D(tCaustics, vec2(p.x - p.y, p.x + p.y) + vec2(-t * 0.8, t * 0.9), soft).r;
    float web = min(a, b);
    return web * web * 11.0;
  }`;

const LIGHT = /* glsl */ `
  #include <lights_fragment_end>
  {
    float deep = max(0.0, -vSeaAt.y);
    vec3 dimmed = exp(-uAbsorb * deep);
    float strength = uCaustics * smoothstep(0.0, 0.6, deep) * exp(-deep / uCausticsFade);
    vec3 web = dimmed * (strength > 0.01 ? mix(1.0, causticWeb(vSeaAt, deep), strength) : 1.0) * mix(1.0, uSun, smoothstep(1.0, 6.0, deep));
    reflectedLight.directDiffuse *= web;
    reflectedLight.directSpecular *= web;
    reflectedLight.indirectDiffuse *= dimmed * mix(1.0, 0.8, smoothstep(1.0, 6.0, deep)); // and the shade is deeper
    reflectedLight.indirectSpecular *= dimmed;
  }`;

const FOG = /* glsl */ `
  #ifdef USE_FOG
    if (uUnder > 0.5) {
      vec3 way = vSeaAt + vec3(0.0, 0.0, uSeaPlace.y) - cameraPosition;
      float far = length(way);
      // Red goes first here too, so things turn blue before they disappear.
      vec3 gone = 1.0 - exp(-pow(far / uSight, 1.5) * vec3(3.4, 2.4, 2.1));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, seaHaze(way / max(far, 0.001), fogColor), gone);
    } else {
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(fogNear, fogFar, vFogDepth));
    }
  #endif`;

const done = new WeakSet<THREE.Material>();

/** Teach a lit material what it looks like under water. Do it before `bendable`, and after any `onBeforeCompile` of its own. */
export function litBySea<M extends THREE.Material>(material: M): M {
  if (done.has(material)) return material;
  done.add(material);
  const own = material.onBeforeCompile;
  const key = `sea ${material.customProgramCacheKey()}`;
  material.onBeforeCompile = (shader, renderer) => {
    own.call(material, shader, renderer);
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <project_vertex>', VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
      .replace('#include <lights_fragment_end>', LIGHT)
      .replace('#include <fog_fragment>', FOG);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/** The same for everything in a group that takes light: the surfer, for instance, who swims through all this. */
export function litBySeaAll(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat() as THREE.Material[]) {
      if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshLambertMaterial) litBySea(m);
    }
  });
}
