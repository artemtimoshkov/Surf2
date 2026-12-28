import * as THREE from 'three';
import milkyWayUrl from '../assets/sky/milkyway.webp';
import moonUrl from '../assets/sky/moon.webp';
import { tuning } from '../tuning';
import { hash } from '../utils/math';
import { texture } from './assets';
import { ATMOSPHERE, atmosphereUniforms } from './atmosphere';
import { CLOUDS, cloudUniforms, lightClouds } from './clouds';
import { MOONLIT, type Daylight } from './daylight';

const FAR = 1300;
/** Half the width of the moon, in radians. Four times too big, like in every film. */
const MOON_SIZE = 0.03;

/**
 * Everything above us: the blue, the sun, the moon, the stars and the clouds. One dome
 * paints all of it but the stars. It goes wherever the camera goes.
 */
export class Sky {
  readonly group = new THREE.Group();
  /** Just the dome, for the things that mirror it. Without the sun: that one is a real light. */
  readonly reflected = new THREE.Scene();
  private uniforms = {
    ...atmosphereUniforms, ...cloudUniforms,
    uSun: { value: new THREE.Vector3() }, uMoon: { value: new THREE.Vector3() },
    uSky: { value: 0 }, uNight: { value: 0 }, uMoonlit: { value: MOONLIT },
    uSunLight: { value: new THREE.Color() }, uBelow: { value: new THREE.Color() },
    tMilkyWay: { value: texture(milkyWayUrl, { colour: true }) }, uMilkyWay: { value: 0 },
    tMoon: { value: texture(moonUrl, { colour: true, repeat: false }) },
    uStarTurn: { value: new THREE.Matrix3() }, uTime: { value: 0 }, uPixel: { value: 1 },
  };
  private stars = makeStars(this.uniforms);

