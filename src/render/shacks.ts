import * as THREE from 'three';
import { tuning } from '../tuning';
import { groundAt } from '../wave/ground';
import { shacks } from '../wave/beach';
import { palette } from './palette';
import { weld } from './shapes';

const WOOD = '#c99a62';
const DARK_WOOD = '#8a5a3a';
const PURPLE = '#8a3ffc';
const PINK = '#ff5fc4';

/** The Magic Shake shacks: one at every surf spot, looking out to sea. Two is as many as you ever see. */
export class Shacks {
  readonly group = new THREE.Group();
  private huts: { hut: THREE.Group; cup: THREE.Mesh }[] = [];

  constructor() {
    const painted = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    const hutShape = makeHut();
    const cupShape = makeCup();
    const sign = new THREE.MeshLambertMaterial({ map: makeSign(), emissive: '#ffffff', emissiveIntensity: 0.25 });
    sign.emissiveMap = sign.map;
    sign.userData.neon = true; // see `Glowing`
    for (let i = 0; i < 2; i++) {
      const hut = new THREE.Group();
      const cup = new THREE.Mesh(cupShape, painted);
      cup.scale.setScalar(7.5);
      cup.position.set(0, 5.9, 0);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.6), sign);
      board.rotation.y = -Math.PI / 2; // readable from the sea
      board.position.set(-2.95, 4.35, 0);
      hut.add(new THREE.Mesh(hutShape, painted), cup, board);
      this.huts.push({ hut, cup });
      this.group.add(hut);
    }
  }

  update(shore: number, z: number, time: number) {
    const first = Math.floor(z / shacks.gap);
    this.huts.forEach(({ hut, cup }, i) => {
      const spot = shacks.at(first + i);
      hut.position.set(shore + spot.inland, groundAt(tuning.coast.shore + spot.inland, spot.z) - 0.1, spot.z);
      cup.rotation.y = time * 0.7;
      cup.rotation.z = Math.sin(time * 1.3) * 0.07;
    });
  }
}

/** Counter towards the sea (-X), somebody friendly behind it, palm leaves on top. */
function makeHut() {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string): [THREE.BufferGeometry, string] =>
    [new THREE.BoxGeometry(w, h, d).translate(x, y, z), color];
  const parts: [THREE.BufferGeometry, THREE.ColorRepresentation][] = [
    box(5, 0.3, 6.6, 0, 0.1, 0, DARK_WOOD),
    box(0.3, 3.8, 6.2, 2.2, 1.9, 0, WOOD),
    box(4.4, 1.3, 0.25, 0, 0.75, -3, WOOD),
    box(4.4, 1.3, 0.25, 0, 0.75, 3, WOOD),
    box(0.9, 0.18, 6.9, -2.3, 1.45, 0, '#fff6dc'),
  ];
  for (let i = 0; i < 7; i++) parts.push(box(0.25, 1.35, 0.86, -2.1, 0.72, (i - 3) * 0.9, i % 2 ? PINK : PURPLE));
  for (const x of [-2.2, 2.2]) for (const z of [-3, 3]) parts.push(box(0.3, 4, 0.3, x, 2, z, DARK_WOOD));
  // Two layers of thatch: square cones, turned to line up with the walls.
  parts.push([new THREE.ConeGeometry(5.9, 1.7, 4, 1).rotateY(Math.PI / 4).scale(0.85, 1, 1.05).translate(0, 4.75, 0), '#d9b36a']);
  parts.push([new THREE.ConeGeometry(4.2, 1.5, 4, 1).rotateY(Math.PI / 4).scale(0.85, 1, 1.05).translate(0, 5.5, 0), '#e8c884']);
  // Whoever mixes the shakes.
  parts.push([new THREE.CylinderGeometry(0.42, 0.5, 1.2, 7).translate(-0.7, 1.5, 0.5), '#37c978']);
  parts.push([new THREE.IcosahedronGeometry(0.42, 1).translate(-0.7, 2.5, 0.5), palette.skin]);
  parts.push([new THREE.IcosahedronGeometry(0.46, 1).scale(1, 0.75, 1).translate(-0.62, 2.72, 0.5), PURPLE]);
  for (const side of [-1, 1]) {
    parts.push([new THREE.CylinderGeometry(0.1, 0.1, 1.1, 5).rotateZ(1.1).translate(-1.2, 1.75, 0.5 + side * 0.5), palette.skin]);
    parts.push([new THREE.BoxGeometry(0.08, 0.16, 0.26).translate(-1.1, 2.5, 0.5 + side * 0.16), '#1b1b26']); // sunglasses
  }
  // Shakes in every colour, ready on the counter.
  const flavours = [PURPLE, '#37c978', PINK, '#ffd21f', '#1f7fe0'];
  flavours.forEach((color, i) => parts.push([new THREE.CylinderGeometry(0.17, 0.12, 0.42, 7).translate(-2.35, 1.75, [-2.7, -2.1, -1.5, 1.9, 2.5][i]), color]));
  return weld(parts);
}

/** A shake with a straw, one metre tall. On the roof, and tiny in your hand. */
export function makeCup() {
  return weld([
    [new THREE.CylinderGeometry(0.25, 0.17, 0.62, 9).translate(0, 0.31, 0), PURPLE],
    [new THREE.CylinderGeometry(0.262, 0.24, 0.14, 9).translate(0, 0.42, 0), '#ffffff'],
    [new THREE.IcosahedronGeometry(0.25, 1).scale(1, 0.7, 1).translate(0, 0.66, 0), PINK],
    [new THREE.IcosahedronGeometry(0.07, 0).translate(-0.08, 0.86, 0.04), '#e02a5a'],
    [new THREE.CylinderGeometry(0.028, 0.028, 0.5, 5).rotateZ(-0.25).translate(0.12, 0.92, 0), '#ffd21f'],
  ]);
}

function makeSign() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = PURPLE;
  c.fillRect(0, 0, 1024, 256);
  c.strokeStyle = '#ffd21f';
  c.lineWidth = 18;
  c.strokeRect(18, 18, 988, 220);
  c.font = "900 132px ui-rounded, 'Arial Rounded MT Bold', system-ui, sans-serif";
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = PINK;
  c.fillText('MAGIC SHAKE', 518, 142, 900);
  c.fillStyle = '#ffffff';
  c.fillText('MAGIC SHAKE', 512, 134, 900);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
