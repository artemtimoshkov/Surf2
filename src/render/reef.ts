import * as THREE from 'three';
import coralUrl from '../assets/sea/coral.webp';
import coralBumpsUrl from '../assets/sea/coral_n.webp';
import rockUrl from '../assets/sea/rock.webp';
import rockBumpsUrl from '../assets/sea/rock_n.webp';
import { tuning } from '../tuning';
import { hash, lerp, smoothstep } from '../utils/math';
import { texture } from './assets';
import { floorAt, placeRocks, reefAt, TILE, TO, type Rock } from './reefMap';
import { BOULDER, CORALS, makeRock, ROCK_KINDS } from './reefShapes';
import { litBySea, seaLight } from './underwaterLight';

/** From above you only see things in the shallows: metres out from the waterline. */
const SEEN_FROM_ABOVE = 110;
/** Further away than this, metres, the simple version of a shape will do. */
const FINE = 16;
/** Look again at what is near enough to draw after moving this many metres. */
const STRIDE = 5;

interface Thing {
  id: number;
  shape: number;
  fine: boolean;
  matrix: THREE.Matrix4; // its place in the piece of coast, z between -TILE/2 and TILE/2
  sight: number; // from how far away it is worth drawing
  lap: number; // how many pieces further along it stands right now
}

/** A mesh of many different things, of which only the near ones are drawn. One draw call. */
class Patch {
  readonly mesh: THREE.BatchedMesh;
  private things: Thing[] = [];
  private shapes: { fine: number; coarse: number }[];
  private moved = new THREE.Matrix4();

  constructor(kinds: { fine: THREE.BufferGeometry; coarse: THREE.BufferGeometry }[], count: number, material: THREE.Material) {
    const geometries = kinds.flatMap((k) => [k.fine, k.coarse]);
    const corners = geometries.reduce((n, g) => n + g.attributes.position.count, 0);
    const edges = geometries.reduce((n, g) => n + g.index!.count, 0);
    this.mesh = new THREE.BatchedMesh(count, corners, edges, material);
    this.mesh.frustumCulled = false; // it checks each thing by itself
    this.mesh.sortObjects = false;
    this.shapes = kinds.map((k) => ({ fine: this.mesh.addGeometry(k.fine), coarse: this.mesh.addGeometry(k.coarse) }));
  }

  add(shape: number, matrix: THREE.Matrix4, color: THREE.Color, sight: number) {
    const id = this.mesh.addInstance(this.shapes[shape].coarse);
    this.mesh.setMatrixAt(id, matrix);
    this.mesh.setColorAt(id, color);
    this.things.push({ id, shape, fine: false, matrix: matrix.clone(), sight, lap: 0 });
  }

  /** `out`, `y` and `z` say where the camera is, from the waterline and from the middle of this piece of coast. */
  choose(out: number, y: number, z: number, under: boolean) {
    for (const t of this.things) {
      const e = t.matrix.elements;
      const lap = Math.round((z - e[14]) / TILE);
      if (lap !== t.lap) {
        t.lap = lap;
        this.mesh.setMatrixAt(t.id, this.moved.copy(t.matrix).setPosition(e[12], e[13], e[14] + lap * TILE));
      }
      const away = Math.hypot(-e[12] - out, e[14] + lap * TILE - z);
      const near = under ? away < t.sight : -e[12] < SEEN_FROM_ABOVE && away < t.sight * 2;
      this.mesh.setVisibleAt(t.id, near);
      const fine = under && Math.hypot(away, y - e[13]) < FINE;
      if (fine !== t.fine) this.mesh.setGeometryIdAt(t.id, this.shapes[t.shape][fine ? 'fine' : 'coarse']);
      t.fine = fine;
    }
  }
}

/** Rocks where the waves break, overgrown with corals, fans and weed. */
export class Reef {
  readonly group = new THREE.Group();
  readonly places = placeRocks();
  private rocks: Patch;
  private corals: Patch;
  private seen = { out: NaN, z: NaN, under: false };

  constructor() {
    const shapes = Array.from({ length: ROCK_KINDS }, (_, i) => ({ fine: makeRock(i, true), coarse: makeRock(i, false) }));
    this.rocks = new Patch(shapes, this.places.length, rockMaterial());
    this.rocks.mesh.castShadow = this.rocks.mesh.receiveShadow = true;
    const growth = this.places.flatMap((rock, i) => (rock.kind === BOULDER ? [] : this.overgrow(rock, shapes[rock.kind].fine, i)));
    growth.push(...this.garden());
    this.corals = new Patch(CORALS.map((c) => ({ fine: c.geometry(true), coarse: c.geometry(false) })), growth.length, coralMaterial());
    this.corals.mesh.receiveShadow = true;

    const u = tuning.under;
    const color = new THREE.Color();
    this.places.forEach((r, i) => {
      color.set(r.kind === BOULDER ? '#e6dccb' : ['#ffffff', '#efe6da', '#e3e8dc'][i % 3]).multiplyScalar(lerp(0.9, 1.25, hash(i * 3.1)));
      this.rocks.add(r.kind, rockMatrix(r), color, r.wide > 1.4 ? u.reefSight : u.coralSight);
    });
    for (const g of growth) this.corals.add(g.kind, g.matrix, g.color, lerp(0.55, 1, smoothstep(0.7, 1.8, g.size)) * u.coralSight);
    this.group.add(this.rocks.mesh, this.corals.mesh);
  }

