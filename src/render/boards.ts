import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { texture } from './assets';
import surfaceUrl from '../assets/people/boards_surface.webp';
import colourUrl from '../assets/people/boards.webp';

/** Which of the three painted decks, and the two colours of the owner. */
export interface Paint { design: number; first: THREE.Color; second: THREE.Color }

/** How high your feet are when you stand on the middle of a board. */
export const DECK = 0.108;
const LONG = 2.05;
const HALF = 0.268; // the widest place, from the middle
const STRIP = 208 / 1024; // the picture has five strips, see tools/bake_boards.py: three decks, a bottom, a towel
const BOTTOM = 3;
const TOWEL = 4;

const pictures = { colour: texture(colourUrl, { colour: true, repeat: false }), surface: texture(surfaceUrl, { repeat: false }) };

/** The outline: 0 tail .. 1 nose. The same as in tools/bake_boards.py. */
function halfWidth(t: number) {
  if (t > 0.54) return HALF * Math.max(0, 1 - ((t - 0.54) / 0.46) ** 2.2) ** 0.72;
  return HALF * (1 - 0.55 * ((0.54 - t) / 0.54) ** 2.2);
}
/** Seen from the side: nose and tail curve up... */
const rocker = (t: number) => 0.15 * Math.max(0, (t - 0.42) / 0.58) ** 2.3 + 0.045 * Math.max(0, (0.42 - t) / 0.42) ** 2;
/** ...and it is thickest under your chest. */
const thickness = (t: number) => 0.062 * (1 - 0.72 * Math.abs((t - 0.5) / 0.5) ** 2.4);

/** Built pointing along +Z, deck facing +Y, the middle at the origin. */
function boardShape() {
  const along = 22; // slices
  const round = 7; // steps from rail to rail
  const deck: THREE.Vector3[] = [];
  const under: THREE.Vector3[] = [];
  const uvDeck: number[] = [];
  const uvUnder: number[] = [];
  for (let i = 0; i <= along; i++) {
    const t = (1 - Math.cos((i / along) * Math.PI)) / 2; // more slices at the ends, where it curves most
    const w = Math.max(0.004, halfWidth(t) * (i === 0 ? 0.86 : 1)); // the corners of the tail are rounded
    const thick = thickness(t);
    const y = rocker(t) + DECK - 0.062;
    for (let k = 0; k <= round; k++) {
      const a = (k / round) * Math.PI;
      const x = w * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.75;
      const fat = Math.sin(a);
      deck.push(new THREE.Vector3(x, y + thick * (0.42 + 0.58 * fat ** 0.8), (t - 0.5) * LONG));
      under.push(new THREE.Vector3(x, y + thick * 0.42 * (1 - fat ** 0.45), (t - 0.5) * LONG));
      const across = 0.5 - x / 0.56;
      uvDeck.push(t, 1 - across * STRIP);
      uvUnder.push(t, 1 - (BOTTOM + across) * STRIP);
    }
  }
  const surface = (points: THREE.Vector3[], uv: number[], up: boolean) => {
    const index: number[] = [];
    for (let i = 0; i < along; i++) {
      for (let k = 0; k < round; k++) {
        const a = i * (round + 1) + k;
        const [b, c, d] = [a + 1, a + round + 1, a + round + 2];
        index.push(...(up ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
      }
    }
    const shape = new THREE.BufferGeometry().setFromPoints(points).setIndex(index);
    shape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    shape.computeVertexNormals();
    return shape;
  };
  const shapes = [surface(deck, uvDeck, true), surface(under, uvUnder, false)];
  roundRails(shapes[0].attributes.normal, shapes[1].attributes.normal, round + 1);
  shapes.push(fin(0, -0.80, 0, 0.11), fin(0.135, -0.60, 0.05, 0.10), fin(-0.135, -0.60, -0.05, 0.10));
  return whole(shapes);
}

/** Deck and bottom share the edge, so they share its normals too: then it looks round. */
function roundRails(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, b: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, row: number) {
  const n = new THREE.Vector3();
  const m = new THREE.Vector3();
  for (let i = 0; i < a.count; i++) {
    if (i % row !== 0 && i % row !== row - 1) continue;
    n.fromBufferAttribute(a, i).add(m.fromBufferAttribute(b, i)).normalize();
    a.setXYZ(i, n.x, n.y, n.z);
    b.setXYZ(i, n.x, n.y, n.z);
  }
}

/** A swept-back fin under the tail, standing at (x, z) and turned in a little. */
function fin(x: number, z: number, toeIn: number, tall: number) {
  const outline = new THREE.Shape();
  outline.moveTo(0.055, 0);
  outline.quadraticCurveTo(0.02, -tall * 0.75, -0.075, -tall);
  outline.quadraticCurveTo(-0.045, -tall * 0.45, -0.055, 0);
  const shape = new THREE.ExtrudeGeometry(outline, { depth: 0.007, bevelEnabled: false, curveSegments: 4 });
  shape.translate(0, 0, -0.0035).rotateY(-Math.PI / 2 + toeIn);
  shape.translate(x, rocker(0.5 + z / LONG) + DECK - 0.056, z);
  const uv = shape.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.36, 1 - (BOTTOM + 0.29) * STRIP); // a plain spot in the second colour
  return mergeVertices(shape);
}

/** A towel on the sand, not quite flat. Its middle at the origin, long side along Z. */
function towelShape() {
  const shape = new THREE.PlaneGeometry(0.95, 2, 6, 12).rotateX(-Math.PI / 2);
  const { position, uv } = shape.attributes;
  const strip = 1 - TOWEL * STRIP;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    position.setY(i, 0.022 + 0.012 * Math.sin(x * 9 + z * 5) * Math.cos(z * 7) + 0.008 * Math.sin(z * 17 + x * 3));
    uv.setXY(i, z / 2 + 0.5, strip * (0.02 + 0.96 * (x / 0.95 + 0.5)));
  }
  shape.computeVertexNormals();
  return whole([shape]);
}

