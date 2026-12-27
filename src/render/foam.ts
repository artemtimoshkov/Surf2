import * as THREE from 'three';
import foamUrl from '../assets/spray/foam.webp';
import { texture } from './assets';
import { THROUGH, waterLight } from './waterLight';

const foamMap = texture(foamUrl);

/** The foam picture repeats a whole number of times in this many metres, whatever its size, so places may wrap round after it. */
export const FOAM_REPEAT = 48;
export const wrapFoam = (v: number) => v - Math.floor(v / FOAM_REPEAT) * FOAM_REPEAT;

/**
 * A material for foam that lies on the water: the wake, the swash on the beach, and the
 * signs in guides.ts. They differ only in where they want foam, so each brings
 * two bits of shader: `vertex` passes things on, `fragment` fills in `gl_FragColor`.
 *
 * Both can use `uFrom` (what to add to a place to get metres that stay put on the sea,
 * wrapped with `wrapFoam`), and `fragment` also:
 *   lace(at, cover)    0..1, foam at `at` metres. `cover` = how much of the water it hides:
 *                      1 is a blanket, 0.5 has holes in it, 0.2 is a few threads.
 *   foamLight(thick)   the light coming off that foam
 */
export function foamMaterial(part: { vertex: string; fragment: string; uniforms?: Record<string, THREE.IUniform> }) {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...waterLight, uFoam: { value: foamMap }, uFrom: { value: new THREE.Vector2() }, ...part.uniforms },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      ${THROUGH}
      uniform vec2 uFrom;
      varying vec3 vEye; // from here to the camera
      varying vec3 vSun;
      ${part.vertex}
      void main() {
        vec3 transformed = position;
        #include <project_vertex>
        #include <fog_vertex>
        // It lies on the water, but the triangles of the two never quite match. So for the
        // depth test (and only for that) it is a hand's width closer to the camera.
        float away = -mvPosition.z;
        vec4 nearer = projectionMatrix * vec4(mvPosition.xyz * (1.0 - min(0.1, 0.07 / max(away, 0.1) + 0.012)), 1.0);
        gl_Position.z = nearer.z * gl_Position.w / nearer.w;
        vSun = mat3(modelViewMatrix) * uSun;
        vEye = -mvPosition.xyz;
        pass();
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D uFoam;
      uniform vec3 uKey, uRim, uSky;
      varying vec3 vEye;
      varying vec3 vSun;
      float lace(vec2 at, float cover) {
        float foam = texture2D(uFoam, at).r;
        // Far away the holes are smaller than a pixel. Then we want the average, not all or nothing.
        float far = smoothstep(0.012, 0.05, length(fwidth(at)));
        return mix(smoothstep(1.0 - cover, 1.3 - cover * 0.85, foam), cover * 0.8, far) * smoothstep(0.0, 0.08, cover);
      }
      vec3 foamLight(float thick) {
        vec3 light = uKey * (0.5 + 0.5 * thick) + uSky * (0.8 + 0.2 * thick);
        return light * mix(vec3(0.6, 0.82, 0.88), vec3(0.88, 0.96, 1.0), thick); // thin foam is tinted by the water under it
      }
      ${part.fragment}
      void main() {
        paint();
        if (gl_FragColor.a < 0.004) discard;
        #include <fog_fragment>
      }`,
  });
}
