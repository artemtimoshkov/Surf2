import * as THREE from 'three';
import { tuning } from '../tuning';
import { numbers, texture } from './assets';
import { BONES, type Joints } from './skeleton';

/** Everybody in the game. The first is you. Made by tools/bake_people.py. */
export type Who = 'you' | 'kai' | 'maya' | 'finn' | 'lani' | 'rosa' | 'otto' | 'zoe' | 'sam' | 'ines' | 'ravi' | 'moana' | 'sofia' | 'amara' | 'freya' | 'mei' | 'asha' | 'nora' | 'luna' | 'iris' | 'henri' | 'lars';

/** What is in the .json files. Long lists of numbers are packed as text. */
interface Baked {
  corners: number;
  size: number; // this many steps to the metre
  place: string; // x, y, z, and how loosely it hangs
  normal: string; // x, y, z, and how much sky it sees
  uv: string;
  bones: string;
  weights: string;
  near: string; // triangles of the good version
  far: string; // and of the simple one
  joints: Joints;
  tall: number;
  holes: boolean; // hair and lace: does the picture have see-through parts?
  dyes: [string, string];
}

const files = import.meta.glob<string>('../assets/people/*.json', { query: '?url', import: 'default', eager: true });
const pictures = import.meta.glob<string>('../assets/people/*.webp', { query: '?url', import: 'default', eager: true });
const file = (list: Record<string, string>, name: string) => list[`../assets/people/${name}`];

const EVEN = 1.78; // everybody is baked this tall, see bake_people.py

/** One person's shape and pictures, unpacked. */
export class Body {
  readonly joints: Joints;
  /** Taller or shorter than the baked shape. */
  readonly stretch: number;
  readonly dyes: THREE.Color[];
  readonly holes: boolean;
  readonly near: THREE.BufferAttribute;
  readonly far: THREE.BufferAttribute;
  readonly attributes: Record<string, THREE.BufferAttribute>;
  readonly pictures: { colour: THREE.Texture; surface: THREE.Texture; bumps: THREE.Texture };

  constructor(readonly who: Who, baked: Baked) {
    this.joints = baked.joints;
    this.stretch = baked.tall / EVEN;
    this.dyes = baked.dyes.map((c) => new THREE.Color(c));
    this.holes = baked.holes;
    const n = baked.corners;
    const place = new Int16Array(unpack(baked.place));
    const normal = new Int8Array(unpack(baked.normal));
    const at = new Float32Array(n * 3);
    const soft = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) at[i * 3 + k] = place[i * 4 + k] / baked.size;
      soft[i * 2] = normal[i * 4 + 3] / 127;
      soft[i * 2 + 1] = place[i * 4 + 3] / 32767;
    }
    this.attributes = {
      position: new THREE.BufferAttribute(at, 3),
      normal: new THREE.BufferAttribute(normal, 4, true),
      uv: new THREE.BufferAttribute(new Uint16Array(unpack(baked.uv)), 2, true),
      aSoft: new THREE.BufferAttribute(soft, 2),
      aBones: new THREE.BufferAttribute(new Uint8Array(unpack(baked.bones)), 4),
      aWeights: new THREE.BufferAttribute(new Uint8Array(unpack(baked.weights)), 4, true),
    };
    this.near = new THREE.BufferAttribute(new Uint16Array(unpack(baked.near)), 1);
    this.far = new THREE.BufferAttribute(new Uint16Array(unpack(baked.far)), 1);
    const picture = (end: string, colour = false) => texture(file(pictures, `${who}${end}.webp`), { colour, repeat: false });
    this.pictures = { colour: picture('', true), surface: picture('_surface'), bumps: picture('_bumps') };
  }
}

function unpack(text: string) {
  const letters = atob(text);
  const bytes = new Uint8Array(letters.length);
  for (let i = 0; i < letters.length; i++) bytes[i] = letters.charCodeAt(i);
  return bytes.buffer;
}

const NAMES: Who[] = ['you', 'kai', 'maya', 'finn', 'lani', 'rosa', 'otto', 'zoe', 'sam', 'ines', 'ravi', 'moana', 'sofia', 'amara', 'freya', 'mei', 'asha', 'nora', 'luna', 'iris', 'henri', 'lars'];
const loaded = await Promise.all(NAMES.map(async (who) => new Body(who, await numbers<Baked>(file(files, `${who}.json`)))));
export const bodies = Object.fromEntries(loaded.map((b) => [b.who, b])) as Record<Who, Body>;

