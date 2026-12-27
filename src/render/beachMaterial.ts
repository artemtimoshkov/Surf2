import * as THREE from 'three';

/** Shared by everything that moves in the wind. */
export const breeze = { uWindTime: { value: 0 } };

interface Looks {
  /** Colour and see-through parts. */
  map: THREE.Texture;
  /** Normal in red and green, roughness in blue. */
  bumps: THREE.Texture;
  /**
   * How it moves:
   *   plant  leans over with the wind, and its leaves tremble
   *   cloth  a flag: waves run out from the pole
   */
  moves?: 'plant' | 'cloth';
  /** Leaf cards have made-up normals that point out of the bush. Do not flip those for the back side. */
  roundNormals?: boolean;
  /** Lamps and neon: glows in the dark. */
  glows?: boolean;
}

/** What `Kit` stores per corner: x = tint, y = wind, z = thin, w = glow. */
const MOVE = {
  plant: /* glsl */ `
    {
      vec3 root = instanceMatrix[3].xyz;
      float phase = root.z * 0.13 + root.x * 0.07;
      float gust = 0.62 + 0.38 * sin(uWindTime * 0.53 + phase);
      float lean = sin(uWindTime * 1.15 + phase * 3.0) * 0.45 + 0.55;
      float shiver = sin(uWindTime * 3.7 + position.x * 1.9 + position.z * 1.6 + phase * 5.0);
      // The wind blows out to sea and a little along the coast. Turn that into the plant's own directions.
      vec3 push = vec3(-0.9, -0.25, 0.42) * gust * lean + vec3(0.12, 0.34, -0.16) * shiver * gust;
      float size = length(instanceMatrix[0].xyz);
      transformed += fx.y * (transpose(mat3(instanceMatrix)) * push) / (size * size);
    }`,
  cloth: /* glsl */ `
    if (fx.y > 0.0) {
      float run = fx.y * 5.0 - uWindTime * 6.5 + position.y * 1.4;
      transformed.x += (sin(run) * 0.16 + sin(run * 1.9 + 1.0) * 0.05) * fx.y;
      transformed.y += sin(run * 0.7) * 0.05 * fx.y;
    }`,
};

/**
 * The one kind of material on the beach: a standard one, with
 *   - normal and roughness together in one texture
 *   - light that shines through leaves and cloth
 *   - see-through edges that stay full in the distance instead of dissolving
 *   - wind
 * It is a patched `MeshStandardMaterial`, so sun, shadows, reflections, fog and night all just work.
 */
export function beachMaterial({ map, bumps, moves, roundNormals = false, glows = false }: Looks) {
  const material = new THREE.MeshStandardMaterial({
    map, normalMap: bumps, vertexColors: true, side: THREE.DoubleSide,
    alphaTest: 0.42, alphaToCoverage: true,
  });
  if (glows) {
    material.emissive.set('#ffffff');
    material.userData.neon = true; // see `Glowing`
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, breeze);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 fx;\nvarying vec2 vThinGlow;\nuniform float uWindTime;')
      .replace('#include <color_vertex>', `${COLOUR}\nvThinGlow = fx.zw;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${moves ? MOVE[moves] : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vThinGlow;')
      .replace('#include <alphatest_fragment>', FULL_EDGES)
      .replace('#include <roughnessmap_fragment>', PACKED_ROUGHNESS)
      .replace('#include <normal_fragment_maps>', PACKED_NORMAL)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= diffuseColor.rgb * vThinGlow.y;')
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${SHINE_THROUGH}`);
    if (roundNormals || moves === 'plant') shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', LEAF_SHINE.replaceAll('SHINE', roundNormals ? '0.06' : '0.25'));
    if (roundNormals) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
  };
  material.customProgramCacheKey = () => `beach ${moves} ${roundNormals}`;
  return material;
}

/** Only the parts marked with `tint` take the colour of their row. */
const COLOUR = THREE.ShaderChunk.color_vertex.replace('vColor.rgb *= instanceColor.rgb;', 'vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, fx.x);');

/** Small copies of a texture blur leaves with the gaps between them, so far leaves would vanish. Make up for that. */
const FULL_EDGES = /* glsl */ `
  {
    vec2 texel = vMapUv * vec2(textureSize(map, 0));
    vec2 across = dFdx(texel), down = dFdy(texel);
    diffuseColor.a *= 1.0 + 0.22 * max(0.0, 0.5 * log2(max(dot(across, across), dot(down, down))));
  }
  #include <alphatest_fragment>`;

/**
 * Seen from the side everything turns into a mirror. For a card full of small leaves, whose
 * normal is a fairy tale anyway, that makes grey bushes. So: turn the normal towards us, and shine less.
 */
export const LEAF_SHINE = /* glsl */ `
  {
    vec3 toEye = normalize(vViewPosition);
    normal = normalize(normal + toEye * max(0.0, 0.35 - dot(normal, toEye)));
  }
  #include <lights_physical_fragment>
  material.roughness = max(material.roughness, 0.8 - SHINE * 0.8);
  material.specularColor *= SHINE;
  material.specularColorBlended *= SHINE;
  material.specularF90 = SHINE;`;

export const PACKED_ROUGHNESS = /* glsl */ `
  vec3 bumps = texture2D(normalMap, vNormalMapUv).xyz;
  float roughnessFactor = roughness * bumps.z;`;

export const PACKED_NORMAL = /* glsl */ `
  vec2 tilt = (bumps.xy * 2.0 - 1.0) * normalScale;
  normal = normalize(tbn * vec3(tilt, sqrt(max(0.05, 1.0 - dot(tilt, tilt)))));`;

/** After Three.js went through the lights, `directLight` still holds the last one: the sun, shadow included. */
const SHINE_THROUGH = /* glsl */ `
  #if NUM_DIR_LIGHTS > 0
  if (vThinGlow.x > 0.0) {
    float behind = saturate(-dot(normal, directLight.direction) * 0.8 + 0.2);
    float towards = pow(saturate(-dot(geometryViewDir, directLight.direction)), 3.0);
    vec3 filtered = material.diffuseColor * mix(vec3(1.0), vec3(1.7, 1.45, 0.55), vThinGlow.x * step(material.diffuseColor.r, material.diffuseColor.g));
    reflectedLight.directDiffuse += directLight.color * filtered * vThinGlow.x * behind * (0.35 + 0.65 * towards) * RECIPROCAL_PI;
  }
  #endif`;
