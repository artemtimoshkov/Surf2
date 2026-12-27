import * as THREE from 'three';
import canopyUrl from '../assets/beach/canopy.jpg';
import canopyBumpsUrl from '../assets/beach/canopy_bumps.jpg';
import colourUrl from '../assets/beach/jungle.webp';
import bumpsUrl from '../assets/beach/jungle_bumps.jpg';
import { tuning } from '../tuning';
import { hash, lerp, smoothstep } from '../utils/math';
import { DUNE_REPEAT, groundAt } from '../wave/ground';
import { texture } from './assets';
import { jungleSheet } from './atlas';
import { beachMaterial, LEAF_SHINE, PACKED_NORMAL, PACKED_ROUGHNESS } from './beachMaterial';
import { Kit, put } from './kit';
import { ShoreRow } from './shoreRow';

const EDGE = tuning.walk.furthest; // you can walk to here, so this is where it gets thick
const ground = (inland: number, z: number) => groundAt(tuning.coast.shore + inland, z);
/** The same random number again after every stretch of dunes, for things that are built only once. */
const again = (z: number, n: number) => hash(Math.round(((z % DUNE_REPEAT) + DUNE_REPEAT) % DUNE_REPEAT) * 1.3 + n * 31.7);

/**
 * The jungle: "you cannot walk there". From the sand inwards:
 *   grass and flowering creepers that crawl out onto the sand
 *   low shiny bushes
 *   big leaves, ferns and pandanus: real shapes, only near the camera
 *   two painted walls of leaves, one behind the other
 *   hills covered in tree tops
 */
export class Jungle {
  readonly rows: ShoreRow[];
  readonly backdrop: THREE.Group = new THREE.Group();

  constructor() {
    const map = texture(colourUrl, { colour: true, repeat: false });
    const bumps = texture(bumpsUrl, { repeat: false });
    const leaves = beachMaterial({ map, bumps, moves: 'plant' });
    const cards = beachMaterial({ map, bumps, moves: 'plant', roundNormals: true });

    const bushes = new ShoreRow(makeBush(), 220, 1.8, (id, d) => {
      const deep = hash(id * 3.3);
      stand(d, id, 1.8, EDGE + lerp(-0.4, 3.6, deep));
      d.scale.set(1, lerp(0.75, 1.2, hash(id * 7.7)), 1).multiplyScalar(lerp(0.8, 1.35, deep));
    }, shades(0.8, 1.15), cards, { reach: 60 });
    const broad = new ShoreRow(makeBroadleaf(), 38, 2.7, (id, d) => {
      stand(d, id, 2.7, EDGE + lerp(1.8, 5.2, hash(id * 5.3)));
      d.scale.setScalar(lerp(0.75, 1.35, hash(id * 9.7)));
    }, shades(0.75, 1.1), leaves, { reach: 60 });
    const ferns = new ShoreRow(makeFerns(), 32, 3.1, (id, d) => {
      stand(d, id, 3.1, EDGE + lerp(1.0, 4, hash(id * 4.1)));
      d.scale.setScalar(lerp(0.8, 1.35, hash(id * 6.7)));
    }, shades(0.8, 1.15), leaves, { reach: 60 });
    const grass = new ShoreRow(makeGrass(), 190, 0.72, (id, d) => {
      // Thick along the edge. Here and there a whole patch of it is braver, and grows further out.
      const patch = Math.max(0, hash(Math.floor(id / 9) * 8.3) - 0.62) / 0.38;
      const brave = patch * hash(id * 8.3);
      stand(d, id, 0.72, EDGE + 1.8 - brave * 8 - hash(id * 2.3) * 1.8);
      d.scale.setScalar(lerp(1.15, 0.7, brave) * lerp(0.75, 1.25, hash(id * 5.7)));
    }, shades(0.85, 1.15), cards, { reach: 60 });
    const creepers = new ShoreRow(makeCreeper(), 34, 4.1, (id, d) => {
      stand(d, id, 4.1, EDGE - lerp(0, 6, hash(id * 3.9)), 0.03);
      d.scale.setScalar(lerp(1.3, 2.6, hash(id * 7.9)));
    }, shades(0.9, 1.1), cards, { reach: 60 });
    const trees = new ShoreRow(makeTree(), 260, 3.6, (id, d) => {
      const inland = 57 + 95 * hash(id * 3.7) ** 1.6;
      const size = lerp(7, 13, hash(id * 8.9));
      stand(d, id, 3.6, inland, -size * 0.12);
      d.scale.set(size, size * lerp(0.8, 1.1, hash(id * 2.9)), size);
    }, shades(0.7, 1.2), cards, { reach: 170 });
    // Only the wall behind them casts a shadow: it is higher, and covers theirs.
    for (const { mesh } of [bushes, broad, ferns, grass, creepers]) mesh.receiveShadow = true;
    this.rows = [bushes, broad, ferns, grass, creepers, trees];
    this.backdrop.add(makeWall(cards), makeHills());
  }

