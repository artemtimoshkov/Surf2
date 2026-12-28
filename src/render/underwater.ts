import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp, hash, lerp } from '../utils/math';
import type { Player } from '../player/player';
import type { Sea } from '../wave/sea';
import type { Daylight } from './daylight';
import { HAZE, seaLight, updateSeaLight } from './underwaterLight';

const RAYS = 22;
const RAY_BOX = 44; // metres. Rays and specks are pinned to the water in a box that goes with the camera
const SPECKS = 700;
const SPECK_BOX = 16;
const BUBBLES = 160;

/**
 * Everything you only see while your own eyes are under water: the blue itself, rays
 * of sun, drifting specks, and the bubbles you make. What the water does to the things
 * in it is in underwaterLight.ts.
 */
export class Underwater {
  readonly group = new THREE.Group();
  private blue = makeBlue();
  private rays = makeRays();
  private specks = makeSpecks();
  private bubbles = new Bubbles();
  private light = { uLight: { value: new THREE.Color() } };

  constructor(private player: Player, private sea: Sea) {
    for (const m of [this.rays.material, this.specks.material, this.bubbles.points.material]) Object.assign(m.uniforms, this.light);
    this.group.add(this.blue, this.rays, this.specks, this.bubbles.points);
    for (const o of this.group.children) o.frustumCulled = false; // always round the camera
  }

  /** `eye`: the camera, in the picture. In a mirrored picture its x is mirrored too. */
  update(dt: number, time: number, eye: THREE.Vector3, submerged: boolean, sky: Daylight) {
    const { sea } = this;
    updateSeaLight(sea, time, eye.z, submerged, sky);
    this.group.visible = submerged;
    this.bubbles.update(dt, this.player, submerged);
    if (!submerged) return;
    this.light.uLight.value.copy(sky.light).multiplyScalar(Math.min(1, sky.power / 2.2) * lerp(1, 0.35, sky.night));
    this.blue.position.set(eye.x * sea.wave.spec.dir, eye.y, eye.z);
  }
}

/** The water itself: a big ball round the camera, coloured by which way you look. */
function makeBlue() {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...seaLight }, // the renderer fills in the scene's own fog colour
    vertexShader: /* glsl */ `
      #include <common>
      varying vec3 vWay;
      void main() {
        vec3 transformed = position;
        #include <project_vertex>
        vWay = mat3(modelMatrix) * position;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 fogColor;
      varying vec3 vWay;
      ${HAZE}
      void main() { gl_FragColor = vec4(seaHaze(normalize(vWay), fogColor), 1.0); }`,
    side: THREE.BackSide, depthWrite: false, fog: true,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(240, 24, 16), material);
  mesh.renderOrder = -1; // behind everything
  return mesh;
}

/** Where a thing of the endless box is right now: always within half a box of the camera, always in the same place in the water. */
const WRAP = /* glsl */ `
  vec3 nearby(vec3 at, vec3 eye, float box) {
    return eye + mod(at - eye + 0.5 * box, box) - 0.5 * box;
  }`;

