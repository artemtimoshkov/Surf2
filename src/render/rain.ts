import * as THREE from 'three';
import type { Daylight } from './daylight';

const DROPS = 1100;
const BOX = new THREE.Vector3(46, 26, 46); // it only rains in here, round the camera
const FALL = new THREE.Vector3(7, -25, 2); // m/s, blown towards the beach

/**
 * Rain. A box full of streaks that follows the camera. Each streak has a fixed place
 * in the world and falls from there. When it leaves the box on one side it comes back
 * in on the other, which is all done on the graphics chip.
 */
export class Rain {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private fallen = new THREE.Vector3();

  constructor() {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, 1, 0], 3)); // a thin triangle each
    const seeds = Float32Array.from({ length: DROPS * 3 }, () => Math.random());
    geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 3));
    geometry.instanceCount = DROPS;
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: {
          uBox: { value: BOX }, uFall: { value: FALL.clone().normalize() }, uFallen: { value: this.fallen },
          uColor: { value: new THREE.Color() }, uOpacity: { value: 0 }, uDry: { value: 1 },
        },
        vertexShader: /* glsl */ `
          attribute vec3 seed;
          uniform vec3 uBox, uFall, uFallen;
          uniform float uDry;
          varying float vFade;
          void main() {
            // Place in the box, wrapped round the camera.
            vec3 place = mod(seed * uBox + uFallen - cameraPosition, uBox) - uBox * 0.5;
            float far = length(place);
            vec3 side = normalize(cross(uFall, place));
            vec3 corner = place + side * position.x * 0.012 * max(1.0, far * 0.14) + uFall * position.y * 0.95;
            vFade = smoothstep(uDry, uDry + 3.0, far) * (1.0 - smoothstep(15.0, 23.0, far));
            gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + corner, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uOpacity;
          varying float vFade;
          void main() {
            gl_FragColor = vec4(uColor, uOpacity * vFade);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  /** `waveX` is where the scene is in the world, so that rain stays put when the scene moves along with a wave. */
  update(dt: number, sky: Daylight, waveX: number, submerged: boolean, cameraInside: number) {
    this.mesh.visible = sky.storm > 0.02 && !submerged;
    if (!this.mesh.visible) return;
    this.drop.addScaledVector(FALL, dt);
    for (const axis of ['x', 'y', 'z'] as const) this.drop[axis] %= BOX[axis]; // stay small, stay precise
    this.fallen.copy(this.drop);
    this.fallen.x -= waveX % BOX.x;
    const u = this.mesh.material.uniforms;
    u.uColor.value.lerpColors(sky.horizon, WHITE, 0.45);
    u.uDry.value = 1 + 11 * cameraInside; // no drops this close: in a barrel you have a roof over your head
    u.uOpacity.value = 0.5 * sky.storm;
  }
  private drop = new THREE.Vector3();
}

const WHITE = new THREE.Color('#ffffff');
