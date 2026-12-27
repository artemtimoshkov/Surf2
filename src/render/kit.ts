import * as THREE from 'three';
import { hash, lerp } from '../utils/math';
import type { Region } from './atlas';

/** How one part of a thing looks and behaves. See `beachMaterial.ts` for what the material does with it. */
export interface Finish {
  region: Region;
  color?: THREE.ColorRepresentation;
  /** Darkness in corners and under things, by place: 1 = open sky, 0 = black. */
  shade?: (x: number, y: number, z: number) => number;
  /** 1 = takes the colour of its row (umbrellas come in five colours), 0 = keeps its own. */
  tint?: number;
  /** How far the wind moves it, in metres. */
  wind?: number | ((x: number, y: number, z: number) => number);
  /** Light shines through it: 0 = wood, 1 = a thin leaf. */
  thin?: number;
  /** Shines by itself when it gets dark. */
  glow?: number;
}

type Place = THREE.Matrix4 | null;

/**
 * Builds one shape out of many parts, all cut from the same texture sheet, so that a
 * whole hut is a single draw call. Unlike `weld` it keeps smooth normals and textures.
 */
export class Kit {
  private position: number[] = [];
  private normal: number[] = [];
  private uv: number[] = [];
  private color: number[] = [];
  private fx: number[] = [];
  private index: number[] = [];
  private smallIndex: number[] = [];
  private isSmall = false;
  private count = 0; // numbers every board, so each gets its own piece of wood
  private p = new THREE.Vector3();
  private n = new THREE.Vector3();
  private c = new THREE.Color();
  private turn = new THREE.Matrix3();

  /** Whatever is added in here is too small for a shadow of its own: see `castShadow`. */
  small(add: () => void) {
    this.isSmall = true;
    add();
    this.isSmall = false;
  }

  /** Add a shape. Its own texture coordinates (0..1) are stretched over the region. */
  add(geometry: THREE.BufferGeometry, finish: Finish, place: Place = null) {
    const { region } = finish;
    const uv = geometry.attributes.uv;
    this.pour(geometry, finish, place, (i) => [region.u + uv.getX(i) * region.w, region.v + uv.getY(i) * region.h]);
    return this;
  }

  /** A board: `long` along x, `wide` along z, `thick` along y. Every one is cut from another part of the plank. */
  plank(long: number, thick: number, wide: number, finish: Finish, place: Place = null) {
    const geometry = new THREE.BoxGeometry(long, thick, wide);
    const { region } = finish;
    const [metresLong, metresWide] = region.metres;
    const id = ++this.count;
    const l = Math.min(1, long / metresLong);
    const from = hash(id * 3.7) * (1 - l);
    const { position, normal } = geometry.attributes;
    this.pour(geometry, finish, place, (i) => {
      const along = Math.abs(normal.getX(i)) > 0.5 ? 0.02 : position.getX(i) / long + 0.5; // the sawn ends show just a sliver
      const top = Math.abs(normal.getY(i)) > 0.5;
      const across = top ? position.getZ(i) / wide + 0.5 : position.getY(i) / thick + 0.5;
      const part = Math.min(1, (top ? wide : thick) / metresWide);
      return [region.u + (from + along * l) * region.w, region.v + (hash(id * 9.1) * (1 - part) + across * part) * region.h];
    });
    return this;
  }

  /** A board standing between two points, `wide` in the direction of `side`. */
  beam(from: THREE.Vector3Tuple, to: THREE.Vector3Tuple, thick: number, wide: number, finish: Finish) {
    return this.plank(distance(from, to), thick, wide, finish, between(from, to));
  }

  /** A round pole from here to there. Bamboo, rope and rails. */
  pole(from: THREE.Vector3Tuple, to: THREE.Vector3Tuple, radius: number, finish: Finish, end = radius, sides = 7) {
    const long = distance(from, to);
    const geometry = new THREE.CylinderGeometry(end, radius, long, sides, 1, sides < 6).rotateZ(-Math.PI / 2);
    const { region } = finish;
    const { position, uv } = geometry.attributes;
    const l = Math.min(1, long / region.metres[0]);
    const start = hash(++this.count * 5.3) * (1 - l);
    this.pour(geometry, finish, between(from, to), (i) => [
      region.u + (start + (position.getX(i) / long + 0.5) * l) * region.w,
      region.v + (0.5 - Math.abs(uv.getX(i) - 0.5)) * 2 * region.h, // there and back again, so there is no seam
    ]);
    return this;
  }

