import * as THREE from 'three';
import baked from '../assets/mountains/range.json';
import colourUrl from '../assets/mountains/colour.webp';
import lightUrl from '../assets/mountains/light.jpg';
import shapeUrl from '../assets/mountains/shape.jpg';
import { tuning } from '../tuning';
import { lerp, smoothstep } from '../utils/math';
import { texture } from './assets';
import { ATMOSPHERE, atmosphereUniforms } from './atmosphere';
import capUrl from '../assets/sky/cap.webp';
import { CLOUD_LIGHT, cloudUniforms, highClouds } from './clouds';
import { MOONLIT, SUNRISE, SUNSET, type Daylight } from './daylight';

const RAD = Math.PI / 180;
/** How far away the screen they are painted on stands. Behind the last of the sea. */
const FAR = 1500;
const ROWS = 10;

/**
 * Where each piece of the picture hangs: [piece, angle its middle points to, size, height, extra kilometres of haze].
 * The first three are what they were baked for. The rest are the same hills again, small and
 * far across the sea, so that the horizon is never quite empty.
 */
const PLACES: [string, number | null, number, number, number][] = [
  ['range', null, 1, 1, 0],
  ['behind', null, 1, 1, 0],
  ['island', null, 1, 1, 0],
  ['range', -122, 0.3, 0.15, 14],
  ['behind', -80, 0.2, 0.1, 17],
  ['island', -152, 0.5, 0.45, 11],
];

/** Clouds that got stuck on a summit: [angle, height, width], all in degrees. */
const CAPS = [[15, 20.8, 25], [63, 14.5, 17], [84, 16.5, 21]];

/**
 * The mountains: so far away that they simply travel with the camera.
 *
 * They are one curved screen round the player, cut out along the skyline. But the picture on it
 * holds no light at all, only what is there: the colour, which way each spot faces, how deep it
 * lies in a fold, how far away it is, and at which hours the sun can reach it past the other
 * mountains. So the light, the shadows and the haze are worked out here, for this very moment.
 * How it was made: tools/bake_mountains.py.
 */
export class Mountains {
  readonly group = new THREE.Group();
  private uniforms = {
    ...atmosphereUniforms,
    tColour: { value: texture(colourUrl, { colour: true, repeat: false }) },
    tShape: { value: texture(shapeUrl, { repeat: false }) },
    tLight: { value: texture(lightUrl, { repeat: false }) },
    tHigh: { value: highClouds }, uDrift: cloudUniforms.uDrift, uCloudSun: cloudUniforms.uCloudSun,
    uSun: { value: new THREE.Vector3() }, uMoon: { value: new THREE.Vector3() }, uMoonlit: { value: MOONLIT },
    uSky: { value: 0 }, uNight: { value: 0 },
    uFrom: { value: new THREE.Vector3() }, uKey: { value: new THREE.Color() }, uAmbient: { value: new THREE.Color() }, uTime: { value: 0 },
    uHaze: { value: 0 }, uShadows: { value: 0 },
  };

  constructor() {
    const mesh = new THREE.Mesh(makeScreen(), this.makeMaterial());
    mesh.frustumCulled = false;
    mesh.renderOrder = -8; // right after the sky: its soft edge needs something to be soft against
    const caps = new THREE.Mesh(makeCaps(), makeCapMaterial());
    caps.frustumCulled = false;
    caps.renderOrder = -7;
    this.group.add(mesh, caps);
  }