  /** Corals grow on whatever part of a rock looks up at the light. */
  private overgrow(rock: Rock, shape: THREE.BufferGeometry, seed: number): Growth[] {
    const { position, normal } = shape.attributes;
    const matrix = rockMatrix(rock);
    const turn = new THREE.Matrix3().getNormalMatrix(matrix);
    const placed: Growth[] = [];
    const wanted = Math.round(rock.wide ** 1.6 * 3.4 * tuning.under.corals);
    const own = Math.floor(hash(seed * 2.9) * 4); // on every rock one of the common kinds does best
    for (let i = 0; i < wanted * 7 && placed.length < wanted; i++) {
      const s = seed * 97 + i;
      const corner = Math.floor(hash(s * 1.3) * position.count);
      const up = new THREE.Vector3().fromBufferAttribute(normal, corner).applyMatrix3(turn).normalize();
      const at = new THREE.Vector3().fromBufferAttribute(position, corner);
      if (up.y < 0.25 || at.y < 0.12) continue;
      at.applyMatrix4(matrix);
      const kind = hash(s * 2.1) < 0.3 ? own : pick(hash(s * 3.7));
      const size = lerp(...CORALS[kind].size, hash(s * 5.9) ** 1.4) * lerp(0.7, 1.15, smoothstep(1.5, 5, rock.wide));
      if (placed.some((p) => p.at.distanceTo(at) < (p.size + size) * 0.36)) continue;
      placed.push(grow(kind, at.addScaledVector(up, -0.07 * size), up, size, s));
    }
    return placed;
  }

  /** And some stand on the bottom, between the rocks. */
  private garden(): Growth[] {
    const plants: Growth[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 1500 * tuning.under.corals; i++) {
      const out = lerp(34, TO - 10, hash(i * 1.91));
      const z = (hash(i * 3.17) - 0.5) * TILE;
      const kind = pick(hash(i * 7.3));
      if (!CORALS[kind].sand || hash(i * 5.7) > reefAt(out, z) * 0.55) continue;
      const size = lerp(...CORALS[kind].size, hash(i * 9.9) ** 2) * lerp(0.4, 0.9, smoothstep(40, 130, out));
      plants.push(grow(kind, new THREE.Vector3(-out, floorAt(out, z) - 0.05 * size, z), up, size, i + 0.5));
    }
    return plants;
  }

  /** `shore` is where the waterline is in the scene, `eye` the camera, `under`: is it under water? */
  update(shore: number, eye: THREE.Vector3, under: boolean) {
    const { x, y, z } = eye;
    const piece = Math.round(z / TILE) * TILE;
    this.group.position.set(shore, 0, piece);
    const out = shore - x;
    const { seen } = this;
    if (under === seen.under && Math.hypot(out - seen.out, z - seen.z) < STRIDE) return;
    Object.assign(seen, { out, z, under });
    this.rocks.choose(out, y, z - piece, under);
    this.corals.choose(out, y, z - piece, under);
    this.rocks.mesh.castShadow = under; // from above the water hides them
  }
}

interface Growth { kind: number; matrix: THREE.Matrix4; at: THREE.Vector3; size: number; color: THREE.Color }

const rockMatrix = (r: Rock) => new THREE.Matrix4().compose(
  new THREE.Vector3(-r.out, r.y, r.z),
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r.turn),
  new THREE.Vector3(r.wide, r.tall, r.wide * lerp(0.75, 1, hash(r.turn))),
);

/** A kind of coral, common ones more often. */
function pick(chance: number) {
  let left = chance * CORALS.reduce((sum, c) => sum + c.share, 0);
  return Math.max(0, CORALS.findIndex((c) => (left -= c.share) < 0));
}