/** Somebody to draw. */
export class Person {
  /** Which row of the bone picture is theirs. Several people may share one: then they strike the same pose. */
  row = 0;
  visible = true;
  readonly place = new THREE.Vector3();
  yaw = 0;
  /** How steep the ground is they lie on: up per metre along x and along z. */
  readonly slope = new THREE.Vector2();
  size = 1;
  wet = 0;
  /** How much they sway by themselves, for people with a fixed pose. */
  sway = 0;
  phase = 0;
  readonly dyes: [THREE.Color, THREE.Color];

  constructor(public body: Body, dyes: THREE.Color[] = body.dyes) {
    this.dyes = [dyes[0].clone(), dyes[1].clone()];
  }
}

const ROOM = 4; // metres around somebody that count as them. Generous, because the camera moves once more before we draw
const NUMBERS = BONES.length * 12; // per person: every bone is 3 rows of 4
const life = { value: 0 }; // seconds, shared by all shaders

/** Everybody breathes on the same clock. */
export function breathe(time: number) {
  life.value = time;
}

interface Troop { body: Body; mesh: THREE.Mesh; geometry: THREE.InstancedBufferGeometry; near: boolean; lists: THREE.InstancedBufferAttribute[]; count: number }

/**
 * Draws a group of people. Everybody with the same body is drawn in one go, twice: the good shape for those close by,
 * a simple one for the rest. The poses travel to the graphics chip as a small picture, one row per person.
 */
export class Bodies {
  readonly group = new THREE.Group();
  /** The bones of everybody, see `Skeleton.write`. Set `moved` after changing it. */
  readonly bones: Float32Array;
  private picture: THREE.DataTexture;
  private troops: Troop[] = [];
  private ahead = new THREE.Vector3();
  private seen = new THREE.Vector3();
  private view = new THREE.Frustum();
  /** 1 = only arms and legs: for when you look out of its eyes. The shadow keeps the rest. */
  readonly bodiless = { value: 0 };
  private lens = new THREE.Matrix4();
  private around = new THREE.Sphere();

  /** `rows` = how many different poses there are. `cast` = every body anybody in here can have. */
  constructor(readonly people: Person[], cast: Body[], rows = people.length, private onlyNear = false) {
    this.bones = new Float32Array(rows * NUMBERS);
    this.picture = new THREE.DataTexture(this.bones, NUMBERS / 4, rows, THREE.RGBAFormat, THREE.FloatType);
    this.picture.needsUpdate = true;
    for (const body of cast) {
      this.troop(body, true);
      if (!onlyNear) this.troop(body, false);
    }
  }

  /** Where in `bones` a row starts. */
  offset(row: number) {
    return row * NUMBERS;
  }

  moved() {
    this.picture.needsUpdate = true;
  }

  /** Sort everybody by how far they are from the camera. `origin` is where our group stands in the scene. */
  update(camera: THREE.Camera, origin: THREE.Vector3) {
    const { near, behind } = tuning.people;
    const eye = camera.position;
    camera.getWorldDirection(this.ahead);
    this.view.setFromProjectionMatrix(this.lens.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const troop of this.troops) troop.count = 0;
    for (const p of this.people) {
      if (!p.visible) continue;
      this.seen.copy(p.place).add(origin).sub(eye);
      if (!this.onlyNear && this.seen.dot(this.ahead) < -behind) continue;
      const close = this.onlyNear || this.seen.lengthSq() < near * near;
      if (!close && !this.view.intersectsSphere(this.around.set(this.seen.add(eye), ROOM))) continue; // those close by may still throw a shadow into the picture
      for (const troop of this.troops) if (troop.body === p.body && troop.near === close) this.add(troop, p);
    }
    for (const { mesh, geometry, lists, count } of this.troops) {
      mesh.visible = count > 0;
      geometry.instanceCount = count;
      if (count > 0) for (const list of lists) list.needsUpdate = true;
    }
  }

  private add(troop: Troop, p: Person) {
    const [place, turn, dyeA, dyeB, slope] = troop.lists;
    const i = troop.count++;
    place.setXYZW(i, p.place.x, p.place.y, p.place.z, p.row);
    turn.setXYZW(i, Math.cos(p.yaw), Math.sin(p.yaw), p.size, p.phase);
    dyeA.setXYZW(i, p.dyes[0].r, p.dyes[0].g, p.dyes[0].b, p.wet);
    dyeB.setXYZW(i, p.dyes[1].r, p.dyes[1].g, p.dyes[1].b, p.sway);
    slope.setXY(i, p.slope.x, p.slope.y);
  }

