import * as THREE from 'three';
import colourUrl from '../assets/beach/bits.webp';
import bumpsUrl from '../assets/beach/bits_bumps.jpg';
import marksUrl from '../assets/beach/marks.jpg';
import type { Player } from '../player/player';
import { tuning } from '../tuning';
import { hash, lerp, smoothstep } from '../utils/math';
import { classNear, palms, sitters, shacks, sunbathers, towers, umbrellas, type PropRow } from '../wave/beach';
import { groundAt } from '../wave/ground';
import { texture } from './assets';
import { PACKED_NORMAL, PACKED_ROUGHNESS } from './beachMaterial';
import { ShoreRow } from './shoreRow';

const ground = (inland: number, z: number) => groundAt(tuning.coast.shore + inland, z);

/** Turn a flat thing the way the sand slopes. */
function lie(d: THREE.Object3D, inland: number, z: number, turn: number) {
  const slopeX = (ground(inland + 0.5, z) - ground(inland - 0.5, z)) / 1;
  const slopeZ = (ground(inland, z + 0.5) - ground(inland, z - 0.5)) / 1;
  normal.set(-slopeX, 1, -slopeZ).normalize();
  d.quaternion.setFromUnitVectors(UP, normal).multiply(spin.setFromAxisAngle(UP, turn));
}
const UP = new THREE.Vector3(0, 1, 0);
const normal = new THREE.Vector3();
const spin = new THREE.Quaternion();