/** One shape out of several. `aDeck` marks the corners whose picture depends on the design. */
function whole(shapes: THREE.BufferGeometry[]) {
  const shape = mergeGeometries(shapes);
  const count = shape.attributes.position.count;
  const deck = shapes.length > 1 ? shapes[0].attributes.position.count : 0;
  shape.setAttribute('aDeck', new THREE.Float32BufferAttribute(Array.from({ length: count }, (_, i) => (i < deck ? 1 : 0)), 1));
  return shape;
}

/** One material for boards and towels. Every one of them has its own two colours. */
const material = new THREE.MeshStandardMaterial({ map: pictures.colour, roughnessMap: pictures.surface, side: THREE.DoubleSide });
material.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 aFirst, aSecond;\nattribute float aDeck, aDesign;\nvarying vec3 vFirst, vSecond;')
    .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv.y -= aDeck * aDesign * ${STRIP.toFixed(6)};\nvFirst = aFirst;\nvSecond = aSecond;`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vFirst, vSecond;')
    .replace('#include <map_fragment>', `#include <map_fragment>
      vec4 paint = texture2D(roughnessMap, vMapUv); // where to dye, how rough
      diffuseColor.rgb *= mix(vec3(1.0), vFirst, paint.r) * mix(vec3(1.0), vSecond, paint.b);`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * paint.g;');
};
material.customProgramCacheKey = () => 'board';

function painted(shape: THREE.BufferGeometry, paints: Paint[]) {
  const own = shape.clone();
  const list = (values: number[], size: number) => new THREE.InstancedBufferAttribute(new Float32Array(values), size);
  own.setAttribute('aFirst', list(paints.flatMap((p) => p.first.toArray()), 3));
  own.setAttribute('aSecond', list(paints.flatMap((p) => p.second.toArray()), 3));
  own.setAttribute('aDesign', list(paints.map((p) => p.design), 1));
  const mesh = new THREE.InstancedMesh(own, material, paints.length);
  mesh.frustumCulled = false; // the shape alone does not say where they are
  mesh.receiveShadow = true;
  return mesh;
}

/** Surfboards, one per paint job. Place them with `setMatrixAt`. */
export function makeBoards(paints: Paint[]) {
  const mesh = painted(boardShape(), paints);
  mesh.castShadow = true;
  return mesh;
}

/** Beach towels, white until you `repaint` them. */
export const makeTowels = (count: number) => painted(towelShape(), Array.from({ length: count }, () => ({ design: 0, first: WHITE, second: WHITE })));
const WHITE = new THREE.Color('#ffffff');

export function repaint(mesh: THREE.InstancedMesh, i: number, first: THREE.Color, second: THREE.Color) {
  mesh.geometry.attributes.aFirst.setXYZ(i, first.r, first.g, first.b).needsUpdate = true;
  mesh.geometry.attributes.aSecond.setXYZ(i, second.r, second.g, second.b).needsUpdate = true;
}