  update(shore: number, z: number) {
    this.backdrop.position.set(shore, 0, Math.round(z / DUNE_REPEAT) * DUNE_REPEAT);
    for (const row of this.rows) row.update(shore, z);
  }
}

/** Plant number `id` of a row somewhere in its slot, on the ground. */
function stand(d: THREE.Object3D, id: number, gap: number, inland: number, sink = -0.08) {
  const z = hash(id * 1.9) * gap;
  d.position.set(inland, ground(inland, id * gap + z) + sink, z);
}

/** Every plant a little lighter or darker, warmer or cooler than the next. */
function shades(dark: number, light: number) {
  const c = new THREE.Color();
  return (id: number) => c.setHSL(lerp(0.09, 0.3, hash(id * 2.1)), 0.28, 0.5).multiplyScalar(2 * lerp(dark, light, hash(id * 4.9)));
}

type At = (s: number, t: number, p: THREE.Vector3) => void;

/** Give a shape made-up normals that point out of the middle of the bush: then it is lit like one round thing. */
function round(geometry: THREE.BufferGeometry, centre: THREE.Vector3, up = 0.6) {
  const { position, normal } = geometry.attributes;
  const n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    n.fromBufferAttribute(position, i).sub(centre).normalize();
    n.y += up;
    n.normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
}

/** Four upright pictures of a bush, standing through each other. */
function makeBush() {
  const kit = new Kit();
  for (let i = 0; i < 4; i++) {
    const card: At = (s, t, p) => p.set((s - 0.5) * 2.7, t * 1.75, 0.35 * Math.cos((s - 0.5) * 3));
    kit.sheet(2, 1, card, { region: jungleSheet.shrub, tint: 1, thin: 0.6, wind: (_, y) => 0.05 * y * y, shade: (_, y) => lerp(0.5, 1.1, Math.min(1, y / 1.4)) },
      put(0, -0.05, 0, (i / 4) * Math.PI + 0.3, 0, 0, i % 2 ? 1 : [-0.85, 0.9, 0.85]));
  }
  return round(kit.build(), new THREE.Vector3(0, 0.1, 0), 0.5);
}

/** One leaf on a stalk: up, over, and down to a point. */
function leaf(kit: Kit, region: keyof typeof jungleSheet, turn: number, start: number, droop: number, long: number, wide: number, steps: number, from: THREE.Vector3Tuple, fold = 0.35, upright = false) {
  const c = Math.cos(turn);
  const s0 = Math.sin(turn);
  const rib = (s: number): [number, number] => {
    let r = 0;
    let y = 0;
    for (let i = 0; i < 8; i++) {
      const angle = start - droop * ((i + 0.5) / 8) * s;
      r += (Math.cos(angle) * long * s) / 8;
      y += (Math.sin(angle) * long * s) / 8;
    }
    return [r, y];
  };
  const across = upright ? steps : 2;
  kit.sheet(upright ? 2 : steps, across, (u, v, p) => {
    const [s, t] = upright ? [1 - v, u] : [u, v];
    const [r, y] = rib(s);
    const side = (t - 0.5) * 2;
    const w = side * wide * 0.5;
    p.set(from[0] + c * r - s0 * w, from[1] + y + Math.abs(w) * fold, from[2] + s0 * r + c * w);
  }, {
    region: jungleSheet[region], tint: 1, thin: 0.8,
    shade: (x, y, z) => lerp(0.35, 1.05, Math.min(1, Math.hypot(x, z) / 1.1 + y * 0.12)),
    wind: (x, y, z) => 0.03 * y + 0.05 * Math.hypot(x - from[0], z - from[2]),
  });
}

