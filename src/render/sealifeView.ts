import * as THREE from 'three';
import dolphinUrl from '../assets/sea/dolphin.webp';
import fishUrl from '../assets/sea/fish.webp';
import turtleUrl from '../assets/sea/turtle.webp';
import turtleBumpsUrl from '../assets/sea/turtle_n.webp';
import type { SeaLife } from '../game/sealife';
import { tuning } from '../tuning';
import { clamp, damp, lerp } from '../utils/math';
import type { Sea } from '../wave/sea';
import { FISH_KINDS, HIP, LIMB, makeDolphin, makeFish, makeTurtle, SHOULDER } from './animalShapes';
import { texture } from './assets';
import { bendSpine } from './loft';
import { litBySea } from './underwaterLight';

const nose = new THREE.Vector3();
const side = new THREE.Vector3();
const back = new THREE.Vector3();
const size = new THREE.Vector3();
/** How an animal is swimming right now goes to the GPU with it: a few numbers each. */
const swim = new THREE.Vector4();

/** What we remember of an animal from one frame to the next, to see how it moves. */
interface Motion { phase: number; heading: number; bend: number }
const still = (_: unknown, i: number): Motion => ({ phase: i * 2.4, heading: 0, bend: 0 });
const turnBetween = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * Draws the animals. Where they are and where they look comes from game/sealife.ts.
 * How a body bends while it swims is worked out here, and then corner by corner on the
 * GPU. All fish are one draw call, and so are the turtles, and the dolphins.
 */
export class SeaLifeView {
  readonly group = new THREE.Group();
  private fish: THREE.BatchedMesh;
  private turtles: THREE.InstancedMesh;
  private strokes: THREE.InstancedBufferAttribute;
  private dolphins: THREE.InstancedMesh;
  private beats: THREE.InstancedBufferAttribute;
  private fishMoves: Motion[];
  private turtleMoves: Motion[];
  private dolphinMoves: Motion[];
  private at = new THREE.Object3D();
  private aim = new THREE.Matrix4();
  private last = 0;

  constructor(
    private life: SeaLife,
    private sea: Sea,
  ) {
    this.fishMoves = life.fish.map(still);
    this.turtleMoves = life.turtles.map(still);
    this.dolphinMoves = life.pod.map(still);
    this.fish = this.shoals();
    [this.turtles, this.strokes] = this.many(makeTurtle(), turtleMaterial(), life.turtles.length, 'aStroke');
    [this.dolphins, this.beats] = this.many(makeDolphin(), dolphinMaterial(), life.pod.length, 'aSwim');
    this.group.add(this.fish, this.turtles, this.dolphins);
    this.at.rotation.order = 'YXZ';
  }

  /** Several kinds of fish in one mesh. */
  private shoals() {
    const kinds = Array.from({ length: FISH_KINDS }, (_, i) => makeFish(i));
    const corners = kinds.reduce((n, g) => n + g.attributes.position.count, 0);
    const edges = kinds.reduce((n, g) => n + g.index!.count, 0);
    const mesh = new THREE.BatchedMesh(this.life.fish.length, corners, edges, fishMaterial());
    mesh.frustumCulled = false; // it does that for every fish by itself
    mesh.sortObjects = false;
    const ids = kinds.map((g) => mesh.addGeometry(g));
    let kind = -1;
    let shoal: unknown = null;
    for (const f of this.life.fish) {
      if (f.shoal !== shoal) kind++; // they come shoal by shoal
      shoal = f.shoal;
      const id = mesh.addInstance(ids[kind % ids.length]);
      mesh.setColorAt(id, swim); // spare numbers per fish, meant for a colour
    }
    return mesh;
  }