function grow(kind: number, at: THREE.Vector3, up: THREE.Vector3, size: number, seed: number): Growth {
  const { colors, follows } = CORALS[kind];
  const straight = new THREE.Vector3(0, 1, 0);
  const tilt = new THREE.Quaternion().setFromUnitVectors(straight, straight.clone().lerp(up, follows).normalize());
  const spin = new THREE.Quaternion().setFromAxisAngle(straight, hash(seed * 1.9) * 6.3);
  const scale = new THREE.Vector3(size, size * lerp(0.8, 1.15, hash(seed * 4.3)), size);
  const rare = hash(seed * 6.7);
  const color = new THREE.Color(colors[rare < 0.16 ? 3 : Math.floor(rare * 30) % 3]).multiplyScalar(lerp(0.8, 1.15, hash(seed * 8.3)));
  return { kind, at, size, color, matrix: new THREE.Matrix4().compose(at, tilt.multiply(spin), scale) };
}

/**
 * Rock has no seams and no stretched paint: the picture is projected from the two sides
 * the surface faces most, straight onto it, wherever it stands.
 */
function rockMaterial() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { tRock: { value: texture(rockUrl, { colour: true }) }, tRockBumps: { value: texture(rockBumpsUrl) } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockAt, vRockNormal;')
      .replace('#include <begin_vertex>', /* glsl */ `
        #include <begin_vertex>
        vRockAt = (batchingMatrix * vec4(position, 1.0)).xyz;
        vRockNormal = mat3(batchingMatrix) * (normal / vec3(dot(batchingMatrix[0], batchingMatrix[0]), dot(batchingMatrix[1], batchingMatrix[1]), dot(batchingMatrix[2], batchingMatrix[2])));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tRock, tRockBumps;\nvarying vec3 vRockAt, vRockNormal;')
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 rockN = normalize(vRockNormal), facing = abs(rockN), rockP = vRockAt * 0.42;
        vec3 px = dFdx(rockP), py = dFdy(rockP);
        // The axis it faces most, and the runner-up.
        ivec3 most = facing.x > facing.y && facing.x > facing.z ? ivec3(0, 1, 2) : facing.y > facing.z ? ivec3(1, 0, 2) : ivec3(2, 0, 1);
        ivec3 next = most.x == 0 ? (facing.y > facing.z ? ivec3(1, 0, 2) : ivec3(2, 0, 1))
                   : most.x == 1 ? (facing.x > facing.z ? ivec3(0, 1, 2) : ivec3(2, 0, 1))
                   : (facing.x > facing.y ? ivec3(0, 1, 2) : ivec3(1, 0, 2));
        vec4 one = textureGrad(tRock, vec2(rockP[most.y], rockP[most.z]), vec2(px[most.y], px[most.z]), vec2(py[most.y], py[most.z]));
        vec4 two = textureGrad(tRock, vec2(rockP[next.y], rockP[next.z]), vec2(px[next.y], px[next.z]), vec2(py[next.y], py[next.z]));
        float share = clamp((facing[most.x] - facing[next.x]) * 4.0, 0.0, 1.0) * 0.5 + 0.5;
        diffuseColor.rgb *= mix(two.rgb, one.rgb, share) * 1.25;`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec2 bump = textureGrad(tRockBumps, vec2(rockP[most.y], rockP[most.z]), vec2(px[most.y], px[most.z]), vec2(py[most.y], py[most.z])).xy * 2.0 - 1.0;
        vec3 push = vec3(0.0);
        push[most.y] = bump.x;
        push[most.z] = bump.y;
        rockN = normalize(rockN + push * 0.9);
        rockN.x *= uSeaPlace.z;
        normal = normalize((viewMatrix * vec4(rockN, 0.0)).xyz);`);
  };
  material.customProgramCacheKey = () => 'rock';
  return litBySea(material);
}

/** Corals. Whatever is soft leans with the swell, back and forth, each a little later than its neighbour. */
function coralMaterial() {
  const material = new THREE.MeshStandardMaterial({
    map: texture(coralUrl, { colour: true, repeat: false }), normalMap: texture(coralBumpsUrl, { repeat: false }),
    vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, alphaTest: 0.4, alphaToCoverage: true,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSwayTime = seaLight.uSeaTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSwayTime;\nattribute float aSway;')
      .replace('#include <begin_vertex>', /* glsl */ `
        #include <begin_vertex>
        if (aSway > 0.0) {
          vec3 root = batchingMatrix[3].xyz;
          float t = uSwayTime * 0.9 + root.x * 0.13 + root.z * 0.07;
          vec3 lean = vec3(sin(t) + 0.35 * sin(t * 2.3 + position.y * 3.0), 0.0, 0.3 * sin(t * 0.7 + 1.0));
          // The lean is in the world, the corner in its own turned space: turn it back.
          transformed += aSway * 0.22 * (transpose(mat3(batchingMatrix)) * lean) / dot(batchingMatrix[0], batchingMatrix[0]) * length(batchingMatrix[0]);
          transformed.y -= aSway * 0.05 * abs(sin(t));
        }`);
  };
  material.customProgramCacheKey = () => 'coral';
  return litBySea(material);
}