  /** A grid of points bent into any shape: leaves, cloth, straw. `at(s, t)` with s and t from 0 to 1. `closed`: s = 1 is the same place as s = 0. */
  sheet(long: number, wide: number, at: (s: number, t: number, out: THREE.Vector3) => void, finish: Finish, place: Place = null, closed = false) {
    const geometry = new THREE.PlaneGeometry(1, 1, long, wide);
    const { position, uv } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      at(uv.getX(i), uv.getY(i), this.p);
      position.setXYZ(i, this.p.x, this.p.y, this.p.z);
    }
    geometry.computeVertexNormals();
    if (closed) mendSeam(geometry, long, wide);
    return this.add(geometry, finish, place);
  }

  build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    geometry.setAttribute('fx', new THREE.Float32BufferAttribute(this.fx, 4));
    geometry.setIndex([...this.index, ...this.smallIndex]);
    geometry.userData.solid = this.index.length;
    return geometry;
  }

  private pour(geometry: THREE.BufferGeometry, finish: Finish, place: Place, uvAt: (i: number) => [number, number]) {
    const { p, n, c, turn } = this;
    const { position, normal } = geometry.attributes;
    const base = this.position.length / 3;
    if (place) turn.getNormalMatrix(place);
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i);
      n.fromBufferAttribute(normal, i);
      if (place) {
        p.applyMatrix4(place);
        n.applyMatrix3(turn).normalize();
      }
      c.set(finish.color ?? '#ffffff').multiplyScalar(finish.shade ? finish.shade(p.x, p.y, p.z) : 1);
      const wind = typeof finish.wind === 'function' ? finish.wind(p.x, p.y, p.z) : finish.wind ?? 0;
      this.position.push(p.x, p.y, p.z);
      this.normal.push(n.x, n.y, n.z);
      this.uv.push(...uvAt(i));
      this.color.push(c.r, c.g, c.b);
      this.fx.push(finish.tint ?? 0, wind, finish.thin ?? 0, finish.glow ?? 0);
    }
    const { index } = geometry;
    const triangles = this.isSmall ? this.smallIndex : this.index;
    const flipped = !!place && place.determinant() < 0;
    for (let i = 0; i < (index ? index.count : position.count); i += 3) {
      const [a, b, d] = [0, 1, 2].map((k) => base + (index ? index.getX(i + k) : i + k));
      if (flipped) triangles.push(a, d, b);
      else triangles.push(a, b, d);
    }
    geometry.dispose();
  }
}

/** Real shadows, but not of the small things. Nobody sees the shadow of a light bulb, and it costs as much as the bulb. */
export function castShadow(mesh: THREE.Mesh) {
  const { geometry } = mesh;
  mesh.castShadow = true;
  mesh.onBeforeShadow = () => geometry.setDrawRange(0, geometry.userData.solid);
  mesh.onAfterShadow = () => geometry.setDrawRange(0, Infinity);
}

/** Where a sheet closes into a tube, both edges must be lit the same. */
function mendSeam(geometry: THREE.BufferGeometry, long: number, wide: number) {
  const { normal } = geometry.attributes;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let row = 0; row <= wide; row++) {
    const from = row * (long + 1);
    a.fromBufferAttribute(normal, from).add(b.fromBufferAttribute(normal, from + long)).normalize();
    for (const i of [from, from + long]) normal.setXYZ(i, a.x, a.y, a.z);
  }
}

const distance = (a: THREE.Vector3Tuple, b: THREE.Vector3Tuple) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

/** Lays something that points along x between two places, as upright as it can be. */
function between(from: THREE.Vector3Tuple, to: THREE.Vector3Tuple) {
  const x = new THREE.Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize();
  const up = Math.abs(x.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const z = new THREE.Vector3().crossVectors(x, up).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(lerp(from[0], to[0], 0.5), lerp(from[1], to[1], 0.5), lerp(from[2], to[2], 0.5));
}

/** A place in one line: where, how far turned (x, then y, then z, in radians), how big. */
export function put(x: number, y: number, z: number, turnY = 0, turnX = 0, turnZ = 0, scale: number | THREE.Vector3Tuple = 1) {
  const s = typeof scale === 'number' ? [scale, scale, scale] : scale;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(turnX, turnY, turnZ, 'YXZ')),
    new THREE.Vector3(s[0], s[1], s[2]),
  );
}