  private troop(body: Body, near: boolean) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(near ? body.near : body.far);
    for (const [name, list] of Object.entries(body.attributes)) geometry.setAttribute(name, list);
    const lists = ['aPlace', 'aTurn', 'aDyeA', 'aDyeB', 'aSlope'].map((name) => {
      const size = name === 'aSlope' ? 2 : 4;
      const list = new THREE.InstancedBufferAttribute(new Float32Array(this.people.length * size), size).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, list);
      return list;
    });
    const mesh = new THREE.Mesh(geometry, bodyMaterial(body, this.picture, this.bodiless));
    mesh.frustumCulled = false; // the shape alone does not say where people are
    mesh.receiveShadow = true;
    mesh.castShadow = near;
    if (near) mesh.customDepthMaterial = shadowMaterial(this.picture);
    if (near && !this.onlyNear) {
      // Nobody can tell that the shadows of the others come from the simple shape.
      mesh.onBeforeShadow = () => void geometry.setIndex(body.far);
      mesh.onAfterShadow = () => void geometry.setIndex(body.near);
    }
    this.troops.push({ body, mesh, geometry, near, lists, count: 0 });
    this.group.add(mesh);
  }
}

// ---------------------------------------------------------------- shaders

const VERTEX_TOP = /* glsl */ `
  attribute vec4 aPlace, aTurn, aDyeA, aDyeB, aBones, aWeights;
  attribute vec2 aSoft, aSlope;
  uniform highp sampler2D uBones;
  uniform float uLife;
  vec4 bodyRow[3]; // where the bones take this corner

  void findBones() {
    for (int row = 0; row < 3; row++) {
      bodyRow[row] = vec4(0.0);
      for (int i = 0; i < 4; i++) bodyRow[row] += aWeights[i] * texelFetch(uBones, ivec2(int(aBones[i]) * 3 + row, int(aPlace.w)), 0);
    }
  }
  vec3 turned(vec3 v) { // the person as a whole, about the vertical
    return vec3(v.x * aTurn.x + v.z * aTurn.y, v.y, v.z * aTurn.x - v.x * aTurn.y);
  }
  vec3 bodyNormal(vec3 n) {
    return turned(vec3(dot(bodyRow[0].xyz, n), dot(bodyRow[1].xyz, n), dot(bodyRow[2].xyz, n)));
  }
  vec3 bodyPoint(vec3 p, vec3 n) {
    // Breathing: the chest (bone 2) fills up. Cloth and hair flutter a little.
    float chest = dot(aWeights, vec4(equal(aBones, vec4(2.0))));
    p += n * chest * 0.006 * sin(uLife * 1.9 + aTurn.w);
    p.xz += aSoft.y * 0.014 * vec2(sin(uLife * 4.3 + p.y * 11.0 + aTurn.w), cos(uLife * 3.7 + p.x * 9.0 + aTurn.w));
    vec4 at = vec4(p, 1.0);
    vec3 posed = vec3(dot(bodyRow[0], at), dot(bodyRow[1], at), dot(bodyRow[2], at));
    // People with a fixed pose shift their weight: the higher up, the more.
    float high = max(0.0, posed.y - 0.25) * aDyeB.w;
    posed.x += high * 0.022 * sin(uLife * 0.9 + aTurn.w);
    posed.z += high * 0.018 * sin(uLife * 0.6 + aTurn.w * 2.0);
    posed = turned(posed * aTurn.z);
    posed.y += dot(posed.xz, aSlope);
    return posed + aPlace.xyz;
  }`;

const skinned = (shader: THREE.WebGLProgramParametersWithUniforms, bones: THREE.Texture) => {
  shader.uniforms.uBones = { value: bones };
  shader.uniforms.uLife = life;
};

/** Shadows are drawn with another material, which has to know the pose as well. */
function shadowMaterial(bones: THREE.Texture) {
  const material = new THREE.MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    skinned(shader, bones);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_TOP}`)
      .replace('#include <begin_vertex>', 'findBones();\nvec3 transformed = bodyPoint(position, normal);');
  };
  material.customProgramCacheKey = () => 'body shadow';
  return material;
}

const FRAGMENT_COLOUR = /* glsl */ `
  if (vTrunk * uBodiless > 0.5) discard;
  #include <map_fragment>
  vec4 bodySurface = texture2D(roughnessMap, vMapUv); // where to dye, how rough
  vec3 bodyBumps = texture2D(normalMap, vMapUv).xyz; // bumps, and where it is skin
  float skin = bodyBumps.z;
  diffuseColor.rgb *= mix(vec3(1.0), vDyeA, bodySurface.r) * mix(vec3(1.0), vDyeB, bodySurface.b);
  diffuseColor.rgb *= mix(1.0, mix(0.66, 0.92, skin), vWet); // wet cloth is darker`;

