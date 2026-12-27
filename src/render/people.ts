import * as THREE from 'three';
import { chatters, sitters, sunbathers } from '../wave/beach';
import { makeCup } from './shacks';
import { propRow, type ShoreRow } from './shoreRow';
import { weld } from './shapes';

const list = (...colors: string[]) => colors.map((c) => new THREE.Color(c));
const SKINS = list('#e9a873', '#8d5a3a', '#f3c69b', '#6f4428', '#d79a6a');
const CLOTHES = list('#ff7a5c', '#4aa8ff', '#ffd45c', '#59cfa0', '#b48cff', '#ff8fc0', '#ffffff');
const TOWARDS_SEA = -Math.PI / 2;

type Point = [number, number, number];
type Part = [THREE.BufferGeometry, THREE.ColorRepresentation];

/**
 * People chilling on the beach. Where they are is decided in beach.ts. Everybody in
 * the same pose shares one shape, in two halves: skin and clothes. Each half gets its
 * own list of colours, so they still all look different.
 */
export class People {
  readonly group = new THREE.Group();
  private rows: ShoreRow[] = [];
  private time = { value: 0 };

  constructor() {
    const material = this.breathing();
    const add = (pose: { skin: Part[]; clothes: Part[] }, row: typeof sitters, count: number, wobble: number) => {
      const turn = (id: number, d: THREE.Object3D) => (d.rotation.y = TOWARDS_SEA + Math.sin(id * 7.7) * wobble);
      for (const [parts, tints] of [[pose.skin, SKINS], [pose.clothes, CLOTHES]] as const) {
        const half = propRow(weld(parts), count, row, turn, tints);
        half.mesh.material = material;
        this.rows.push(half);
        this.group.add(half.mesh);
      }
    };
    add(lying(), sunbathers, 50, 0.4);
    add(sitting(), sitters, 24, 0.5);
    add(chatting(), chatters, 8, 3);
  }

  update(shore: number, z: number, time: number) {
    this.time.value = time;
    for (const row of this.rows) row.update(shore, z);
  }