  /** The camera's place in the un-mirrored world, and the light of this hour. */
  update(x: number, z: number, d: Daylight, hour: number) {
    this.group.position.set(x, 0, z);
    const u = this.uniforms;
    u.uSun.value.copy(d.sun);
    u.uMoon.value.copy(d.moon);
    u.uSky.value = d.sky;
    u.uNight.value = d.night;
    // At night the moon does what the sun did at three: light from the side, and deep shadows.
    const time = d.night > 0.5 ? 15 : THREE.MathUtils.clamp(hour, SUNRISE, SUNSET);
    aimAt(u.uFrom.value, time);
    u.uTime.value = 0.1 + (0.8 * (time - SUNRISE)) / (SUNSET - SUNRISE);
    const low = (1 - d.night) * (1 - smoothstep(0.1, 0.45, d.sun.y));
    u.uKey.value.copy(d.light).multiplyScalar((d.power / Math.PI) * d.handover * lerp(tuning.mountains.sun, tuning.mountains.lowSun, low));
    u.uAmbient.value.copy(d.above).multiplyScalar(d.sky);
    u.uHaze.value = tuning.mountains.haze;
    u.uShadows.value = tuning.mountains.cloudShadows;
  }

  private makeMaterial() {
    return new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true,
      vertexShader: /* glsl */ `
        #include <common>
        attribute float extra;
        uniform vec3 uSun, uMoon, uMoonlit;
        uniform float uSky, uNight;
        varying vec2 vUv;
        varying vec3 vDir, vHaze;
        varying float vExtra;
        ${ATMOSPHERE}
        void main() {
          vUv = uv;
          vDir = position;
          vExtra = extra;
          // Far away, everything turns into the colour of the sky behind it. That sky is smooth, so once per corner will do.
          vec3 low = normalize(vec3(position.x, ${(FAR * 0.05).toFixed(1)}, position.z));
          vHaze = mix(atmosphere(low, uSun), atmosphere(low, uMoon) * uMoonlit, uNight) * uSky;
          #include <begin_vertex>
          #include <project_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColour, tShape, tLight, tHigh;
        uniform vec3 uFrom, uKey, uAmbient, uSun, uCloudSun;
        uniform float uTime, uDrift, uHaze, uShadows, uNight;
        varying vec2 vUv;
        varying vec3 vDir, vHaze;
        varying float vExtra;
        void main() {
          vec4 ground = texture2D(tColour, vUv);
          if (ground.a < 0.02) discard;
          vec3 shape = texture2D(tShape, vUv).rgb;
          vec3 light = texture2D(tLight, vUv).rgb;

          // Which way it faces was noted down as seen from here, so turn it to match.
          vec2 ahead = normalize(vDir.xz);
          vec2 tilt = shape.rg * 2.0 - 1.0;
          float toUs = sqrt(max(0.0, 1.0 - dot(tilt, tilt)));
          vec3 normal = vec3(-ahead.y, 0.0, ahead.x) * tilt.x + vec3(0.0, tilt.y, 0.0) - vec3(ahead.x, 0.0, ahead.y) * toUs;

          float km = light.b * 10.0;
          float sunny = smoothstep(light.r - 0.012, light.r + 0.012, uTime) * (1.0 - smoothstep(light.g - 0.012, light.g + 0.012, uTime));
          float cloud = texture2D(tHigh, ahead * km * 0.11 + uDrift * 6.0).b;
          sunny *= 1.0 - cloud * uShadows;
          float facing = dot(normal, uFrom);
          float sun = max(facing, 0.0) * 0.86 + max(facing + 0.35, 0.0) * 0.1; // leaves let some light through
          vec3 color = ground.rgb * (uKey * sun * sunny * (0.55 + 0.45 * shape.b)
            + uAmbient * (0.55 + 0.45 * normal.y) * shape.b * 1.25
            + uKey * vec3(0.05, 0.07, 0.03) * shape.b); // and the slopes light each other

          // When the sun stands behind them, their edges catch fire.
          float behind = pow(max(dot(normalize(vDir), uCloudSun), 0.0), 3.0);
          color += uKey * ground.rgb * behind * pow(1.0 - toUs, 2.0) * shape.b * 2.5;

          // Haze: thickest near the sea, and blue comes first.
          float up = max(vDir.y, 0.0) / ${FAR.toFixed(1)} * km; // km above the sea
          float air = (km + vExtra) * uHaze * mix(1.0, 0.55, smoothstep(0.0, 0.9, up)) + exp(-up * 22.0) * smoothstep(1.0, 3.5, km);
          vec3 clear = exp(-air * vec3(0.72, 1.0, 1.45));
          color = color * clear + vHaze * (1.0 - clear);
          gl_FragColor = vec4(color, ground.a);
        }`,
    });
  }
}