/** Elephant ears on tall stalks, with torn banana leaves standing over them. */
function makeBroadleaf() {
  const kit = new Kit();
  for (let i = 0; i < 4; i++) leaf(kit, 'banana', i * 1.7 + 0.4, lerp(1.35, 1.0, i / 4), 1.5, lerp(3.4, 2.7, hash(i + 3)), 0.95, 4, [0, 0.25, 0], 0.4);
  for (let i = 0; i < 11; i++) {
    const turn = i * 2.4;
    const r = lerp(0.35, 1.25, hash(i * 3.1));
    const h = lerp(2.0, 0.7, i / 11) + hash(i * 5.7) * 0.4;
    const root: THREE.Vector3Tuple = [Math.cos(turn) * r, h, Math.sin(turn) * r];
    kit.pole([Math.cos(turn) * 0.12, 0, Math.sin(turn) * 0.12], root, 0.03, { region: jungleSheet.stalk, color: '#8fb060', shade: (_, y) => lerp(0.3, 0.9, y / 2), wind: (_, y) => 0.03 * y }, 0.018, 3);
    leaf(kit, 'ear', turn, 0.15, 1.5, lerp(0.95, 1.35, hash(i * 7.3)), lerp(0.95, 1.35, hash(i * 7.3)), 3, root, 0.25, true);
  }
  return kit.build();
}

/** Two ferns, and a pandanus on its stilts. */
function makeFerns() {
  const kit = new Kit();
  for (const [x, z, size, n] of [[0.9, -0.7, 1.5, 9], [-0.2, 1.1, 1.15, 8]] as const) {
    for (let i = 0; i < n; i++) leaf(kit, 'fern', i * 2.4 + x, lerp(0.55, 1.2, hash(i * 3.3 + x)), 1.75, size * lerp(0.8, 1.15, hash(i * 9.1)), size * 0.34, 3, [x, 0.05, z], -0.3);
  }
  const crown: THREE.Vector3Tuple = [-0.9, 1.35, -0.6];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    kit.pole([crown[0] + Math.cos(a) * 0.38, -0.1, crown[2] + Math.sin(a) * 0.38], [crown[0], crown[1] - 0.2, crown[2]], 0.045, { region: jungleSheet.stalk, shade: (_, y) => lerp(0.4, 0.8, y / 1.3) }, 0.05, 4);
  }
  for (let i = 0; i < 15; i++) leaf(kit, 'blade', i * 2.4, lerp(0.1, 1.35, i / 15), 1.7, lerp(1.35, 1.8, hash(i * 4.3)), 0.15, 3, crown, 0.9);
  return kit.build();
}

/** Three crossing pictures of dune grass. */
function makeGrass() {
  const kit = new Kit();
  for (let i = 0; i < 3; i++) {
    kit.sheet(1, 2, (s, t, p) => p.set((s - 0.5) * 0.95, t * 1.05, 0.22 * t * t), {
      region: i % 2 ? jungleSheet.grassA : jungleSheet.grassB, tint: 1, thin: 0.7, wind: (_, y) => 0.16 * y * y, shade: (_, y) => lerp(0.5, 1.05, Math.min(1, y * 1.6)),
    }, put(0, 0, 0, (i / 3) * Math.PI));
  }
  return round(kit.build(), new THREE.Vector3(0, -0.4, 0), 0.8);
}

/** Beach morning glory, flat on the sand. */
function makeCreeper() {
  const kit = new Kit();
  kit.sheet(3, 3, (s, t, p) => p.set(s - 0.5, 0.05 * (hash(s * 7 + t * 13) + 0.2), t - 0.5), { region: jungleSheet.creeper, tint: 1 });
  return round(kit.build(), new THREE.Vector3(0, -3, 0), 1);
}