  /** The higher up, the more it sways: just enough to see that they are alive. */
  private breathing() {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uChill = this.time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uChill;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float who = instanceMatrix[3].z;
          float loose = max(0.0, position.y - 0.4);
          transformed.x += loose * 0.05 * sin(uChill * 1.1 + who);
          transformed.z += loose * 0.04 * sin(uChill * 0.7 + who * 2.0);`,
        );
    };
    return material;
  }
}

// --- The poses. Everybody looks along +Z. White parts take the colour from the lists above.

const HAIR = '#5a3a2a';
const SHADES = '#1b1b26';

/** A limb from here to there. */
function bar(from: Point, to: Point, radius: number, end = radius): THREE.BufferGeometry {
  const a = new THREE.Vector3(...from);
  const along = new THREE.Vector3(...to).sub(a);
  return new THREE.CylinderGeometry(end, radius, along.length(), 6)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize()))
    .translate(a.x + along.x / 2, a.y + along.y / 2, a.z + along.z / 2);
}
const ball = (r: number, [x, y, z]: Point, flat = 1) => new THREE.IcosahedronGeometry(r, 1).scale(1, flat, 1).translate(x, y, z);

/** On a towel, hands behind the head, one knee up. */
function lying() {
  const skin: Part[] = [
    [bar([0, 0.24, -0.1], [0, 0.27, -0.72], 0.2, 0.25), '#ffffff'],
    [ball(0.24, [0, 0.32, -1.12]), '#ffffff'],
    [ball(0.25, [0, 0.3, -1.2], 0.9), HAIR],
    [new THREE.BoxGeometry(0.36, 0.07, 0.1).translate(0, 0.54, -1.06), SHADES],
    [bar([0.13, 0.22, 0], [0.16, 0.2, 1.1], 0.11, 0.08), '#ffffff'],
    [bar([-0.13, 0.22, 0], [-0.17, 0.66, 0.5], 0.11, 0.09), '#ffffff'],
    [bar([-0.17, 0.66, 0.5], [-0.17, 0.12, 0.85], 0.09, 0.07), '#ffffff'],
  ];
  for (const side of [-1, 1]) {
    skin.push([bar([side * 0.24, 0.26, -0.68], [side * 0.58, 0.22, -0.98], 0.08), '#ffffff']);
    skin.push([bar([side * 0.58, 0.22, -0.98], [side * 0.16, 0.2, -1.2], 0.07), '#ffffff']);
  }
  const clothes: Part[] = [
    [new THREE.BoxGeometry(1.35, 0.06, 2.9).translate(0, 0.05, -0.1), '#ffffff'],
    [new THREE.BoxGeometry(1.36, 0.065, 0.25).translate(0, 0.05, 0.9), '#9aa0a8'],
    [new THREE.BoxGeometry(1.36, 0.065, 0.25).translate(0, 0.05, -1.2), '#9aa0a8'],
    [bar([0, 0.24, 0.1], [0, 0.25, -0.22], 0.24), '#d8d8e0'],
  ];
  return { skin, clothes };
}

/** Leaning back on both hands, looking at the waves. */
function sitting() {
  const skin: Part[] = [
    [ball(0.24, [0, 1.3, -0.14]), '#ffffff'],
    [ball(0.25, [0, 1.36, -0.21], 0.9), HAIR],
    [bar([0, 0.95, -0.2], [0, 1.15, -0.16], 0.09), '#ffffff'],
  ];
  for (const side of [-1, 1]) {
    skin.push([bar([side * 0.14, 0.2, 0.05], [side * 0.18, 0.6, 0.55], 0.12, 0.09), '#ffffff']);
    skin.push([bar([side * 0.18, 0.6, 0.55], [side * 0.18, 0.08, 0.95], 0.09, 0.08), '#ffffff']);
    skin.push([bar([side * 0.26, 0.9, -0.2], [side * 0.46, 0.05, -0.62], 0.08, 0.07), '#ffffff']);
  }
  const clothes: Part[] = [
    [bar([0, 0.2, 0], [0, 0.98, -0.2], 0.23, 0.26), '#ffffff'],
    [ball(0.26, [0, 0.2, 0.02], 0.8), '#b8bcc6'],
    [new THREE.CylinderGeometry(0.46, 0.46, 0.04, 10).translate(0, 1.44, -0.16), '#fff1cf'],
    [new THREE.CylinderGeometry(0.2, 0.26, 0.2, 8).translate(0, 1.54, -0.16), '#fff1cf'],
  ];
  return { skin, clothes };
}

/** Two of them, face to face, one with a shake. */
function chatting() {
  const skin: Part[] = [];
  const clothes: Part[] = [];
  for (const who of [-1, 1]) {
    const x = who * 0.72;
    const face = -who; // towards the other one
    skin.push([ball(0.24, [x, 1.95, 0]), '#ffffff'], [ball(0.255, [x - face * 0.06, 2.02, 0], 0.9), HAIR], [bar([x, 1.6, 0], [x, 1.8, 0], 0.09), '#ffffff']);
    for (const side of [-1, 1]) {
      skin.push([bar([x, 0.85, side * 0.13], [x + face * 0.03 * side, 0.05, side * 0.16], 0.11, 0.08), '#ffffff']);
      const raised = side === who;
      const hand: Point = raised ? [x + face * 0.42, 1.32, side * 0.2] : [x + face * 0.05, 0.85, side * 0.4];
      skin.push([bar([x, 1.55, side * 0.26], hand, 0.08, 0.07), '#ffffff']);
    }
    clothes.push([bar([x, 0.85, 0], [x, 1.62, 0], 0.22, 0.26), who > 0 ? '#ffffff' : '#8f95a3'], [ball(0.25, [x, 0.84, 0], 0.9), who > 0 ? '#8f95a3' : '#ffffff']);
  }
  const cup = makeCup().scale(0.42, 0.42, 0.42).translate(0.28, 1.3, 0.2);
  cup.deleteAttribute('normal');
  clothes.push([cup, '#ffffff']);
  return { skin, clothes };
}