  constructor() {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 32), this.makeDome(false));
    dome.renderOrder = 100; // after every solid thing, so the sky behind them costs nothing
    this.stars.renderOrder = -9;
    this.group.add(dome, this.stars);
    this.reflected.add(new THREE.Mesh(new THREE.SphereGeometry(100, 24, 24), this.makeDome(true)));
  }

  /** `pixels` is how many real pixels go into one on the page, so that stars are as big on every screen. */
  update(d: Daylight, hour: number, dt: number, pixels: number) {
    lightClouds(d, dt);
    const u = this.uniforms;
    u.uSun.value.copy(d.sun);
    u.uMoon.value.copy(d.moon);
    u.uSky.value = d.sky;
    u.uNight.value = d.night;
    u.uSunLight.value.copy(d.light);
    u.uBelow.value.copy(d.below).multiplyScalar(0.25);
    u.uMilkyWay.value = d.night ** 2 * tuning.sky.milkyWay;
    u.uTime.value += dt;
    u.uPixel.value = pixels;
    // The whole starry sky turns round one point in it.
    turn.setFromAxisAngle(POLE, (hour / 24) * Math.PI * 2);
    u.uStarTurn.value.setFromMatrix4(matrix.makeRotationFromQuaternion(turn.multiply(TILT)));
    this.stars.visible = d.night > 0.01;
  }

  private makeDome(mirrored: boolean) {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: this.uniforms,
      defines: mirrored ? { MIRRORED: '' } : {},
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSun, uMoon, uMoonlit, uSunLight, uBelow;
        uniform float uSky, uNight, uMilkyWay;
        uniform mat3 uStarTurn;
        uniform sampler2D tMilkyWay, tMoon;
        varying vec3 vDir;
        ${ATMOSPHERE}
        ${CLOUDS}

        /** The sun: a disc, darker at the rim, swollen when it is low. */
        vec3 sunDisc(vec3 dir) {
          float away = acos(clamp(dot(dir, uSun), -1.0, 1.0));
          float size = mix(0.026, 0.017, smoothstep(0.0, 0.35, uSun.y));
          float disc = 1.0 - smoothstep(size * 0.93, size, away);
          float rim = sqrt(max(0.0, 1.0 - away * away / (size * size)));
          float glare = 0.05 / (1.0 + pow(away / size, 2.0));
          float strong = mix(9.0, 26.0, smoothstep(0.0, 0.4, uSun.y));
          return uSunLight * (disc * (0.35 + 0.65 * rim) + glare) * strong * smoothstep(-0.03, 0.0, dir.y);
        }

        /** The moon and its glow, and behind them the Milky Way. */
        vec3 nightSky(vec3 dir, vec3 color) {
          vec3 star = transpose(uStarTurn) * dir;
          float lat = asin(clamp(star.y, -1.0, 1.0)) / ${((70 * Math.PI) / 180).toFixed(4)};
          if (abs(lat) < 0.5) {
            vec2 at = vec2(atan(star.x, star.z) / 6.283185, lat + 0.5);
            color += textureLod(tMilkyWay, at, 0.0).rgb * uMilkyWay * smoothstep(0.0, 0.35, dir.y);
          }
          vec3 side = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)));
          vec2 on = vec2(dot(dir, side), dot(dir, cross(side, uMoon))) / ${MOON_SIZE};
          float away = length(on);
          if (dot(dir, uMoon) > 0.0) {
            vec4 moon = textureLod(tMoon, on * 0.485 + 0.5, 0.0);
            if (away < 1.02) color = mix(color, moon.rgb * uNight * 1.5, moon.a * uNight);
            color += uMoonlit * uNight * (0.10 / (1.0 + away * away * 0.35) + 0.018 * exp(-away * 0.12));
          }
          return color;
        }

        void main() {
          vec3 dir = normalize(vDir);
          vec3 color = vec3(0.0);
          if (uNight < 1.0) color += atmosphere(dir, uSun) * (1.0 - uNight);
          if (uNight > 0.0) color += atmosphere(dir, uMoon) * uMoonlit * uNight;
          color *= uSky;
          #ifndef MIRRORED
            color += sunDisc(dir);
            if (uNight > 0.0) color = nightSky(dir, color);
          #endif
          vec4 cloud = thinClouds(dir);
          color = mix(color, cloud.rgb, cloud.a);
          cloud = lowClouds(dir);
          color = mix(color, cloud.rgb, cloud.a);
          #ifdef MIRRORED
            color = mix(color, uBelow, smoothstep(0.0, 0.3, -dir.y)); // the sea and the sand light things from below
          #endif
          gl_FragColor = vec4(color, 1.0);
        }`,
    });
  }
}

/** The point in the sky that the stars turn round: low in the north, as you see it from Hawaii. */
const POLE = new THREE.Vector3(0.5, 0.36, -0.8).normalize();
/** Lays the Milky Way across the sky the way we want it at midnight: rising out of the sea, down the line. */
const TILT = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35, -0.5, 1.05));
const turn = new THREE.Quaternion();
const matrix = new THREE.Matrix4();

/** Thousands of points: mostly faint, a few bright, some blue, some orange. */
function makeStars(uniforms: Record<string, THREE.IUniform>) {
  const places: number[] = [];
  const looks: number[] = []; // red, green, blue and size
  const cold = new THREE.Color('#a9c4ff');
  const warm = new THREE.Color('#ffc58f');
  const c = new THREE.Color();
  for (let i = 0; i < tuning.sky.stars; i++) {
    const along = hash(i * 3.7) * Math.PI * 2;
    const up = 2 * hash(i * 9.1) - 1;
    const across = Math.sqrt(1 - up * up);
    places.push(Math.sin(along) * across * FAR, up * FAR, Math.cos(along) * across * FAR);
    const bright = 0.06 / (hash(i * 5.3) + 0.012); // for every bright star there are a hundred faint ones
    c.lerpColors(cold, warm, hash(i * 7.9) ** 2).lerp(WHITE, 0.3).multiplyScalar(Math.min(3, 0.22 + bright));
    looks.push(c.r, c.g, c.b, Math.min(3.2, 1.35 + bright * 0.8));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(places, 3));
  geometry.setAttribute('look', new THREE.Float32BufferAttribute(looks, 4));
  const stars = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 look;
      uniform mat3 uStarTurn;
      uniform float uNight, uTime, uPixel, uDrift;
      uniform sampler2D tCumulus;
      varying vec3 vColor;
      void main() {
        vec3 turned = uStarTurn * position;
        vec3 dir = normalize(turned);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(turned, 1.0);
        gl_PointSize = look.a * uPixel;
        // They twinkle, most of all low down where there is more air in the way.
        float low = 1.0 - smoothstep(0.05, 0.6, dir.y);
        float twinkle = 1.0 + (0.15 + 0.4 * low) * sin(uTime * (3.0 + 5.0 * fract(position.x)) + position.y);
        // The clouds are painted on the dome behind us, so step aside for them ourselves.
        vec2 at = vec2(uDrift - atan(dir.x, dir.z) / 3.141593, asin(dir.y) / 0.49096);
        float clear = at.y < 0.99 ? 1.0 - textureLod(tCumulus, at, 1.0).a : 1.0;
        vColor = look.rgb * twinkle * clear * uNight * smoothstep(0.01, 0.2, dir.y);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        float away = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * (1.0 - smoothstep(0.2, 1.0, away)), 1.0);
      }`,
  }));
  stars.frustumCulled = false;
  return stars;
}

const WHITE = new THREE.Color('#ffffff');