const FRAGMENT_ROUGHNESS = /* glsl */ `
  float roughnessFactor = roughness * bodySurface.g;
  roughnessFactor = mix(roughnessFactor, roughnessFactor * mix(0.62, 0.55, skin), vWet);`;

const FRAGMENT_NORMAL = /* glsl */ `
  vec3 mapN = vec3(bodyBumps.xy * 2.0 - 1.0, 0.0);
  mapN.z = sqrt(max(0.05, 1.0 - dot(mapN.xy, mapN.xy)));
  mapN.xy *= normalScale;
  normal = normalize(tbn * mapN);`;

/** Light goes into skin and comes out next to where it went in, reddish: soft warm edges between light and shade. */
const FRAGMENT_LIGHT = /* glsl */ `
  #if NUM_DIR_LIGHTS > 0
    float towards = dot(normal, directionalLights[0].direction);
    float around = saturate((towards + 0.45) / 1.45) - saturate(towards);
    reflectedLight.directDiffuse += skin * around * directLight.color * diffuseColor.rgb * vec3(0.30, 0.09, 0.05);
  #endif
  // In the shade skin still glows a little by itself. Cloth and hair do not mirror the sky the way skin does.
  // Without a trunk you look into your own sleeves. Lit like the outside, nobody notices.
  if (uBodiless > 0.5 && !gl_FrontFacing) reflectedLight.indirectDiffuse *= 2.6 / vAo;
  reflectedLight.indirectDiffuse *= vAo * mix(vec3(1.12), vec3(1.62, 1.30, 1.10), skin);
  reflectedLight.indirectSpecular *= vAo * vAo * mix(0.45, 0.85, skin);
  reflectedLight.directDiffuse *= mix(1.0, vAo, 0.35);
  reflectedLight.directSpecular *= mix(1.0, vAo, 0.7);`;

/**
 * Smooth edges look at several places in a pixel, but texture and colours are read in its middle. At the edge of a very
 * thin triangle the middle is outside of it: that gave white dots in the hair. `centroid` keeps it inside.
 */
const inside = (chunk: string) => chunk.replaceAll('varying vec', 'centroid varying vec');

function bodyMaterial(body: Body, bones: THREE.Texture, bodiless: THREE.IUniform) {
  const material = new THREE.MeshStandardMaterial({
    map: body.pictures.colour, normalMap: body.pictures.bumps, roughnessMap: body.pictures.surface,
    side: THREE.DoubleSide, alphaTest: body.holes ? 0.45 : 0, alphaToCoverage: body.holes,
  });
  material.onBeforeCompile = (shader) => {
    skinned(shader, bones);
    shader.uniforms.uBodiless = bodiless;
    shader.vertexShader = shader.vertexShader
      .replace('#include <uv_pars_vertex>', inside(THREE.ShaderChunk.uv_pars_vertex))
      .replace('#include <normal_pars_vertex>', inside(THREE.ShaderChunk.normal_pars_vertex))
      .replace('#include <common>', `#include <common>\n${VERTEX_TOP}\nvarying vec3 vDyeA, vDyeB;\ncentroid varying float vAo;\nvarying float vWet, vTrunk;`)
      .replace('#include <beginnormal_vertex>', 'findBones();\nvec3 objectNormal = bodyNormal(normal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = bodyPoint(position, normal);\nvDyeA = aDyeA.rgb;\nvDyeB = aDyeB.rgb;\nvWet = aDyeA.w;\nvAo = aSoft.x;\n// From the spine up to the hair: bones 1 to 7, and the other shoulder, 16.\nvTrunk = dot(aWeights, step(0.5, aBones) * step(aBones, vec4(7.5)) + vec4(equal(aBones, vec4(16.0))));');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBodiless;\nvarying vec3 vDyeA, vDyeB;\ncentroid varying float vAo;\nvarying float vWet, vTrunk;')
      .replace('#include <uv_pars_fragment>', inside(THREE.ShaderChunk.uv_pars_fragment))
      .replace('#include <normal_pars_fragment>', inside(THREE.ShaderChunk.normal_pars_fragment))
      .replace('#include <map_fragment>', FRAGMENT_COLOUR)
      .replace('#include <roughnessmap_fragment>', FRAGMENT_ROUGHNESS)
      .replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL)
      .replace('#include <aomap_fragment>', FRAGMENT_LIGHT);
  };
  material.customProgramCacheKey = () => 'body';
  return material;
}
