import * as THREE from 'three';
import { tuning } from '../tuning';
import { hash, lerp, smoothstep } from '../utils/math';
import { bumpAt, depthAt } from '../wave/ground';
import { palette } from './palette';
import { ShoreRow } from './shoreRow';
import { shape } from './shapes';

const LENGTH = 300; // drawn this far each way along the coast
const STEP = 7; // metres between points along the coast
const REPEAT = 30; // steps after which the bumps repeat, so the strip can follow you unnoticed
/** Metres out from the shore of each line of points, starting where the beach strip ends: close together where you can see them. */
const LINES = [11, 15, 20, 26, 34, 43, 53, 64, 76, 89, 103, 118, 134, 151, 169, 188, 208, 229, 251, 275, 305, 345, 400, 480, 600, 700];

/** The sand under the sea: pale by the beach, bluer as it gets deeper, with darker reef where the waves break. */
export class SeaFloor {
  readonly group = new THREE.Group();
  private sand: THREE.Mesh;
  private rocks: ShoreRow;

  constructor() {
    const positions: number[] = [];
    const colors: number[] = [];
    const index: number[] = [];
    const c = new THREE.Color();
    const rows = Math.floor((LENGTH * 2) / STEP);
    for (let r = 0; r <= rows; r++) {
      const id = r % REPEAT; // the same bumps come round again
      LINES.forEach((out, i) => {
        const depth = depthAt(tuning.coast.shore - out);
        const jag = i ? (hash(id * 3.1 + i * 9.7) - 0.5) * 3 : 0;
        const bump = i ? bumpAt(id, i, depth) : -0.15; // the first line tucks in under the beach
        positions.push(-out + jag, -depth + bump, r * STEP - LENGTH);
        c.lerpColors(palette.sandSea, palette.sandDeep, smoothstep(0.3, 14, depth));
        const reef = smoothstep(150, 200, out) * (1 - smoothstep(275, 330, out));
        const patch = hash(Math.floor(id / 2) * 5.3 + Math.floor(i / 2) * 17.9);
        if (out > 20 && patch < lerp(0.16, 0.5, reef)) c.lerp(palette.reef, 0.6);
        c.multiplyScalar(0.82 + 0.3 * hash(id * 1.7 + i * 4.3));
        colors.push(c.r, c.g, c.b);
        if (r < rows && i < LINES.length - 1) {
          const a = r * LINES.length + i;
          const b = a + LINES.length;
          index.push(a, a + 1, b, a + 1, b + 1, b);
        }
      });
    }
    this.sand = new THREE.Mesh(shape(positions, colors, index), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
    this.sand.frustumCulled = false;

    // Boulders lying about, most of them out by the reef.
    this.rocks = new ShoreRow(makeRock(), 130, 2.6, (id, d) => {
      const out = lerp(30, 265, Math.sqrt(hash(id * 3.9)));
      const size = lerp(0.5, 1.7, hash(id * 6.1)) * (1 + out / 150); // bigger further out, or you would not see them down there
      d.position.set(-out, -depthAt(tuning.coast.shore - out) - size * 0.1, 0);
      d.scale.set(size * 1.2, size * lerp(0.5, 0.9, hash(id * 8.7)), size);
    });
    this.group.add(this.sand, this.rocks.mesh);
  }

  /** `shore` is where the waterline is in the scene, `z` where the camera is along the coast. */
  update(shore: number, z: number) {
    const repeat = REPEAT * STEP;
    this.sand.position.set(shore, 0, Math.round(z / repeat) * repeat);
    this.rocks.update(shore, z);
  }
}

/** A lumpy boulder, mossy on top. */
function makeRock() {
  const rock = new THREE.IcosahedronGeometry(1, 1);
  const pos = rock.attributes.position;
  const colors: number[] = [];
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    // Corners are stored once per triangle, so the lump must depend on where the corner is.
    const lump = 0.82 + 0.36 * hash(Math.round(pos.getX(i) * 50) * 3 + Math.round(pos.getY(i) * 50) * 7 + Math.round(pos.getZ(i) * 50) * 11);
    c.lerpColors(palette.rock, palette.reef, smoothstep(-0.2, 0.7, pos.getY(i)));
    colors.push(c.r, c.g, c.b);
    pos.setXYZ(i, pos.getX(i) * lump, pos.getY(i) * lump, pos.getZ(i) * lump);
  }
  rock.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  rock.computeVertexNormals();
  return rock;
}