/** A tree top for the hills, one metre big. */
function makeTree() {
  const kit = new Kit();
  for (let i = 0; i < 3; i++) {
    kit.sheet(1, 1, (s, t, p) => p.set((s - 0.5) * 1.15, t * 1.05 - 0.1, 0), { region: jungleSheet.tree, tint: 1, thin: 0.15, wind: (_, y) => 0.012 * y, shade: (_, y) => lerp(0.75, 1.5, Math.min(1, y * 1.3)) },
      put(0, 0, 0, (i / 3) * Math.PI));
  }
  return round(kit.build(), new THREE.Vector3(0, 0.25, 0), 0.5);
}

/** Two rows of painted leaves that wind along the coast, the far one higher. */
function makeWall(material: THREE.Material) {
  const kit = new Kit();
  const PIECE = 12; // metres one picture is long
  const layers = [{ inland: EDGE + 6.6, high: 6, shift: 0, shade: 0.95 }, { inland: EDGE + 11.5, high: 8.4, shift: PIECE / 2, shade: 0.8 }];
  for (const { inland, high, shift, shade } of layers) {
    for (let from = -480; from < 480; from += PIECE) {
      kit.sheet(3, 1, (s, t, p) => {
        const z = from + shift + s * PIECE;
        const x = inland + 1.5 * Math.sin((z / DUNE_REPEAT) * Math.PI * 2 * 7) + 0.9 * Math.sin((z / DUNE_REPEAT) * Math.PI * 2 * 19 + shift) - t * t * 0.9;
        p.set(x, ground(x, z) - 0.4 + t * high * (0.92 + 0.12 * Math.sin((z / DUNE_REPEAT) * Math.PI * 2 * 5 + shift)), z);
      }, { region: jungleSheet.wall, thin: 0.9, shade: (_, y) => shade * lerp(0.75, 1.75, smoothstep(4.5, 10.5, y)), color: '#fffbe0' });
    }
  }
  const geometry = kit.build();
  // Lit like a big round hedge: the top looks up at the sky, the foot out to sea.
  const { position, normal, uv } = geometry.attributes;
  const { v, h } = jungleSheet.wall;
  for (let i = 0; i < position.count; i++) {
    const up = (uv.getY(i) - v) / h;
    const n = new THREE.Vector3(-1, up * 1.6, 0.5 * Math.sin(position.getZ(i) * 0.9)).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  // `moves` needs a place in the world, even for something there is only one of.
  const mesh = new THREE.InstancedMesh(geometry, material, 1);
  mesh.setMatrixAt(0, new THREE.Matrix4());
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  return mesh;
}

/** The hills behind: a lumpy carpet of tree tops. */
function makeHills() {
  const ACROSS = [53, 58, 64, 71, 79, 88, 98, 110, 124, 140, 160, 185, 215, 250];
  const STEP = 10;
  const LENGTH = 560;
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const rows = (LENGTH * 2) / STEP;
  for (let r = 0; r <= rows; r++) {
    const z = r * STEP - LENGTH;
    ACROSS.forEach((inland, i) => {
      const lump = (again(z, i) - 0.5) * smoothstep(56, 90, inland) * 7;
      positions.push(inland + (again(z, i + 50) - 0.5) * 4, ground(inland, z) + 0.6 + lump, z);
      uvs.push(inland / 30, z / 30);
      if (r === rows || i === ACROSS.length - 1) return;
      const a = r * ACROSS.length + i;
      const b = a + ACROSS.length;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ map: texture(canopyUrl, { colour: true }), normalMap: texture(canopyBumpsUrl) });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', PACKED_ROUGHNESS).replace('#include <normal_fragment_maps>', PACKED_NORMAL).replace('#include <lights_physical_fragment>', LEAF_SHINE.replaceAll('SHINE', '0.1'));
  };
  material.customProgramCacheKey = () => 'hills';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}
