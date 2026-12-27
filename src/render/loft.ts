import * as THREE from 'three';

/**
 * Shapes for things that grew: a body is a row of rings with a skin pulled over them,
 * a fin or a flipper is a row of flat rings. Smooth, with room for a painted texture.
 */

export interface Skin {
  positions: number[];
  normals: number[];
  uvs: number[];
  index: number[];
}

/** Pull a skin over `rings`. Every ring has the same number of points, and is closed when its last point is its first again. */
export function skin(rings: THREE.Vector3[][], uv: (ring: number, point: number, at: THREE.Vector3) => [number, number]): Skin {
  const width = rings[0].length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  rings.forEach((ring, r) => ring.forEach((at, i) => {
    positions.push(at.x, at.y, at.z);
    uvs.push(...uv(r, i, at));
    if (r === rings.length - 1 || i === width - 1) return;
    const a = r * width + i;
    index.push(a, a + 1, a + width, a + 1, a + width + 1, a + width);
  }));
  return { positions, uvs, index, normals: smoothNormals(positions, index) };
}

/** Points in the same place share one normal, so there is no line where a skin closes or two parts meet. */
function smoothNormals(positions: number[], index: number[]) {
  const sums = new Map<string, THREE.Vector3>();
  const at = (i: number) => new THREE.Vector3().fromArray(positions, i * 3);
  const name = (i: number) => [0, 1, 2].map((k) => Math.round(positions[i * 3 + k] * 1e4)).join();
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [at(index[i]), at(index[i + 1]), at(index[i + 2])];
    const face = b.sub(a).cross(c.sub(a)); // big faces count for more
    for (let k = 0; k < 3; k++) {
      const key = name(index[i + k]);
      const sum = sums.get(key);
      if (sum) sum.add(face);
      else sums.set(key, face.clone());
    }
  }
  const normals: number[] = [];
  for (let i = 0; i < positions.length / 3; i++) {
    const n = sums.get(name(i))?.normalize() ?? new THREE.Vector3(0, 1, 0);
    normals.push(n.x, n.y, n.z);
  }
  return normals;
}

/** One geometry from several skins. `extra` gives each corner further numbers, such as which flipper it belongs to. */
export function joined<T extends Skin>(parts: T[], extra?: { name: string; size: number; of: (part: T, corner: number) => number[] }[]) {
  const geometry = new THREE.BufferGeometry();
  const all = (list: keyof Skin) => parts.flatMap((p) => p[list]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(all('positions'), 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(all('normals'), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(all('uvs'), 2));
  for (const { name, size, of } of extra ?? []) {
    const values = parts.flatMap((p) => Array.from({ length: p.positions.length / 3 }, (_, i) => of(p, i)).flat());
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  }
  let base = 0;
  const index: number[] = [];
  for (const p of parts) {
    for (const i of p.index) index.push(base + i);
    base += p.positions.length / 3;
  }
  geometry.setIndex(index);
  return geometry;
}

/** Move, turn or mirror a skin. */
export function moved<T extends Skin>(part: T, matrix: THREE.Matrix4): T {
  const turn = new THREE.Matrix3().getNormalMatrix(matrix);
  const v = new THREE.Vector3();
  const each = (list: number[], change: (v: THREE.Vector3) => void) => {
    const out: number[] = [];
    for (let i = 0; i < list.length; i += 3) {
      change(v.fromArray(list, i));
      out.push(v.x, v.y, v.z);
    }
    return out;
  };
  const index = [...part.index];
  if (matrix.determinant() < 0) for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
  return {
    ...part, index,
    positions: each(part.positions, (p) => p.applyMatrix4(matrix)),
    normals: each(part.normals, (n) => n.applyMatrix3(turn).normalize()),
  };
}

/** A smooth line through a table of numbers: row 0 is where we are along the body, the rest is what we want to know there. */
export function along(table: number[][], steps: number): number[][] {
  const curves = table[0].slice(1).map((_, k) => new THREE.CatmullRomCurve3(table.map((row) => new THREE.Vector3(row[0], row[k + 1], 0)), false, 'catmullrom'));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const points = curves.map((c) => c.getPoint(t));
    return [points[0].x, ...points.map((p) => p.y)];
  });
}

/**
 * A fin, as thick in the middle as a wing and thin at the back. Each station is one cut
 * across it: where its front edge is, how far back it goes (towards -Z), and how thick.
 * `across` is the direction of the thickness.
 */
export function fin(stations: { front: [number, number, number]; long: number; thick: number }[], across: THREE.Vector3, uv: (t: number, back: number, at: THREE.Vector3) => [number, number]): Skin {
  // Round the section: front edge, one side, back edge, the other side.
  const section = [[0, 0], [0.12, 0.8], [0.4, 1], [0.75, 0.5], [1, 0], [0.75, -0.5], [0.4, -1], [0.12, -0.8], [0, 0]];
  const rings = stations.map(({ front, long, thick }) => section.map(([back, side]) =>
    new THREE.Vector3(...front).add(new THREE.Vector3(0, 0, -back * long)).addScaledVector(across, side * thick / 2)));
  return skin(rings, (r, i, at) => uv(r / (stations.length - 1), section[i][0], at));
}

/**
 * GLSL for a spine that bends. The body lies along Z with its nose at +0.5. `side` is
 * the way it swings: X for fish, Y for dolphins. `curve` returns how far the spine is
 * moved there, and `slope` how steeply it runs.
 */
export const bendSpine = (side: 'x' | 'y') => /* glsl */ `
  void bendSpine(inout vec3 p, inout vec3 n, float moved, float slope) {
    float c = 1.0 / sqrt(1.0 + slope * slope), s = slope * c;
    float off = p.${side};
    p.${side} = moved + off * c;
    p.z -= off * s;
    float a = n.${side}, b = n.z;
    n.${side} = a * c + b * s;
    n.z = b * c - a * s;
  }`;