/** Shells, pebbles, coral, driftwood: most of it in a wavering line where the highest wave left it. */
export function makeFlotsam() {
  const map = texture(colourUrl, { colour: true, repeat: false });
  const material = new THREE.MeshStandardMaterial({
    map, normalMap: texture(bumpsUrl, { repeat: false }), alphaTest: 0.4, alphaToCoverage: true, roughness: 0.9,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  material.onBeforeCompile = (shader) => {
    // Red and green of its colour say which of the 16 pictures it shows, blue how light it is.
    shader.vertexShader = shader.vertexShader
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vNormalMapUv = (uv * 0.96 + 0.02 + floor(instanceColor.rg * 4.0 + 0.5)) / 4.0;')
      .replace('#include <color_vertex>', 'vColor = vec4(vec3(instanceColor.b), 1.0);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', PACKED_ROUGHNESS).replace('#include <normal_fragment_maps>', PACKED_NORMAL);
  };
  material.customProgramCacheKey = () => 'flotsam';

  const weed = (id: number) => hash(id * 3.7) < 0.5;
  const cell = new THREE.Color();
  const row = new ShoreRow(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), 380, 0.33, (id, d) => {
    const z = hash(id * 2.9) * 0.33;
    const along = id * 0.33 + z;
    const line = tuning.beach.wetTo + 0.6 + 1.3 * Math.sin(along * 0.11) + 0.7 * Math.sin(along * 0.37);
    const stray = hash(id * 8.1) ** 3;
    const inland = line + (weed(id) ? (hash(id * 5.1) - 0.5) * 0.8 : (hash(id * 5.1) - 0.45) * 2 + stray * 24 * (hash(id * 1.7) < 0.75 ? 1 : -0.2));
    d.position.set(inland, ground(inland, along) + 0.012, z);
    // Weed lies in mats, stretched along the line. Everything else lies any way it likes.
    lie(d, inland, along, weed(id) ? Math.PI / 2 + Math.cos(along * 0.11) * 0.14 + (hash(id * 6.1) - 0.5) * 0.7 : hash(id * 6.1) * 6.3);
    const size = weed(id) ? lerp(0.35, 0.85, hash(id * 4.3)) : lerp(0.16, 0.34, hash(id * 4.3) ** 2);
    const swept = inland > classNear(along).inland - 7.5 && Math.abs(along - classNear(along).z) < 6; // clean sand for the yoga class
    d.scale.set(size * (weed(id) ? lerp(1.3, 2.4, hash(id * 5.9)) : 1), 1, size).multiplyScalar(swept ? 0 : 1);
  }, (id) => {
    const which = weed(id) ? 8 + Math.floor(hash(id * 9.7) * 4) : [0, 1, 2, 3, 4, 5, 6, 7, 12, 13, 14, 15, 15, 15][Math.floor(hash(id * 9.7) * 14)];
    return cell.setRGB((which % 4) / 4, (3 - Math.floor(which / 4)) / 4, lerp(0.9, 1.4, hash(id * 7.3)));
  }, material, { reach: 40 });
  row.mesh.receiveShadow = true;
  return row;
}

// --- Marks: grey pictures that make the sand under them darker or lighter.

const LEFT = 0;
const RIGHT = 1;
const ROUND = 2;
const SQUARE = 3;

/**
 * Flat pictures laid over the sand that multiply its light: 0.5 = leave it alone,
 * less = darker. So they work on wet and dry sand, by day and by night.
 */
class Marks {
  readonly mesh: THREE.InstancedMesh;
  /** Which picture, and how strong. */
  private kind: THREE.InstancedBufferAttribute;
  private dummy = new THREE.Object3D();

  constructor(private room: number) {
    const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.kind = new THREE.InstancedBufferAttribute(new Float32Array(room * 2), 2);
    geometry.setAttribute('kind', this.kind);
    const material = new THREE.ShaderMaterial({
      uniforms: { tMarks: { value: texture(marksUrl, { repeat: false }) } },
      vertexShader: /* glsl */ `
        #include <common>
        attribute vec2 kind;
        varying vec2 vUv;
        varying vec3 vLight;
        varying float vStrong;
        void main() {
          vUv = vec2((uv.x * 0.98 + 0.01 + kind.x) / 4.0, uv.y);
          // Where the light comes from, seen by the mark itself. The same for sun and moon, see scene.ts.
          vLight = transpose(mat3(instanceMatrix)) * vec3(0.75, 0.0, -0.45);
          vec3 transformed = position;
          #include <project_vertex>
          vStrong = kind.y * smoothstep(150.0, 60.0, -mvPosition.z);
          // The big one under the shack leaves together with the shack when the camera is inside it (see shacks.ts).
          float away = length((modelViewMatrix * instanceMatrix[3]).xz);
          if (length(instanceMatrix[0].xyz) > 5.0) vStrong *= smoothstep(6.0, 9.0, away);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tMarks;
        varying vec2 vUv;
        varying vec3 vLight;
        varying float vStrong;
        void main() {
          vec3 mark = texture2D(tMarks, vUv).rgb - 0.5;
          float side = dot(mark.xy, normalize(vLight).xz * vec2(1.0, -1.0));
          gl_FragColor = vec4(vec3(0.5 + clamp(mark.b * 0.9 + side * 0.55 * step(vUv.x, 0.5), -0.5, 0.35) * vStrong), 1.0);
        }`,
      transparent: true, depthWrite: false, toneMapped: false,
      // Twice (what is there) times (the mark).
      blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor,
      polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, room);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -5; // before the water and everything else you can see through
    this.mesh.count = 0;
  }

  lay(i: number, picture: number, strong: number, inland: number, z: number, turn: number, long: number, wide = long) {
    if (i >= this.room) return;
    const d = this.dummy;
    d.position.set(inland, ground(inland, z) + 0.015, z);
    lie(d, inland, z, turn);
    d.scale.set(wide, 1, long);
    d.updateMatrix();
    this.mesh.setMatrixAt(i, d.matrix);
    this.kind.setXY(i, picture, strong);
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    this.mesh.instanceMatrix.needsUpdate = this.kind.needsUpdate = true;
  }

  fade(i: number, strong: number) {
    this.kind.setY(i, strong);
    this.kind.needsUpdate = true;
  }

  clear() {
    this.mesh.count = 0;
  }
}

/** The soft darkness where something stands on the sand. Real shadows are only drawn near you, this always. */
export class Contacts {
  private marks = new Marks(260);
  readonly mesh = this.marks.mesh;
  private at = NaN;

  update(shore: number, z: number) {
    this.mesh.position.x = shore;
    const HOP = 10;
    if (Math.round(z / HOP) === this.at) return;
    this.at = Math.round(z / HOP);
    const { marks } = this;
    const { contact } = tuning.beach;
    marks.clear();
    let n = 0;
    const each = (row: PropRow, reach: number, lay: (id: number, inland: number, z: number, scale: number) => void) => {
      for (let id = Math.ceil((z - reach) / row.gap); id <= (z + reach) / row.gap; id++) {
        const prop = row.at(id);
        if (prop.scale) lay(id, prop.inland, prop.z, prop.scale);
      }
    };
    each(shacks, 200, (_, x, at) => {
      marks.lay(n++, SQUARE, contact * 1.25, x, at, 0, 11.4, 9);
      marks.lay(n++, SQUARE, contact, x, at, 0, 7.8, 6.1);
    });
    each(towers, 200, (_, x, at) => {
      marks.lay(n++, SQUARE, contact * 0.8, x, at, 0, 8.6, 8.6);
      for (const [dx, dz] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2], [-6.5, 0]]) marks.lay(n++, ROUND, contact, x + dx, at + dz, 0, 1.5);
    });
    each(palms, 130, (_, x, at, scale) => marks.lay(n++, ROUND, contact * 1.3, x, at, 0, 2.6 * scale));
    each(umbrellas, 130, (_, x, at) => {
      marks.lay(n++, ROUND, contact * 0.7, x - 0.5, at + 0.3, 0, 4.6);
      marks.lay(n++, ROUND, contact, x, at, 0, 0.7);
    });
    each(sunbathers, 60, (_, x, at) => marks.lay(n++, SQUARE, contact * 0.8, x, at, 0, 1.9, 3.2));
    each(sitters, 60, (_, x, at) => marks.lay(n++, ROUND, contact, x, at, 0, 2.1));
  }
}

