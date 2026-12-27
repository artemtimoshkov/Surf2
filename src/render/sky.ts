import * as THREE from 'three';
import { hash } from '../utils/math';
import type { Daylight } from './daylight';

const FAR = 1300;
const STARS = 420;

/** Everything above the clouds: the blue, the sun, the moon and the stars. It goes wherever the camera goes. */
export class Sky {
  readonly group = new THREE.Group();
  /** Just the dome, for the things that mirror it. Without the sun: that one is a real light. */
  readonly reflected = new THREE.Scene();
  private dome = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
      uSun: { value: new THREE.Vector3() }, uMoon: { value: new THREE.Vector3() }, uNight: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uHorizon, uGlow, uSun, uMoon;
      uniform float uNight;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        float up = pow(max(dir.y, 0.0), 0.6);
        vec3 color = mix(uHorizon, uTop, up);
        // Warm around the sun, most of all low down. Silvery round the moon.
        float sun = max(dot(dir, uSun), 0.0) * (1.0 - uNight);
        float moon = max(dot(dir, uMoon), 0.0) * uNight;
        float glow = 0.7 * pow(sun, 7.0) + 0.35 * pow(sun, 2.0) * (1.0 - up) + 0.45 * pow(moon, 12.0);
        color = mix(color, uGlow, min(glow, 1.0));
        gl_FragColor = vec4(color, 1.0);
      }`,
  });
  private sun = makeOrb('#fff3c4', [[190, 0.18], [135, 0.3], [90, 1]]);
  private moon = makeOrb('#eef3ff', [[150, 0.08], [100, 0.14], [62, 1]]);
  private stars: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;

  constructor() {
    // A few dark seas, so it is a moon and not a small sun.
    for (const [x, y, r] of [[-18, 14, 15], [16, -6, 11], [-6, -24, 8], [22, 24, 7]]) {
      const spot = new THREE.Mesh(new THREE.CircleGeometry(r, 9), flat('#c3cfee', 1));
      spot.position.set(x, y, 4);
      this.moon.add(spot);
    }
    const places: number[] = [];
    for (let i = 0; i < STARS; i++) {
      const along = hash(i * 3.7) * Math.PI * 2;
      const up = 0.03 + 0.97 * hash(i * 9.1) ** 1.3;
      const across = Math.sqrt(1 - up * up);
      places.push(Math.sin(along) * across * FAR, up * FAR, Math.cos(along) * across * FAR);
    }
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(places, 3));
    this.stars = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({ color: '#ffffff', size: 2.6, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false }),
    );
    this.stars.frustumCulled = false;
    this.group.add(new THREE.Mesh(new THREE.SphereGeometry(1500, 24, 24), this.dome), this.stars, this.sun, this.moon);
    this.group.renderOrder = -1;
    this.reflected.add(new THREE.Mesh(new THREE.SphereGeometry(100, 24, 24), this.dome));
  }

  update(sky: Daylight) {
    const u = this.dome.uniforms;
    u.uTop.value.copy(sky.top);
    u.uHorizon.value.copy(sky.horizon);
    u.uGlow.value.copy(sky.glow);
    u.uSun.value.copy(sky.sun);
    u.uMoon.value.copy(sky.moon);
    u.uNight.value = sky.night;
    hang(this.sun, sky.sun, 1);
    hang(this.moon, sky.moon, sky.night);
    // The setting sun is orange and swollen.
    const low = 1 - Math.min(1, Math.max(0, sky.sun.y) * 2.4);
    this.sun.scale.setScalar(1 + low * 0.35);
    for (const disc of this.sun.children as Disc[]) disc.material.color.set('#fff3c4').lerp(LOW_SUN, low * 0.85);
    this.stars.material.opacity = sky.night;
    this.stars.visible = this.stars.material.opacity > 0.01;
  }
}

type Disc = THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
const LOW_SUN = new THREE.Color('#ffa648');
const TOWARDS_US = new THREE.Vector3(0, 0, 1);
const back = new THREE.Vector3();

const flat = (color: string, opacity: number) => {
  const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, fog: false, depthWrite: false });
  material.userData.opacity = opacity; // when nothing is in front of it
  return material;
};

/** A disc with fainter halos round it: [radius, opacity], biggest first. */
function makeOrb(color: string, rings: number[][]) {
  const orb = new THREE.Group();
  rings.forEach(([radius, opacity], i) => {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 32), flat(color, opacity));
    disc.position.z = i;
    orb.add(disc);
  });
  return orb;
}

function hang(orb: THREE.Group, dir: THREE.Vector3, opacity: number) {
  orb.visible = dir.y > -0.2 && opacity > 0.01;
  orb.position.copy(dir).multiplyScalar(FAR);
  orb.quaternion.setFromUnitVectors(TOWARDS_US, back.copy(dir).negate());
  for (const disc of orb.children as Disc[]) disc.material.opacity = disc.material.userData.opacity * opacity;
}