/** Rays of sun, slanting down from the waves: tall soft strips that always turn their broad side to you. */
function makeRays() {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3)); // y: 0 at the surface, 1 down below
  geometry.setIndex([0, 1, 2, 1, 3, 2]);
  const seeds = Array.from({ length: RAYS }, (_, i) => [hash(i * 3.1), hash(i * 5.7), hash(i * 7.9)]).flat();
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 3));
  geometry.instanceCount = RAYS;
  const material = new THREE.ShaderMaterial({
    uniforms: { ...seaLight, uRays: { value: 0 } },
    vertexShader: /* glsl */ `
      #include <common>
      uniform vec3 uSeaPlace;
      uniform vec2 uSlant;
      attribute vec3 aSeed;
      varying vec2 vUv;
      varying float vSeed, vFade;
      ${WRAP}
      void main() {
        vec3 eye = vec3(cameraPosition.x * uSeaPlace.z + uSeaPlace.x, 0.0, cameraPosition.z - uSeaPlace.y); // in the sea
        vec3 top = nearby(vec3(aSeed.x, 0.0, aSeed.y) * ${RAY_BOX.toFixed(1)}, eye, ${RAY_BOX.toFixed(1)});
        top = vec3((top.x - uSeaPlace.x), 0.0, top.z + uSeaPlace.y); // in the scene
        float tall = 11.0 + 9.0 * aSeed.z;
        vec3 at = top + vec3(-uSlant.x, -1.0, -uSlant.y) * position.y * tall;
        vec4 mv = modelViewMatrix * vec4(at, 1.0);
        vec3 down = (modelViewMatrix * vec4(-uSlant.x, -1.0, -uSlant.y, 0.0)).xyz;
        vec3 broad = normalize(cross(down, mv.xyz));
        mv.xyz += broad * position.x * (1.0 + 2.6 * aSeed.z) * (0.75 + 0.5 * position.y);
        float away = length(mv.xyz);
        // Soft when it would cut through your nose, gone before the box ends.
        vFade = smoothstep(4.0, 13.0, away) * (1.0 - smoothstep(${(RAY_BOX * 0.34).toFixed(1)}, ${(RAY_BOX * 0.5).toFixed(1)}, length(top.xz - vec2(cameraPosition.x * uSeaPlace.z, cameraPosition.z))));
        vUv = position.xy;
        vSeed = aSeed.x * 7.0 + aSeed.y * 3.0;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tCaustics;
      uniform vec3 uLight;
      uniform float uSeaTime, uRays, uCaustics;
      varying vec2 vUv;
      varying float vSeed, vFade;
      void main() {
        // The same web of light that dances on the sand, pulled into streaks.
        float t = uSeaTime * 0.02;
        float streaks = texture2D(tCaustics, vec2(vUv.x * 0.09 + vSeed + t, vSeed * 1.7 + t * 1.6), 3.5).r;
        streaks *= texture2D(tCaustics, vec2(vUv.x * 0.05 - vSeed - t, vSeed * 2.3 - t), 3.5).r * 2.6;
        float edge = 1.0 - vUv.x * vUv.x;
        streaks = 0.12 + min(streaks, 0.55);
        // Smooth edges also colour pixels just past the end, where vUv.y is a little over 1. pow() of a
        // negative number is "no answer", which many graphics chips draw as a black dot. Hence the max.
        float along = smoothstep(0.0, 0.3, vUv.y) * pow(max(0.0, 1.0 - vUv.y), 1.4);
        gl_FragColor = vec4(uLight * vec3(0.55, 0.95, 1.0) * (streaks * edge * edge * along * vFade * uRays * uCaustics), 1.0);
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 4;
  mesh.onBeforeRender = () => { material.uniforms.uRays.value = tuning.under.rays; };
  return mesh;
}

/** How big a dot is on the screen depends on how many pixels there are. */
const pixels = new THREE.Vector2();
const sizeDots = (material: THREE.ShaderMaterial) => (renderer: THREE.WebGLRenderer) => {
  material.uniforms.uTall.value = renderer.getDrawingBufferSize(pixels).y / 2;
};

/** Tiny things adrift in the water. They tell you how fast you swim, and that this is not air. */
function makeSpecks() {
  const geometry = new THREE.BufferGeometry();
  const at = Array.from({ length: SPECKS * 3 }, (_, i) => hash(i * 1.77) * SPECK_BOX);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  const material = new THREE.ShaderMaterial({
    uniforms: { ...seaLight, uTall: { value: 1 }, uSpecks: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform vec3 uSeaPlace;
      uniform float uSeaTime, uTall;
      varying float vShow;
      ${WRAP}
      void main() {
        vec3 eye = vec3(cameraPosition.x * uSeaPlace.z + uSeaPlace.x, cameraPosition.y, cameraPosition.z - uSeaPlace.y);
        float own = fract(position.x * 7.31);
        vec3 drift = vec3(sin(uSeaTime * 0.5 + position.z) * 0.35, -uSeaTime * 0.05 * own, cos(uSeaTime * 0.37 + position.x * 2.0) * 0.25);
        vec3 at = nearby(position + drift, eye, ${SPECK_BOX.toFixed(1)});
        vec3 way = at - eye;
        vec4 mv = viewMatrix * vec4(cameraPosition + vec3(way.x * uSeaPlace.z, way.yz), 1.0);
        float away = length(way);
        vShow = smoothstep(${(SPECK_BOX / 2).toFixed(1)}, 3.0, away) * smoothstep(0.3, 1.2, away) * smoothstep(-0.1, -0.6, at.y) * (0.35 + 0.65 * own);
        gl_Position = projectionMatrix * mv;
        float wide = (0.009 + 0.018 * own * own) * projectionMatrix[1][1] * uTall / max(0.1, -mv.z);
        vShow *= min(1.0, wide * 0.6); // smaller than a pixel: fainter, not flickering
        gl_PointSize = clamp(wide, 1.6, 14.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      uniform float uSpecks;
      varying float vShow;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(uLight * vec3(0.75, 1.0, 0.95) * uSpecks, (1.0 - smoothstep(0.2, 1.0, r)) * vShow);
      }`,
    transparent: true, depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.renderOrder = 5;
  const size = sizeDots(material);
  points.onBeforeRender = (renderer) => {
    size(renderer);
    material.uniforms.uSpecks.value = tuning.under.specks;
  };
  return points;
}

/** Air you take down with you, wobbling its way back up. */
class Bubbles {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** x, y, z, radius of each. No radius: not in use. */
  private at = new THREE.BufferAttribute(new Float32Array(BUBBLES * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private age = new Float32Array(BUBBLES);
  private next = 0;
  private due = 0; // bubbles still to be let go
  private wasDiving = false;
  private lastX = NaN;
  private lastZ = 0;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.at);
    const material = new THREE.ShaderMaterial({
      uniforms: { uTall: { value: 1 } },
      vertexShader: /* glsl */ `
        uniform float uTall;
        attribute vec4 position4;
        varying float vShow;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float wide = 2.0 * position4.w * projectionMatrix[1][1] * uTall / max(0.1, -mv.z);
          vShow = step(0.0001, position4.w) * min(1.0, wide * 0.4) * smoothstep(0.4, 1.0, -mv.z);
          gl_PointSize = clamp(wide, 2.0, 60.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uLight;
        varying float vShow;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0) discard;
          // A bubble is a round mirror: a bright rim, bright on top, and you see through the middle.
          float rim = smoothstep(0.55, 0.95, r) * smoothstep(1.0, 0.9, r);
          float top = smoothstep(0.5, 0.0, length(p - vec2(-0.3, -0.42)));
          float glow = smoothstep(0.3, -0.9, p.y) * 0.25;
          gl_FragColor = vec4(uLight * vec3(0.8, 1.0, 1.0) * (0.55 + top * 1.6), (0.1 + rim * 0.6 + top * 0.8 + glow) * vShow);
        }`,
      transparent: true, depthWrite: false,
    });
    geometry.setAttribute('position4', this.at);
    this.points = new THREE.Points(geometry, material);
    this.points.renderOrder = 6;
    this.points.onBeforeRender = sizeDots(material);
  }

  update(dt: number, player: Player, seen: boolean) {
    const u = tuning.under;
    const { at, age } = this;
    const list = at.array as Float32Array;
    // Going under takes a whole cloud of air along, and after that you breathe out bit by bit.
    if (player.diving && !this.wasDiving) this.due += u.bubbles;
    this.wasDiving = player.diving;
    if (player.isUnder) this.due += u.breath * dt * (0.4 + 1.2 * hash(Math.floor(player.z * 2 + player.under * 9)));
    // The scene slides along with the wave, bubbles belong to the water.
    const slide = Number.isNaN(this.lastX) ? 0 : clamp(player.x - player.u - this.lastX, -1, 1);
    this.lastX = player.x - player.u;
    this.points.position.z = player.z;
    const passed = clamp(player.z - this.lastZ, -1, 1);
    this.lastZ = player.z;

    for (let i = 0; i < BUBBLES; i++) {
      const k = i * 4;
      if (list[k + 3] === 0) continue;
      age[i] += dt;
      const big = list[k + 3] / 0.05;
      list[k] += Math.sin(age[i] * 7 + i) * 0.22 * dt - slide;
      list[k + 1] += lerp(0.55, 1.25, Math.min(1, big)) * dt;
      list[k + 2] += Math.cos(age[i] * 6 + i * 2) * 0.22 * dt - passed;
      if (list[k + 1] > -0.05) list[k + 3] = 0; // up in the air again
    }

    for (; this.due >= 1 && player.under > 0.12; this.due--) {
      const i = this.next = (this.next + 1) % BUBBLES;
      const cloud = this.due > 3;
      const spread = cloud ? 0.55 : 0.09;
      const r = () => (Math.random() - 0.5) * 2 * spread;
      const ahead = cloud ? Math.random() * 1.4 - 0.7 : 0.75; // from all over you, or out of your mouth
      list.set([player.u - Math.sin(player.heading) * ahead + r(), player.y + 0.1 + r() * 0.6, Math.cos(player.heading) * ahead + r(), lerp(0.008, cloud ? 0.05 : 0.032, Math.random() ** 2)], i * 4);
      age[i] = Math.random() * 6;
    }
    if (seen) at.needsUpdate = true;
  }
}
