import * as THREE from 'three';
import grainUrl from '../assets/beach/sand_grain.jpg';
import patchesUrl from '../assets/beach/sand_patches.jpg';
import ripplesUrl from '../assets/beach/sand_ripples.jpg';
import troddenUrl from '../assets/beach/sand_trodden.jpg';
import { tuning } from '../tuning';
import { DUNE_REPEAT, groundAt } from '../wave/ground';
import { texture } from './assets';

const LENGTH = 560; // drawn this far each way down the line
const STEP = 2; // fine enough that mats, towels and boules lie on the sand, not over it
/** Lines of points along the beach, metres inland. They include every kink of the ground, because you walk on it. */
const ACROSS = [-14, -6, -2, 0, 3.5, 7, 8.5, 10, 11.5, 13, 14.5, 16, 17.5, 19, 20, 21, 22.5, 24, 26.5, 29, 34, 40, 46, 50, 53, 58];

/**
 * The sand. One long strip that travels with the camera, in steps of the dunes so that
 * nobody notices. What makes it sand is in the pixel shader below:
 *
 *   by the water   dark, smooth and wet: it mirrors the sky
 *   in the middle  trodden: footprints and scuffs
 *   by the jungle  ripples made by the wind, then leaves and shade
 *
 * All sizes in there are metres, and they fit a whole number of times into DUNE_REPEAT.
 */
export class Sand {
  readonly mesh: THREE.Mesh;

  constructor() {
    const positions: number[] = [];
    const index: number[] = [];
    const rows = (LENGTH * 2) / STEP;
    for (let r = 0; r <= rows; r++) {
      const z = r * STEP - LENGTH;
      ACROSS.forEach((inland, i) => {
        positions.push(inland, groundAt(tuning.coast.shore + inland, z), z);
        if (r === rows || i === ACROSS.length - 1) return;
        const a = r * ACROSS.length + i;
        const b = a + ACROSS.length;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    this.mesh = new THREE.Mesh(geometry, sandMaterial());
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  update(shore: number, z: number) {
    this.mesh.position.set(shore, 0, Math.round(z / DUNE_REPEAT) * DUNE_REPEAT);
  }
}

function sandMaterial() {
  const { dry, wet, wetTo, mirrorTo } = tuning.beach;
  const material = new THREE.MeshStandardMaterial();
  const uniforms = {
    tGrain: { value: texture(grainUrl) },
    tPatches: { value: texture(patchesUrl) },
    tRipples: { value: texture(ripplesUrl) },
    tTrodden: { value: texture(troddenUrl) },
    uDry: { value: new THREE.Color(dry) },
    uWet: { value: new THREE.Color(wet) },
    uWetTo: { value: new THREE.Vector2(mirrorTo, wetTo) },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPlace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vPlace; // metres inland, metres along the coast
        uniform sampler2D tGrain, tPatches, tRipples, tTrodden;
        uniform vec3 uDry, uWet;
        uniform vec2 uWetTo;`)
      .replace('#include <map_fragment>', LOOK)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = sandRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + mat3(viewMatrix) * vec3(sandTilt.x, 0.0, sandTilt.y));')
      // Wet sand lies under a film of water, which mirrors more than sand does.
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = material.specularColorBlended = vec3(mix(mix(0.08, 0.28, mirror), 0.03, dry));');
  };
  material.customProgramCacheKey = () => 'sand';
  return material;
}

const LOOK = /* glsl */ `
  vec3 patches = texture2D(tPatches, vPlace.yx / 48.0).rgb;
  vec3 smaller = texture2D(tPatches, vPlace / 12.0).rgb;

  // 1. How wet is it? The edge wanders, as the last waves left it.
  float up = vPlace.x + (patches.r - 0.5) * 7.0 + (smaller.b - 0.5) * 1.6;
  float dry = smoothstep(uWetTo.x * 0.6, uWetTo.y, up);
  float mirror = 1.0 - smoothstep(uWetTo.x * 0.5, uWetTo.x, up);

  // 2. Bumps: old footprints where people walk, ripples where only the wind comes.
  float walked = smoothstep(uWetTo.y - 2.0, uWetTo.y + 3.0, up) * (1.0 - smoothstep(29.0, 41.0, vPlace.x + (patches.g - 0.5) * 22.0));
  vec3 prints = texture2D(tTrodden, vPlace / 6.0).rgb - 0.5;
  vec3 ripples = texture2D(tRipples, vPlace.yx / 4.0).rgb - 0.5;
  vec3 grain = texture2D(tGrain, vPlace / 1.2).rgb - 0.5;
  float windy = (1.0 - walked * 0.88) * dry * smoothstep(9.0, 15.0, up) * smoothstep(0.25, 0.6, patches.b + 0.12);
  vec2 sandTilt = prints.xy * 2.2 * walked + ripples.yx * 1.9 * windy + grain.xy * mix(0.10, 0.55, dry);

  // 3. Colour: wet, dry, and the many shades in between. Hollows are darker.
  float hollow = prints.b * walked + ripples.b * 0.5 * windy;
  vec3 sand = uWet * mix(1.0, 0.5, mirror);
  sand = mix(sand, uDry, dry);
  sand *= mix(vec3(0.90, 0.86, 0.80), vec3(1.07, 1.06, 1.05), smoothstep(0.2, 0.8, patches.g * 0.6 + smaller.r * 0.4));
  sand *= 1.0 + grain.b * mix(0.25, 0.75, dry) + hollow * 0.55;
  // A thin dark line of damp where the highest wave got to.
  sand *= 1.0 - 0.13 * smoothstep(1.1, 0.0, abs(up - uWetTo.y - 0.6));
  // 4. Under the trees: shade, soil and old leaves.
  float shade = smoothstep(42.5, 48.5, vPlace.x + (smaller.g - 0.5) * 5.0);
  sand = mix(sand, vec3(0.045, 0.034, 0.02) * (1.0 + grain.b * 2.0), shade * 0.92);
  diffuseColor.rgb = sand;

  float sandRough = mix(mix(0.30, 0.09, mirror), 0.96, dry) + grain.b * 0.12;`;