  private many(geometry: THREE.BufferGeometry, material: THREE.Material, count: number, name: string): [THREE.InstancedMesh, THREE.InstancedBufferAttribute] {
    const numbers = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, numbers);
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    return [mesh, numbers];
  }

  /** `playing` is false behind the title screen. `submerged`: is the camera under water? From above you cannot see the fish. */
  update(time: number, originZ: number, playing: boolean, submerged: boolean) {
    const { life } = this;
    const dt = clamp(time - this.last, 1e-4, 0.1);
    this.last = time;
    this.group.position.z = originZ; // measured from the player, to keep GPU numbers small
    this.fish.visible = playing && submerged;
    this.turtles.visible = playing;
    this.dolphins.visible = playing && life.podWave !== null;
    if (this.fish.visible) this.moveFish(dt, originZ);
    if (this.turtles.visible) this.moveTurtles(dt, originZ);
    if (this.dolphins.visible) this.moveDolphins(dt, originZ);
  }

  private moveFish(dt: number, originZ: number) {
    const { at, sea } = this;
    const u = tuning.under;
    this.life.fish.forEach((f, i) => {
      const m = this.fishMoves[i];
      at.position.set(f.x - sea.wave.x, f.y, f.z - originZ);
      const flat = Math.hypot(f.vx, f.vz);
      // Hanging nearly still, a fish keeps looking the way the shoal goes.
      const calm = Math.max(0, 0.3 - flat);
      const heading = Math.atan2(f.vx - Math.sin(f.shoal.heading) * calm, f.vz + Math.cos(f.shoal.heading) * calm);
      const turn = turnBetween(m.heading, heading) / dt;
      m.heading = heading;
      m.bend = lerp(m.bend, clamp(turn * 0.35, -1, 1), damp(6, dt));
      const speed = Math.hypot(flat, f.vy);
      m.phase = (m.phase + dt * (4 + speed * u.fishBeat)) % (Math.PI * 2);
      at.rotation.set(-Math.atan2(f.vy, flat + 0.5) * 0.8, heading, -m.bend * 0.55); // leaning into the turn shows the shiny side
      at.scale.setScalar(f.size * u.fishSize);
      at.updateMatrix();
      this.fish.setMatrixAt(i, at.matrix);
      this.fish.setColorAt(i, swim.set(m.phase, 0.09 + Math.min(speed * 0.02, 0.08), m.bend, 0));
    });
  }

  private moveTurtles(dt: number, originZ: number) {
    const { at, sea } = this;
    this.life.turtles.forEach((t, i) => {
      const m = this.turtleMoves[i];
      const turn = turnBetween(m.heading, t.heading) / dt;
      m.heading = t.heading;
      m.bend = lerp(m.bend, clamp(turn, -1, 1), damp(3, dt));
      m.phase = (m.phase + dt * (1.1 + t.speed * 0.75)) % (Math.PI * 2);
      const lift = Math.sin(m.phase);
      at.position.set(t.x - sea.wave.x, t.y - lift * 0.05, t.z - originZ);
      at.rotation.set(-t.up * 0.25 - Math.cos(m.phase) * 0.05, -t.heading, m.bend * 0.5);
      at.scale.setScalar(tuning.under.turtleSize);
      at.updateMatrix();
      this.turtles.setMatrixAt(i, at.matrix);
      this.strokes.setXYZ(i, m.phase, clamp(0.7 + t.speed * 0.12, 0.7, 1.25), m.bend);
    });
    this.turtles.instanceMatrix.needsUpdate = this.strokes.needsUpdate = true;
  }

  private moveDolphins(dt: number, originZ: number) {
    const { sea } = this;
    const long = tuning.under.dolphinSize;
    size.setScalar(long);
    this.life.pod.forEach((d, i) => {
      const m = this.dolphinMoves[i];
      // Nose first, then the back as nearly upright as the nose allows.
      nose.copy(d.nose);
      const speed = Math.max(4, nose.length());
      nose.normalize();
      side.crossVectors(back.copy(d.back), nose).normalize();
      back.crossVectors(nose, side);
      // The body follows its own path: over the top of a leap it is curved like a bow. (`heading` is the pitch here.)
      const pitch = Math.asin(clamp(nose.y, -1, 1));
      const curve = clamp(((pitch - m.heading) / dt / speed) * long * tuning.under.dolphinArch, -1.6, 1.6);
      m.heading = pitch;
      m.bend = lerp(m.bend, curve, damp(6, dt));
      const flying = d.y > sea.surface(d.x - sea.wave.x, d.z) + 0.5;
      m.phase = (m.phase + dt * (flying ? 3 : 7.5)) % (Math.PI * 2);
      this.aim.makeBasis(side, back, nose).scale(size).setPosition(d.x - sea.wave.x + back.x * 0.12, d.y + back.y * 0.12, d.z - originZ);
      this.dolphins.setMatrixAt(i, this.aim);
      this.beats.setXYZ(i, m.phase, flying ? 0.03 : 0.085, m.bend);
    });
    this.dolphins.instanceMatrix.needsUpdate = this.beats.needsUpdate = true;
  }
}

// --- How they are painted, and how they bend.

