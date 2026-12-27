import * as THREE from 'three';
import type { Cues } from '../game/cues';
import type { Player } from '../player/player';
import { tuning } from '../tuning';
import { clamp, damp, lerp } from '../utils/math';
import type { Sea } from '../wave/sea';
import { foamMaterial, wrapFoam } from './foam';

/**
 * THE SEA SHOWS THE WAY
 *
 * Two signs, drawn with nothing but foam and light on the water:
 *
 *   The lane    A wave you can catch is coming. Threads of foam drift together into a
 *               lane towards the beach, from where the wave will break. They bend like
 *               arrow heads and move the way you must swim, faster as it gets closer.
 *   The pool    White water is coming and you have to dive. The water round you goes
 *               dark and calm, and a ring of foam closes in on it. Ring meets pool: now.
 *
 * Both are sheets draped over the real surface. When they have nothing to say they are not drawn.
 */
export class Guides {
  readonly group = new THREE.Group();
  private lane = new Drape(laneGrid(), LANE);
  private pool = new Drape(poolGrid(), POOL);
  private moved = 0; // how far the lines of the lane have drifted, metres
  private laneZ = 0;
  private laneOn = false;

  constructor(
    private sea: Sea,
    private player: Player,
    private cues: Cues,
  ) {
    this.lane.mesh.renderOrder = 3;
    this.pool.mesh.renderOrder = 4;
    this.group.add(this.lane.mesh, this.pool.mesh);
  }

  /** Drawn once before anything is on, invisibly: then the graphics card has its programs ready and the game does not stutter later. */
  private ready = false;

  update(dt: number) {
    const { cues, player: p, sea } = this;
    const g = tuning.guides;
    if (!this.ready) {
      this.ready = this.lane.mesh.visible = this.pool.mesh.visible = true;
      return;
    }

    const lane = cues.catch * (1 - cues.dive);
    this.lane.mesh.visible = lane > 0.01;
    if (this.lane.mesh.visible) {
      // From the place to be, just down the line from the peak. If you are not there, the lane is beside you: swim over.
      const want = p.z + clamp(cues.peakZ + tuning.paddle.startAhead - p.z, -25, 25);
      this.laneZ = this.laneOn ? lerp(this.laneZ, want, damp(3, dt)) : want;
      this.moved = (this.laneOn ? this.moved : 0) + lerp(g.laneSlow, g.laneFast, lane * lane) * dt;
      const { uSay, uMoved } = this.lane.uniforms;
      uSay.value = lane;
      uMoved.value = this.moved;
      this.lane.lay(sea, p.u, this.laneZ);
    }
    this.laneOn = this.lane.mesh.visible;

    this.pool.mesh.visible = cues.dive > 0.01;
    if (this.pool.mesh.visible) {
      this.pool.uniforms.uSay.value = cues.dive;
      this.pool.lay(sea, p.u, p.z);
    }
  }
}

/** A flat grid that is laid over the water, every corner at the height of the surface there. */
class Drape {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private position: THREE.BufferAttribute;
  private flat: Float32Array; // x and z of every corner, metres from the middle

  constructor({ places, index }: Grid, look: Look) {
    this.flat = Float32Array.from(places);
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array((places.length / 2) * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('aFlat', new THREE.BufferAttribute(this.flat, 2));
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, foamMaterial(look));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  get uniforms() {
    return this.mesh.material.uniforms;
  }

  lay(sea: Sea, u: number, z: number) {
    const { flat, position } = this;
    this.mesh.position.set(u, 0, z);
    this.uniforms.uFrom.value.set(wrapFoam(u + sea.wave.x), wrapFoam(z));
    for (let i = 0; i < position.count; i++) {
      const dx = flat[i * 2];
      const dz = flat[i * 2 + 1];
      position.setXYZ(i, dx, sea.surface(u + dx, z + dz) + 0.03, dz);
    }
    position.needsUpdate = true;
  }
}

interface Grid { places: number[]; index: number[] }
interface Look { vertex: string; fragment: string; uniforms: Record<string, THREE.IUniform> }

/** Rows of corners joined up into triangles. */
function grid(rows: number, columns: number, place: (r: number, c: number) => [number, number]): Grid {
  const places: number[] = [];
  const index: number[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= columns; c++) {
      places.push(...place(r, c));
      if (!r || !c) continue;
      const a = r * (columns + 1) + c;
      const b = a - columns - 1;
      index.push(b - 1, a - 1, a, b - 1, a, b);
    }
  }
  return { places, index };
}

