import * as THREE from 'three';
import puffsUrl from '../assets/spray/puffs.webp';
import { tuning } from '../tuning';
import { damp } from '../utils/math';
import { groundAt } from '../wave/ground';
import type { Sea } from '../wave/sea';
import { texture } from './assets';
import { THROUGH, waterLight } from './waterLight';

const { kinds } = tuning.spray;
export type Kind = keyof typeof kinds;
const KINDS = Object.keys(kinds) as Kind[];
/** Which row of the picture book each kind is in (see tools/make_spray.py). Soft ones are drawn first. */
const ROW: Record<Kind, number> = { drops: 0, threads: 1, mist: 2, bursts: 3 };
const ORDER: Kind[] = ['mist', 'bursts', 'threads', 'drops'];

/** One puff of water in the air. Each is a little picture of many drops. */
export class Puff {
  age = 0;
  life = 0; // seconds in total. 0 = free
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0; vz = 0;
  size = 1; // times the normal one
  thick = 1; // times the normal one
  turn = 0; // radians
  spin = 0;
  cell = 0;
  /** 1 = in the open, 0 = in the dark of a barrel. */
  light = 1;
  /** 0..1 lit up gold. */
  gold = 0;
  /** How much the breeze gets hold of it: 0 in a barrel. */
  wind = 1;
}

const FLOATS = 14; // per puff

/**
 * All the water in the air: drops, threads, mist and bursts. A fixed number of each,
 * and when they run out the oldest is used again, so riding never allocates memory.
 * One draw call. Each puff is a flat picture that always faces the camera.
 */
export class Particles {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private pools = Object.fromEntries(KINDS.map((k) => [k, Array.from({ length: kinds[k].max }, () => new Puff())])) as Record<Kind, Puff[]>;
  private next = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>;
  private data: THREE.InstancedInterleavedBuffer;

  constructor(private sea: Sea) {
    const total = KINDS.reduce((sum, k) => sum + kinds[k].max, 0);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.data = new THREE.InstancedInterleavedBuffer(new Float32Array(total * FLOATS), FLOATS).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aPlace', new THREE.InterleavedBufferAttribute(this.data, 4, 0)); // where, and half its size
    geometry.setAttribute('aMove', new THREE.InterleavedBufferAttribute(this.data, 4, 4)); // stretched this way, turned this far
    geometry.setAttribute('aLook', new THREE.InterleavedBufferAttribute(this.data, 4, 8)); // which picture, thickness, light, gold
    geometry.setAttribute('aWater', new THREE.InterleavedBufferAttribute(this.data, 2, 12)); // metres above the water, and its slope
    this.mesh = new THREE.Mesh(geometry, material());
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6; // in front of everything on the water
  }

  /** Throw some water into the air. Fill in the place and the speed of what you get back. */
  spawn(kind: Kind): Puff {
    const pool = this.pools[kind];
    const p = pool[this.next[kind]];
    this.next[kind] = (this.next[kind] + 1) % pool.length;
    p.age = 0;
    p.life = kinds[kind].life * (0.65 + Math.random() * 0.7);
    p.size = 0.6 + Math.random() * 0.8;
    p.turn = Math.random() * Math.PI * 2;
    p.spin = (Math.random() - 0.5) * 1.2;
    p.cell = ROW[kind] * 4 + Math.floor(Math.random() * 4);
    p.thick = p.light = p.wind = 1;
    p.gold = p.vx = p.vy = p.vz = 0;
    return p;
  }

  reset() {
    for (const kind of KINDS) for (const p of this.pools[kind]) p.life = 0;
  }

  shift(dx: number) {
    for (const kind of KINDS) for (const p of this.pools[kind]) p.x += dx;
  }

  /** Move everything on, and hand it to the graphics card. `z` = where the player is, to keep the numbers small. */
  update(dt: number, z: number) {
    this.mesh.position.z = z;
    let shown = 0;
    for (const kind of ORDER) {
      for (const p of this.pools[kind]) {
        if (p.life <= 0) continue;
        this.move(p, kind, dt);
        if (p.life > 0) this.write(p, kind, shown++, z);
      }
    }
    this.mesh.geometry.instanceCount = shown;
    this.mesh.visible = shown > 0;
    this.data.needsUpdate = true;
  }

  private move(p: Puff, kind: Kind, dt: number) {
    const k = kinds[kind];
    p.age += dt;
    if (p.age >= p.life) {
      p.life = 0;
      return;
    }
    const held = damp(k.drag, dt); // by the air, which blows out to sea
    p.vx += (-tuning.spray.breeze * p.wind - p.vx) * held;
    p.vy += -p.vy * held * 0.5 - k.gravity * dt;
    p.vz -= p.vz * held;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.turn += p.spin * dt;
    if (k.soft || p.vy > 0) return; // soft ones melt into the water by themselves
    const floor = Math.max(this.sea.surface(p.x, p.z), groundAt(p.x + this.sea.wave.x, p.z));
    if (p.y < floor - 0.15) p.life = 0;
  }