/** Your own footprints. They fade after a while, sooner where the waves reach. */
export class Footprints {
  private marks = new Marks(tuning.beach.footprints);
  readonly mesh = this.marks.mesh;
  private prints = Array.from({ length: tuning.beach.footprints }, () => ({ age: Infinity, wet: 0 }));
  private next = 0;
  private lastX = 0;
  private lastZ = 0;
  private left = false;

  update(dt: number, shore: number, player: Player, walking: boolean) {
    this.mesh.position.x = shore;
    const inland = player.u - shore;
    const gone = Math.hypot(inland - this.lastX, player.z - this.lastZ);
    if (gone > tuning.walk.step * 0.7) {
      // A jump further than a step means you were put somewhere else, or came out of the sea.
      if (walking && gone < 3 && player.depth < 0.02) this.step(inland, player.z, Math.atan2(player.z - this.lastZ, inland - this.lastX));
      this.lastX = inland;
      this.lastZ = player.z;
    }
    const { printTime, printDepth } = tuning.beach;
    this.prints.forEach((print, i) => {
      if (print.age > printTime) return;
      print.age += dt * lerp(1, 6, print.wet);
      this.marks.fade(i, printDepth * (1 - smoothstep(printTime * 0.55, printTime, print.age)));
    });
  }

  private step(inland: number, z: number, way: number) {
    this.left = !this.left;
    const side = this.left ? 0.13 : -0.13;
    const x = inland + Math.sin(way) * side;
    const at = z - Math.cos(way) * side;
    // The toes of the picture point along -Z before it is turned.
    this.marks.lay(this.next, this.left ? LEFT : RIGHT, tuning.beach.printDepth, x, at, -way - Math.PI / 2 + (this.left ? 0.1 : -0.1), 0.62);
    Object.assign(this.prints[this.next], { age: 0, wet: 1 - smoothstep(tuning.beach.mirrorTo, tuning.beach.wetTo, x) });
    this.next = (this.next + 1) % this.prints.length;
  }
}