const LANE_ROWS = 36;
const LANE_COLUMNS = 10;
function laneGrid() {
  const { laneAhead, laneBehind, laneWidth } = tuning.guides;
  return grid(LANE_ROWS, LANE_COLUMNS, (r, c) => [lerp(-laneBehind, laneAhead, r / LANE_ROWS), lerp(-1, 1, c / LANE_COLUMNS) * laneWidth * 1.7]);
}

const POOL_RINGS = 16;
const POOL_ROUND = 48;
function poolGrid() {
  const { ringFrom, ringWidth } = tuning.guides;
  const reach = ringFrom + ringWidth * 2;
  return grid(POOL_RINGS, POOL_ROUND, (r, c) => {
    const radius = reach * (r / POOL_RINGS) ** 1.3; // finer near you
    const angle = (c / POOL_ROUND) * Math.PI * 2;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
}

/** Both look at their own flat metres, and at metres that stay put on the sea for the pattern of the foam. */
const VERTEX = /* glsl */ `
  attribute vec2 aFlat;
  varying vec2 vFlat, vAt;
  void pass() {
    vFlat = aFlat;
    vAt = aFlat + uFrom;
  }`;

const g = tuning.guides;

const LANE: Look = {
  vertex: VERTEX,
  uniforms: {
    uSay: { value: 0 }, uMoved: { value: 0 },
    uLane: { value: new THREE.Vector4(g.laneWidth, g.laneGap, g.laneFoam, g.laneGlint) },
    uEnds: { value: new THREE.Vector2(-g.laneBehind, g.laneAhead) }, uClear: { value: g.laneClear },
  },
  fragment: /* glsl */ `
    uniform float uSay, uMoved;
    uniform vec4 uLane; // width, gap, foam, glint
    uniform vec2 uEnds;
    uniform float uClear;
    varying vec2 vFlat, vAt;
    void paint() {
      vec3 cloud = texture2D(uFoam, vAt / 24.0).rgb;
      vec3 small = texture2D(uFoam, vAt / 8.0).rgb;
      // At first the threads wander about far apart. They come together as the wave gets closer.
      float together = smoothstep(0.0, 0.7, uSay);
      float wander = mix(5.0, 1.9, together);
      float across = vFlat.y / mix(1.65, 1.0, together) + (cloud.b - 0.5) * wander;
      float off = abs(across) / uLane.x;
      float along = vFlat.x + (small.b - 0.5) * wander + (cloud.g - 0.5) * 0.4;

      // Bent like arrow heads: the middle of each line runs ahead of its ends.
      float line = (along + pow(off, 1.3) * uLane.x * 0.85 - uMoved) / uLane.y;
      float saw = fract(line);
      float which = fract(sin(floor(line) * 12.99) * 437.58); // no two lines are the same
      float front = smoothstep(0.80, 0.93, saw) * smoothstep(1.0, 0.95, saw); // sharp in front...
      float wash = smoothstep(0.25, 0.95, saw) * smoothstep(1.0, 0.95, saw); // ...with foam trailing behind
      float ends = smoothstep(uEnds.x, uEnds.x + 6.0, vFlat.x) * smoothstep(uEnds.y, uEnds.y - 16.0, vFlat.x);
      float body = smoothstep(1.05, 0.45 + 0.3 * which, off) * (0.6 + 0.4 * which) * ends;
      // Long loose threads drift in from its sides.
      float thread = texture2D(uFoam, vec2((vAt.x - uMoved) / 48.0, vAt.y / 6.0)).r;
      float edge = smoothstep(0.45, 0.9, off) * smoothstep(1.45, 1.0, off) * smoothstep(0.55, 0.95, thread) * ends;

      float loud = 0.35 + 0.65 * uSay;
      float cover = ((front * 0.95 + wash * 0.42) * body + edge * 0.55) * uLane.z * loud * smoothstep(0.0, 0.25, uSay) * 1.35;
      float foam = min(1.0, lace(vAt / 4.0, cover) * 0.8 + lace(vAt.yx / 2.0 + 0.4, cover * 0.7) * 0.35);
      // The water in front of each line stands up a little and catches the light.
      float glint = (front + wash * 0.08) * body * uLane.w * uSay * uSay * (0.35 + 0.65 * small.g);
      vec3 shine = (uKey + uSky) * vec3(0.5, 1.0, 0.86);
      // In between, the water turns smooth and clear: green light, no old foam.
      float clear = smoothstep(1.1, 0.5, off) * ends * uClear * smoothstep(0.05, 0.6, uSay);
      vec3 green = (uKey + uSky) * mix(vec3(0.004, 0.075, 0.085), vec3(0.02, 0.24, 0.21), wash * uSay);
      vec3 water = mix(green, shine, min(1.0, glint * 0.6));
      float under = max(clear, glint * 0.5);
      float alpha = foam + under * (1.0 - foam);
      gl_FragColor = vec4(mix(water, foamLight(0.4 + 0.6 * foam) * (1.0 + 0.35 * uSay), foam / max(alpha, 0.001)), min(alpha, 1.0));
    }`,
};

const POOL: Look = {
  vertex: VERTEX,
  uniforms: {
    uSay: { value: 0 },
    uPool: { value: new THREE.Vector4(g.poolRadius, g.poolDark, g.ringFrom, g.ringWidth) },
    uBright: { value: g.ringBright },
  },
  fragment: /* glsl */ `
    uniform float uSay, uBright;
    uniform vec4 uPool; // radius, dark, where the ring starts, its width
    varying vec2 vFlat, vAt;
    void paint() {
      vec3 cloud = texture2D(uFoam, vAt / 12.0).rgb;
      float now = smoothstep(0.9, 1.0, uSay);
      float r = length(vFlat) + (cloud.b - 0.5) * mix(1.1, 0.35, uSay);
      float ring = mix(uPool.z, uPool.x + uPool.w * 0.55, uSay);

      // The pool: calm and dark, you look straight down into it.
      float pool = smoothstep(uPool.x + 0.25, uPool.x - 0.7, r);
      // All the water that the ring has not crossed yet is a little calmer too.
      float quiet = smoothstep(ring + 0.5, ring - 1.5, r) * 0.3;
      float dark = max(pool, quiet) * uPool.y * smoothstep(0.0, 0.25, uSay);

      // The ring: a crisp edge inwards, lace trailing off outwards.
      float width = uPool.w * mix(1.25, 0.8, uSay);
      float d = (r - ring) / width;
      float band = smoothstep(-0.75, -0.35, d) * exp(-max(0.0, d) * 1.5);
      // Threads of foam that it pulls in with it.
      float angle = atan(vFlat.y, vFlat.x);
      float threads = texture2D(uFoam, vec2(angle * 0.95493, r * 0.05 + uSay * 0.35)).r;
      float tail = smoothstep(0.0, 0.6, d) * exp(-max(0.0, d) * 0.55) * smoothstep(0.6, 0.95, threads);
      float cover = (band * 1.05 + tail * 0.4) * smoothstep(0.0, 0.15, uSay) * mix(0.75, 1.0, uSay);
      float foam = min(1.0, lace(vAt / 3.0, cover) * 0.85 + lace(vAt.yx / 1.5 + 0.4, cover * 0.75) * 0.4);

      vec3 deep = (uKey + uSky) * vec3(0.004, 0.035, 0.05);
      // The rim of the pool shines, and flares up when it is time.
      float fromRim = (r - uPool.x) / 0.16; // squared by hand: pow() of a negative number may be anything
      float rim = exp(-fromRim * fromRim) * smoothstep(0.1, 0.5, uSay) * mix(0.1 + 0.4 * cloud.g, 1.0, now);
      vec3 light = foamLight(0.45 + 0.55 * foam) * mix(1.0, uBright, uSay);
      vec3 colour = mix(deep, light, max(foam, rim * 0.8));
      float alpha = max(max(foam, rim * 0.8), dark);
      gl_FragColor = vec4(colour, alpha);
    }`,
};