  private write(p: Puff, kind: Kind, index: number, z: number) {
    const k = kinds[kind];
    const a = this.data.array as Float32Array;
    const old = p.age / p.life;
    let i = index * FLOATS;
    a[i++] = p.x;
    a[i++] = p.y;
    a[i++] = p.z - z;
    a[i++] = (k.size / 2) * p.size * (1 + (k.grow - 1) * Math.sqrt(old));
    a[i++] = p.vx * k.stretch;
    a[i++] = p.vy * k.stretch;
    a[i++] = p.vz * k.stretch;
    a[i++] = p.turn;
    a[i++] = p.cell;
    a[i++] = k.thick * p.thick * Math.min(1, old * 9) * (1 - old) * (2 - (1 - old)); // in quickly, out gently
    a[i++] = p.light;
    a[i++] = p.gold;
    if (k.soft) {
      const water = Math.max(this.sea.surface(p.x, p.z), groundAt(p.x + this.sea.wave.x, p.z));
      a[i++] = p.y - water;
      a[i] = (this.sea.surface(p.x + 0.5, p.z) - water) / 0.5;
    } else {
      a[i++] = 99;
      a[i] = 0;
    }
  }
}

function material() {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...waterLight, uPuffs: { value: texture(puffsUrl, { repeat: false }) }, uGold: { value: tuning.spray.gold } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      ${THROUGH}
      attribute vec4 aPlace, aMove, aLook;
      attribute vec2 aWater;
      varying vec2 vUv, vTurn;
      varying vec3 vSun, vLook;
      varying float vThrough, vAbove;
      void main() {
        mat3 toEye = mat3(modelViewMatrix);
        vec3 centre = (modelViewMatrix * vec4(aPlace.xyz, 1.0)).xyz;

        // Which way is "up" for this picture? Flying water points where it flies.
        vec3 fly = toEye * aMove.xyz;
        vec2 seen = fly.xy - centre.xy * fly.z / min(centre.z, -0.5);
        float fast = length(seen);
        vec2 turned = vec2(sin(aMove.w), cos(aMove.w));
        vec2 along = normalize(mix(turned, seen / max(fast, 0.001), smoothstep(0.02, 0.25, fast)));
        float longer = 1.0 + min(fast, 1.6);
        vec2 offset = vec2(along.y, -along.x) * position.x / sqrt(longer) + along * position.y * longer;
        vec3 transformed = aPlace.xyz + (vec3(offset, 0.0) * toEye) * aPlace.w;
        #include <project_vertex>
        #include <fog_vertex>

        vUv = (vec2(mod(aLook.x, 4.0), 3.0 - floor(aLook.x / 4.0)) + 0.5 + position.xy * 0.498) / 4.0;
        vTurn = along;
        vSun = toEye * uSun;
        vThrough = shinesThrough(centre, vSun);
        // Melt into the water, and fade right in front of the lens.
        vec3 from = transformed - aPlace.xyz;
        float above = (aWater.x + from.y - from.x * aWater.y) / sqrt(1.0 + aWater.y * aWater.y); // the water is a slope
        vAbove = 0.25 + above / (0.4 + aPlace.w * 0.9);
        vLook = aLook.yzw;
        vLook.x *= smoothstep(0.6, 2.6 + aPlace.w, -centre.z);
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D uPuffs;
      uniform vec3 uKey, uRim, uSky;
      uniform float uGold;
      varying vec2 vUv, vTurn;
      varying vec3 vSun, vLook;
      varying float vThrough, vAbove;
      void main() {
        vec4 puff = texture2D(uPuffs, vUv);
        float alpha = puff.a * vLook.x * smoothstep(0.0, 1.0, vAbove);
        if (alpha < 0.004) discard;
        vec2 side = puff.rg * 2.0 - 1.0; // which way it gets more light from, turned along with the picture
        side = vec2(vTurn.y, -vTurn.x) * side.x + vTurn * side.y;
        float deep = 0.72 + 0.42 * puff.b; // light bounces about in there until it gets out again
        vec3 light = uKey * vLook.y * clamp(deep + dot(side, vSun.xy) * 0.9, 0.2, 1.5);
        light += uSky * mix(0.35, 1.0, vLook.y) * (deep + side.y * 0.45);
        // Thin parts let the sun through, thick ones do not.
        vec3 through = uRim * vThrough * (1.0 - 0.6 * puff.a) * vLook.y;
        light += through + vLook.z * uGold * vec3(1.0, 0.62, 0.22) * (0.35 + uRim) * 0.5 * (1.0 - 0.5 * puff.a);
        gl_FragColor = vec4(light * vec3(0.88, 0.96, 1.02), alpha);
        #include <fog_fragment>
      }`,
  });
}
