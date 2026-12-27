import * as THREE from 'three';
import boilUrl from '../assets/water/boil.jpg';
import foamUrl from '../assets/water/foam.jpg';
import wavesUrl from '../assets/water/waves.jpg';
import type { Cues } from '../game/cues';
import type { Player } from '../player/player';
import { tuning } from '../tuning';
import { smoothstep } from '../utils/math';
import type { Sea } from '../wave/sea';
import { texture } from './assets';
import type { Daylight } from './daylight';
import { seaLight } from './underwaterLight';
import { WATER_FRAGMENT, WATER_VERTEX } from './waterShader';

/** After this many metres the pattern on the water repeats. Lets the scroll wrap round without a jump. */
const PATTERN = 256;
const wrap = (v: number) => ((v % PATTERN) + PATTERN) % PATTERN;

const { water } = tuning;
const { uHazeDeep, uHazeLight, uSunUp, uSight } = seaLight;
/** A colour from the tuning file. Read again every frame, so that you can play with it in the debug panel. */
const paint = () => ({ value: new THREE.Color() });

/**
 * HOW WATER LOOKS
 *
 * The sea (waveMesh.ts) and the lip that falls off it (whitewater.ts) are one body of
 * water, so they share this: the same shader, the same light, the same numbers. What the
 * shader does with them is explained in waterShader.ts.
 *
 * Both meshes hang at z = `base`, and everything sent to the graphics chip is measured
 * from there, so that the numbers stay small however far you surf.
 */
export class WaterLook {
  base = 0;
  readonly eye = new THREE.Vector3(); // the camera, in the scene

  private time = 0;
  private uniforms = {
    tWaves: { value: texture(wavesUrl) },
    tFoam: { value: texture(foamUrl) },
    tBoil: { value: texture(boilUrl) },
    // Where things are
    uEye: { value: new THREE.Vector3() },
    uSurfer: { value: new THREE.Vector2() },
    uSide: { value: 1 }, // -1 when the world is mirrored
    uFlow: { value: new THREE.Vector2() }, // which piece of real water is at x = 0, z = base
    uDrift: { value: new THREE.Vector4() }, // ripples wander by themselves too
    uRoll: { value: new THREE.Vector2() }, // white water tumbles down the front, two layers at two speeds
    uTime: { value: 0 },
    uWave: { value: new THREE.Vector4() }, // z of the breaking point; pocket and lip start, in metres ahead of it; throw of the lip
    // What the sea has to say, see game/cues.ts
    uCatch: { value: new THREE.Vector3() }, // z of the peak, x of its crest, how much
    uDive: { value: new THREE.Vector2() }, // x of the crest, how much
    uRide: { value: new THREE.Vector4() }, // pocket, behind, ahead, jump
    uTube: { value: new THREE.Vector4() }, // open, enter, inside, left
    uClosing: { value: 0 },
    // Light
    uSunFrom: { value: new THREE.Vector3() }, // the real sun, or the moon
    uSunshine: paint(),
    // The look
    uDeep: paint(), uBody: paint(), uThin: paint(), uGlow: paint(), uDull: paint(),
    uFoam: paint(), uFoamShade: paint(), uEmber: paint(),
    uRipples: { value: 0 }, uClear: { value: 0 }, uGlitter: { value: 0 }, uSunThrough: { value: 0 }, uOldFoam: { value: 0 }, uLumps: { value: 0 },
  };

  constructor(
    private sea: Sea,
    private player: Player,
    readonly cues: Cues,
  ) {}

  /** Call this first, every frame. `eye` is the camera, straight from the mirrored world. */
  update(dt: number, base: number, eye: THREE.Vector3) {
    const { sea, player, cues, uniforms: u } = this;
    const { wave } = sea;
    this.base = base;
    this.eye.copy(eye);
    this.eye.x *= wave.spec.dir;
    this.time += dt;
    const t = this.time;

    u.uEye.value.set(this.eye.x, this.eye.y, this.eye.z - base);
    u.uSurfer.value.set(player.u, player.z - base);
    u.uSide.value = wave.spec.dir;
    u.uFlow.value.set(wrap(sea.flow), wrap(base));
    u.uDrift.value.set((t * 0.008) % 1, (t * 0.014) % 1, (-t * 0.04) % 1, (t * 0.055) % 1);
    u.uRoll.value.set(wrap(t * water.tumble), wrap(t * water.tumble * 0.4));
    u.uTime.value = t % 1000;
    u.uWave.value.set(wave.pocketZ - base, wave.pocketCenter, wave.lipStart, wave.lipThrow);

    const k = player.u >= 0 ? 0 : -1; // the wave that will reach you next
    const crest = k * tuning.sea.spacing;
    u.uCatch.value.set(cues.peakZ - base, crest, sea.at(k) ? cues.catch : 0);
    u.uDive.value.set(crest, cues.dive);
    u.uRide.value.set(cues.pocket, cues.behind, cues.ahead, cues.jump);
    u.uTube.value.set(wave.tube, cues.enter, cues.inside, cues.left);
    u.uClosing.value = cues.closing;
  }

  setLight(sky: Daylight) {
    const u = this.uniforms;
    const dark = sky.night > 0.5;
    const from = dark ? sky.moon : sky.sun;
    const up = smoothstep(-0.12, 0.03, from.y); // nothing to see once it has set
    u.uSunFrom.value.copy(from);
    u.uSunshine.value.copy(dark ? sky.light : sky.glow).lerp(sky.light, 0.5).multiplyScalar(sky.power * up);

    u.uDeep.value.set(water.deep);
    u.uBody.value.set(water.body);
    u.uThin.value.set(water.thin);
    u.uGlow.value.set(water.glow);
    u.uDull.value.set(water.dull);
    u.uFoam.value.set(water.foam);
    u.uFoamShade.value.set(water.foamShade);
    u.uEmber.value.set(water.ember);
    u.uRipples.value = water.ripples;
    u.uClear.value = water.murk;
    u.uGlitter.value = water.glitter;
    u.uSunThrough.value = water.sunThrough;
    u.uLumps.value = water.lumps;
    u.uOldFoam.value = water.oldFoam;
  }

  /**
   * A standard material, for the sun, shadows, fog and the mirrored sky that Three.js
   * then hands to its shader. But the shader is all ours.
   */
  material(kind: 'SEA' | 'LIP') {
    const material = new THREE.MeshStandardMaterial({
      transparent: true, side: THREE.DoubleSide, forceSinglePass: true, // both sides: you can dive, and ride inside
    });
    material.defines = { ...material.defines, [kind]: '' };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms, { uHazeDeep, uHazeLight, uSunUp, uSight });
      shader.vertexShader = WATER_VERTEX;
      shader.fragmentShader = WATER_FRAGMENT;
    };
    material.customProgramCacheKey = () => `water ${kind}`;
    return material;
  }
}
