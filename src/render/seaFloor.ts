import * as THREE from 'three';
import rockUrl from '../assets/sea/rock.webp';
import sandBumpsUrl from '../assets/sea/sand_n.webp';
import sandUrl from '../assets/sea/sand.webp';
import { tuning } from '../tuning';
import { texture } from './assets';
import { joined, skin } from './loft';
import { drawMap, floorAt, FROM, TILE, TO } from './reefMap';
import { Reef } from './reef';
import { litBySea } from './underwaterLight';

const ROWS = 24; // along one piece of coast
/** Pieces drawn each way: far along the shallows from above, much less under water. */
const REACH = 2;

/** Lines across the bottom, metres out: close together where you can see them well. */
const LINES = (() => {
  const lines = [FROM, 3.5, 6, 8.5, 11, 14, 17.5];
  for (let out = 21; out < 60; out += 5) lines.push(out);
  for (let out = 60; out < TO; out += 9) lines.push(out);
  return [...lines, 360, 400, 480, 600, 700];
})();

/** The bottom of the sea: rippled sand, rubble and the reef. */
export class SeaFloor {
  readonly group = new THREE.Group();
  private sand: THREE.InstancedMesh;
  private reef = new Reef();

  constructor() {
    this.sand = new THREE.InstancedMesh(makeFloor(), sandMaterial(drawMap(this.reef.places)), REACH * 2 + 1);
    const place = new THREE.Matrix4();
    for (let i = 0; i <= REACH * 2; i++) {
      const k = Math.ceil(i / 2) * (i % 2 ? 1 : -1); // 0, 1, -1, 2, -2: the nearest ones first
      this.sand.setMatrixAt(i, place.makeTranslation(0, 0, k * TILE));
    }
    this.sand.frustumCulled = false;
    this.sand.receiveShadow = true;
    this.group.add(this.sand, this.reef.group);
  }

  /** `shore` is where the waterline is in the scene, `eye` the camera in the un-mirrored scene, `under`: is it under water? */
  update(shore: number, eye: THREE.Vector3, under: boolean) {
    this.sand.position.set(shore, 0, Math.round(eye.z / TILE) * TILE);
    this.sand.count = under ? 3 : REACH * 2 + 1;
    this.reef.update(shore, eye, under);
  }
}

function makeFloor() {
  const rings = Array.from({ length: ROWS + 1 }, (_, r) => LINES.map((out) => {
    const z = (r / ROWS - 0.5) * TILE;
    return new THREE.Vector3(-out, floorAt(out, z), z);
  }));
  return joined([skin(rings, (r, i) => [(LINES[i] - FROM) / (TO - FROM), r / ROWS])]);
}

/**
 * Sand painted at two scales at once, so you never see the picture repeat. `uv` is the
 * place on the reef map, which mixes in rubble and darkens the foot of the rocks.
 */
function sandMaterial(map: THREE.Texture) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.96 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      tSand: { value: texture(sandUrl, { colour: true }) },
      tRubble: { value: texture(rockUrl, { colour: true }) },
      tRipples: { value: texture(sandBumpsUrl) },
      tReefMap: { value: map },
      uRipples: { value: new THREE.Vector2(tuning.under.ripples, tuning.under.dunes) },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSand, vReefMap;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSand = position.xz;\nvReefMap = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `
        #include <common>
        uniform sampler2D tSand, tRubble, tRipples, tReefMap;
        uniform vec2 uRipples;
        varying vec2 vSand, vReefMap;`)
      .replace('#include <map_fragment>', /* glsl */ `
        // One picture is 3.2 m of sand. Every size has to fit a whole number of times into ${TILE} m.
        vec2 near = vSand / 3.2, wide = vec2(vSand.x + vSand.y, vSand.y - vSand.x) / 40.0;
        vec4 reef = texture2D(tReefMap, vReefMap);
        vec3 grains = texture2D(tSand, near).rgb;
        vec3 rubble = texture2D(tRubble, vSand / 4.0).rgb;
        // Sand lies deeper in the hollows of the rubble.
        float bare = smoothstep(0.35, 0.65, reef.r + (dot(rubble, vec3(0.6)) - 0.35) * 0.8);
        // Where the beach begins, the sand thins out patch by patch.
        // Only there: anywhere else a bright grain would become a black hole.
        float begun = -vSand.x - ${FROM.toFixed(1)};
        if (begun < 9.0 && smoothstep(0.0, 9.0, begun) < (dot(grains, vec3(0.9)) - 0.65) * 0.7) discard;
        diffuseColor.rgb = mix(grains, rubble * 1.3, bare * 0.85) * mix(0.35, 1.0, reef.g);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec2 small = texture2D(tRipples, near).xy * 2.0 - 1.0;
        vec4 large = texture2D(tRipples, wide);
        // Gently: steep ripples have black shadow sides, and those look like lines drawn on the bottom.
        vec2 slope = small * uRipples.x + (large.xy * 2.0 - 1.0) * uRipples.y;
        // The bottom is nearly flat, so its own X and Z will do as directions.
        vec3 tilt = vec3(slope.x * uSeaPlace.z, 0.0, -slope.y);
        normal = normalize(normal + (viewMatrix * vec4(tilt, 0.0)).xyz);`);
  };
  material.customProgramCacheKey = () => 'sand';
  return litBySea(material);
}