/** Where the light on the hills comes from. The bake used the same path for the shadows. */
function aimAt(out: THREE.Vector3, hour: number) {
  const path = baked.sunPath;
  const next = Math.max(1, path.findIndex(([h]) => h >= hour));
  const [h0, a0] = path[next - 1];
  const [h1, a1] = path[next];
  const angle = lerp(a0, a1, (hour - h0) / (h1 - h0)) * RAD;
  const up = Math.max(5, Math.sin(((hour - SUNRISE) / (SUNSET - SUNRISE)) * Math.PI) * 52) * RAD;
  out.set(Math.sin(angle) * Math.cos(up), Math.sin(up), Math.cos(angle) * Math.cos(up));
}

/** Every piece is a strip round the player that ends just above its skyline. */
function makeScreen() {
  const positions: number[] = [];
  const uvs: number[] = [];
  const extra: number[] = [];
  const index: number[] = [];
  for (const [name, middle, size, tall, haze] of PLACES) {
    const piece = baked.pieces.find((p) => p.name === name)!;
    const columns = piece.tops.length - 1;
    const wide = (piece.left - piece.right) * size;
    const left = middle === null ? piece.left : middle + wide / 2;
    const first = positions.length / 3;
    for (let c = 0; c <= columns; c++) {
      const t = c / columns;
      const angle = (left - wide * t) * RAD;
      for (let r = 0; r <= ROWS; r++) {
        const degrees = lerp(baked.low, Math.min(baked.top, Math.max(piece.tops[c], piece.tops[c + 1] ?? 0) + 0.25), r / ROWS);
        positions.push(Math.sin(angle) * FAR, Math.tan(degrees * RAD) * FAR * tall * (middle === null ? 1 : Math.sin(t * Math.PI) ** 0.7), Math.cos(angle) * FAR);
        uvs.push(lerp(piece.u0, piece.u1, t), (degrees - baked.low) / (baked.top - baked.low));
        extra.push(haze);
        if (c < columns && r < ROWS) {
          const a = first + c * (ROWS + 1) + r;
          const b = a + ROWS + 1;
          index.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('extra', new THREE.Float32BufferAttribute(extra, 1));
  geometry.setIndex(index);
  return geometry;
}

/** Curved strips just in front of the summits. */
function makeCaps() {
  const COLUMNS = 6;
  const near = FAR * 0.98;
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (const [angle, up, wide] of CAPS) {
    const first = positions.length / 3;
    for (let c = 0; c <= COLUMNS; c++) {
      const t = c / COLUMNS;
      const a = (angle + wide * (0.5 - t)) * RAD;
      for (const r of [0, 1]) {
        positions.push(Math.sin(a) * near, Math.tan((up + (r - 0.5) * wide * 0.3) * RAD) * near, Math.cos(a) * near);
        uvs.push(t, r);
      }
      const i = first + c * 2;
      if (c < COLUMNS) index.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  return geometry;
}

function makeCapMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...cloudUniforms, tCap: { value: texture(capUrl, { repeat: false }) } },
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      #include <common>
      varying vec2 vUv;
      varying vec3 vDir;
      void main() {
        vUv = uv;
        vDir = position;
        #include <begin_vertex>
        #include <project_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tCap, tHigh;
      uniform float uDrift;
      varying vec2 vUv;
      varying vec3 vDir;
      ${CLOUD_LIGHT}
      void main() {
        // It stays where it is, but the air keeps streaming through it.
        float stream = texture2D(tHigh, vUv * vec2(0.5, 0.15) + vec2(uDrift * 9.0, 0.3)).b;
        vec4 cloud = texture2D(tCap, vUv + vec2(0.012, 0.03) * (stream - 0.5));
        cloud.a *= 0.55 + 0.35 * stream;
        gl_FragColor = vec4(cloudLight(cloud, normalize(vDir)), cloud.a);
      }`,
  });
}
