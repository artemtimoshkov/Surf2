import * as THREE from 'three';
import type { Trip } from '../game/trip';
import { tuning } from '../tuning';

/** Shared by every material, so one change here moves the whole world. */
const uniforms = {
  uBend: { value: 0 },
  uBendTime: { value: 0 },
  /** World x of the wave the scene is measured from, so the bending does not jump when that changes. */
  uBendFrom: { value: 0 },
};

/**
 * Makes the world itself wobble after a Magic Shake: hills breathe, palms dance, the
 * sea rolls in ways it should not.
 *
 * Every corner of every shape gets pushed a little on its way to the screen, by an
 * amount that depends only on where it is. So things that touch keep touching: the
 * umbrella stays on its sand. Close to the camera nothing moves, which keeps the
 * wave you are on honest. Only the picture bends, the physics knows nothing of it.
 */
const BEND = /* glsl */ `
  #include <project_vertex>
  if (uBend > 0.0) {
    float bendFar = length(mvPosition.xyz);
    mat3 bendTurn = mat3(viewMatrix);
    vec3 at = cameraPosition + transpose(bendTurn) * mvPosition.xyz; // back to a place in the world
    at.x += uBendFrom;
    float t = uBendTime;
    vec3 push = vec3(
      sin(at.y * 0.07 + at.z * 0.021 + t * 0.9) + 0.5 * sin(at.z * 0.06 - t * 1.3),
      sin(at.z * 0.035 + t * 1.1) * 0.8 + 0.6 * sin(at.x * 0.05 - t * 0.8),
      sin(at.y * 0.09 + at.x * 0.028 + t * 0.7));
    push *= uBend * smoothstep(7.0, 75.0, bendFar) * min(bendFar * 0.045, 42.0);
    mvPosition.xyz += bendTurn * push;
    gl_Position = projectionMatrix * mvPosition;
  }`;

/** Teach every material in here to bend. Call once, before the first frame. */
export function bendable(root: THREE.Object3D) {
  const done = new Set<THREE.Material>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const material = o.material as THREE.Material;
    if (done.has(material)) return;
    done.add(material);
    const own = material.onBeforeCompile; // the water already has a change of its own
    const ownKey = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      own.call(material, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uBend, uBendTime, uBendFrom;')
        .replace('#include <project_vertex>', BEND);
    };
    // Three.js reuses a program when this text is the same, so it has to tell the materials apart.
    const key = `bend ${ownKey}`;
    material.customProgramCacheKey = () => key;
  });
}

export function bend(trip: Trip, waveX: number) {
  uniforms.uBend.value = trip.level * tuning.trip.bend;
  uniforms.uBendTime.value = trip.time;
  uniforms.uBendFrom.value = waveX;
}
