import * as THREE from 'three';
import type { Kind } from '../game/chessRules';
import { weld } from './shapes';

/** How high the pieces are, in squares. A hand takes them at the top, and a click may hit them there. */
export const HEIGHT: Record<Kind, number> = { p: 0.95, r: 1.05, n: 1.25, b: 1.4, q: 1.6, k: 1.78 };

/** Turned on a lathe: [distance from the middle, height], from the bottom up. */
type Outline = [number, number][];
const FOOT: Outline = [[0, 0], [0.36, 0], [0.37, 0.08], [0.31, 0.14], [0.27, 0.17], [0.28, 0.21], [0.19, 0.28]];
const COLLAR = (y: number, r: number): Outline => [[r * 0.62, y - 0.06], [r, y - 0.02], [r, y + 0.02], [r * 0.62, y + 0.06]];
const turned = (outline: Outline, sides = 20) => new THREE.LatheGeometry(outline.map(([x, y]) => new THREE.Vector2(x, y)), sides);
const ball = (r: number, y: number) => new THREE.SphereGeometry(r, 14, 10).translate(0, y, 0);

/** The six kinds of pieces. One square is 1 wide here. All white: the colour comes with every single piece. */
export function makePieces(): Record<Kind, THREE.BufferGeometry> {
  const make = (...parts: THREE.BufferGeometry[]) => weld(parts.map((part) => [part, '#ffffff']));
  return {
    p: make(turned([...FOOT, [0.12, 0.5], ...COLLAR(0.6, 0.2), [0, 0.68]]), ball(0.19, 0.77)),
    r: make(
      turned([...FOOT, [0.19, 0.62], ...COLLAR(0.7, 0.26), [0.26, 0.8], [0.27, 0.94], [0.18, 0.94], [0.17, 0.86], [0, 0.86]]),
      ...ring(6, (a) => new THREE.BoxGeometry(0.09, 0.13, 0.15).translate(0.225, 0.98, 0).rotateY(a)), // the battlements
    ),
    n: make(turned([...FOOT, [0.24, 0.32], [0, 0.34]]), horse()),
    b: make(turned([...FOOT, [0.12, 0.68], ...COLLAR(0.78, 0.21), [0.13, 0.86], [0.19, 0.98], [0.17, 1.12], [0.08, 1.26], [0, 1.3]]), ball(0.055, 1.34)),
    q: make(
      turned([...FOOT, [0.13, 0.85], ...COLLAR(0.98, 0.23), [0.15, 1.08], [0.26, 1.4], [0.2, 1.4], [0.12, 1.44], [0, 1.48]]),
      ball(0.07, 1.52),
      ...ring(8, (a) => ball(0.055, 1.42).translate(0.235, 0, 0).rotateY(a)), // her crown
    ),
    k: make(
      turned([...FOOT, [0.14, 0.9], ...COLLAR(1.03, 0.24), [0.17, 1.13], [0.24, 1.42], [0.18, 1.48], [0, 1.52]]),
      new THREE.BoxGeometry(0.07, 0.28, 0.07).translate(0, 1.64, 0),
      new THREE.BoxGeometry(0.2, 0.07, 0.07).translate(0, 1.67, 0),
    ),
  };
}

const ring = (count: number, part: (angle: number) => THREE.BufferGeometry) => Array.from({ length: count }, (_, i) => part((i / count) * Math.PI * 2));

/** The knight is cut out of a board, with round edges. It looks to +Z. */
function horse() {
  const side = new THREE.Shape();
  side.moveTo(-0.2, 0.3);
  side.bezierCurveTo(-0.3, 0.62, -0.24, 1.02, -0.02, 1.13); // the mane
  side.lineTo(0.02, 1.25); // an ear
  side.lineTo(0.09, 1.12);
  side.bezierCurveTo(0.2, 1.05, 0.28, 0.92, 0.34, 0.8); // down the nose
  side.bezierCurveTo(0.35, 0.72, 0.28, 0.68, 0.22, 0.71); // the mouth
  side.bezierCurveTo(0.14, 0.76, 0.08, 0.76, 0.03, 0.72); // the jaw
  side.bezierCurveTo(0.1, 0.58, 0.22, 0.5, 0.2, 0.3); // and the chest
  const solid = new THREE.ExtrudeGeometry(side, { depth: 0.14, curveSegments: 7, bevelThickness: 0.05, bevelSize: 0.035, bevelSegments: 2 });
  return solid.translate(0, 0, -0.07).rotateY(-Math.PI / 2);
}