/** A wave that runs down the spine and grows towards the tail, on top of the curve of the whole body. `swimming`: phase, strength, curve. */
const spine = (swimming: string, waves: number) => /* glsl */ `
  #include <beginnormal_vertex>
  vec3 swum = position;
  {
    vec3 s = ${swimming};
    float t = 0.55 - position.z;
    float a = s.x + position.z * ${waves.toFixed(1)};
    bendSpine(swum, objectNormal,
      s.y * t * t * sin(a) + 0.5 * s.z * position.z * position.z,
      s.y * (${waves.toFixed(1)} * t * t * cos(a) - 2.0 * t * sin(a)) + s.z * position.z);
  }`;
const SWUM = '#include <begin_vertex>\ntransformed = swum;';

function fishMaterial() {
  const material = new THREE.MeshStandardMaterial({ map: texture(fishUrl, { colour: true, repeat: false }), roughness: 0.5, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${bendSpine('x')}`)
      .replace('#include <color_vertex>', 'vColor = vec4(1.0); // the colour of a fish is how it swims, see setColorAt')
      .replace('#include <beginnormal_vertex>', spine('getBatchingColor(getIndirectIndex(gl_DrawID)).xyz', 5))
      .replace('#include <begin_vertex>', SWUM);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat silver = (1.0 - diffuseColor.a) / 0.7;\ndiffuseColor.a = 1.0;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = silver * 0.85;\nroughnessFactor = mix(roughnessFactor, 0.26, silver);');
  };
  material.customProgramCacheKey = () => 'fish';
  return litBySea(material);
}

function dolphinMaterial() {
  // Wet rubber: dark, smooth, and it mirrors the sky.
  const material = new THREE.MeshPhysicalMaterial({ map: texture(dolphinUrl, { colour: true, repeat: false }), roughness: 0.42, clearcoat: 0.8, clearcoatRoughness: 0.16, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 aSwim;\n${bendSpine('y')}`)
      .replace('#include <beginnormal_vertex>', spine('aSwim', 3.2))
      .replace('#include <begin_vertex>', SWUM);
  };
  material.customProgramCacheKey = () => 'dolphin';
  return litBySea(material);
}

const vec = (v: THREE.Vector3) => `vec3(${v.toArray().map((n) => n.toFixed(3)).join()})`;

/**
 * Turtles do not paddle, they fly: the front flippers beat like wings, the tips a
 * little later than the shoulders, and the front edge dips on the way down.
 */
function turtleMaterial() {
  const material = new THREE.MeshStandardMaterial({
    map: texture(turtleUrl, { colour: true, repeat: false }), normalMap: texture(turtleBumpsUrl, { repeat: false }), roughness: 0.55, side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `
        #include <common>
        attribute vec3 aLimb; // which one, which side, how far along it
        attribute vec3 aStroke; // phase, strength, turning
        mat3 turnX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
        mat3 turnY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
        mat3 turnZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
        void moveLimb(inout vec3 p, inout vec3 n) {
          float limb = aLimb.x, side = aLimb.y, t = aLimb.z;
          float beat = aStroke.x, strength = aStroke.y;
          vec3 joint = vec3(0.0);
          mat3 turn = mat3(1.0);
          if (limb > ${LIMB.head - 0.5}) {
            joint = vec3(0.0, 0.0, 0.42);
            turn = turnY(-aStroke.z * 0.45) * turnX(-0.05 + 0.06 * cos(beat));
          } else if (limb > ${LIMB.rear - 0.5}) {
            joint = ${vec(HIP)} * vec3(side, 1.0, 1.0);
            turn = turnY(side * 0.25 * sin(beat * 1.0 + side)) * turnZ(side * (0.2 * sin(beat + 2.0) - 0.15) * t);
          } else if (limb > ${LIMB.front - 0.5}) {
            joint = ${vec(SHOULDER)} * vec3(side, 1.0, 1.0);
            float flap = strength * (0.62 * sin(beat - 1.0 * t) * (0.6 + 0.6 * t) + 0.08);
            float dip = -strength * 0.55 * cos(beat - 0.5 * t) * smoothstep(0.0, 0.4, t);
            float reach = side * strength * 0.22 * cos(beat);
            // Dip round the middle of the flipper itself.
            vec3 middle = vec3(p.x, joint.y, joint.z + 0.02 - 0.42 * t * t);
            p = middle + turnX(dip) * (p - middle);
            n = turnX(dip) * n;
            turn = turnY(reach) * turnZ(side * flap);
          }
          p = joint + turn * (p - joint);
          n = turn * n;
        }`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 swum = position;\nmoveLimb(swum, objectNormal);')
      .replace('#include <begin_vertex>', SWUM);
  };
  material.customProgramCacheKey = () => 'turtle';
  return litBySea(material);
}
