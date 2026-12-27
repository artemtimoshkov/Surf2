import * as THREE from 'three';
import { tuning } from '../tuning';
import type { Trip } from '../game/trip';
import type { Day } from '../game/day';
import { damp, lerp, smoothstep } from '../utils/math';
import { Daylight } from './daylight';
import { palette } from './palette';
import { Picture } from './picture';
import { Sky } from './sky';

const UP = new THREE.Vector3(0, 1, 0);
// Scratch, for `aim`.
const from = new THREE.Vector3();
const real = new THREE.Vector3();
const across = new THREE.Vector3();
const along = new THREE.Vector3();

/** Renderer, lights, shadows, sky and fog. Nothing here affects gameplay. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  /** The light of this moment. */
  readonly daylight = new Daylight();
  private sky = new Sky();
  private sunLight = new THREE.DirectionalLight();
  /** The low sun from behind, without shadows: a golden edge round everybody at the end of the day. */
  private rimLight = new THREE.DirectionalLight();
  private skyLight = new THREE.HemisphereLight();
  private ashore = 0; // 0 in the water, 1 on the sand, and quickly from one to the other
  private scale = 1;
  private fog = new THREE.Fog(palette.skyHorizon);
  /**
   * Everything lives in here. Waves only ever peel towards +Z, so for a left
   * we flip this group like a mirror. `mirrored` must match the camera's.
   */
  readonly world = new THREE.Group();
  private picture: Picture;

  /** Turns the sky into something shiny things can reflect. */
  private reflector: THREE.PMREMGenerator;
  private reflection: THREE.WebGLRenderTarget | null = null;
  private reflectedAt = NaN; // the hour it was made

  constructor() {
    // No antialias here: the picture is smoothed off screen, see picture.ts.
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.picture = new Picture(this.renderer);
    this.setQuality(1);
    document.body.appendChild(this.renderer.domElement);

    this.reflector = new THREE.PMREMGenerator(this.renderer);
    this.scene.fog = this.fog;

    // Sharp shadows near the surfer only. Further away nobody would see them.
    const { shadowReach, shadowPixels } = tuning.picture;
    const { shadow } = this.sunLight;
    this.sunLight.castShadow = true;
    shadow.mapSize.set(shadowPixels, shadowPixels);
    shadow.camera = new THREE.OrthographicCamera(-shadowReach, shadowReach, shadowReach, -shadowReach, 1, 260);
    shadow.bias = -0.0004;
    shadow.normalBias = 0.05;
    shadow.radius = tuning.picture.shadowSoft;
    this.world.add(this.sunLight, this.sunLight.target, this.rimLight, this.rimLight.target);
    this.scene.add(this.world, this.skyLight);

    this.world.add(this.sky.group);
  }

  /** `scale` 1 = as sharp as is useful, lower = fewer pixels. */
  setQuality(scale: number) {
    this.scale = scale;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, tuning.quality.maxPixelRatio) * scale);
    this.picture.cheap = scale < tuning.picture.cheapBelow;
  }

  resize(width: number, height: number) {
    this.setQuality(this.scale); // the window may have moved to a sharper screen
    this.renderer.setSize(width, height);
  }

  /**
   * Lights, shadows, sky and fog for this moment. Shadows are drawn round `focus`, a place
   * in the scene. Under the surface you see blue, and not very far.
   */
  setLight(day: Day, focus: THREE.Vector3, under: boolean, walking: boolean, dt: number) {
    const { daylight: d, sunLight, rimLight, skyLight, fog } = this;
    d.update(day);
    this.ashore = lerp(this.ashore, walking ? 1 : 0, damp(2, dt));
    sunLight.color.copy(d.light);
    sunLight.intensity = d.power;
    this.aim(focus);
    const low = (1 - smoothstep(0.1, 0.45, d.sun.y)) * smoothstep(-0.06, 0.02, d.sun.y);
    rimLight.position.copy(d.sun).setY(Math.max(0.12, d.sun.y));
    rimLight.color.copy(d.light);
    rimLight.intensity = d.power * low * tuning.picture.rim * (1 - this.ashore);
    skyLight.color.copy(d.above);
    skyLight.groundColor.copy(d.below);
    skyLight.intensity = d.fill * tuning.picture.fill * (1 + 2 * low * this.ashore);
    this.sky.update(d, day.hour, dt, this.renderer.getPixelRatio());
    this.reflect(day.hour);
    this.picture.night = d.night;
    if (under) fog.color.copy(d.dim(palette.underwater));
    // A bit darker than the sky itself, and less wild at sunset. So the sea still ends in a line, and far hills do not glow.
    else fog.color.copy(d.above).multiplyScalar(d.sky * 1.6).lerp(d.horizon, 0.55).multiplyScalar(0.85);
    fog.near = under ? 4 : tuning.picture.fogNear;
    fog.far = under ? 60 : tuning.picture.fogFar;
    this.sky.group.visible = !under;
    this.scene.background = under ? fog.color : null;
  }

  /**
   * Where the key light comes from. A cheat: over the camera's shoulder rather than from the sun
   * you see, otherwise the surfer is a dark silhouette the whole ride. Only when you walk on the
   * beach at the end of the day it is the real sun: there the long shadows would give us away.
   */
  private aim(focus: THREE.Vector3) {
    const { sun, night } = this.daylight;
    const high = Math.max(night, smoothstep(0, 0.45, sun.y));
    from.set(0.75, lerp(0.42, 0.8, high), -0.45).normalize(); // long low light in the evening
    if (high < 1 && this.ashore > 0) {
      real.copy(sun).setY(Math.max(0.24, sun.y)).normalize();
      from.lerp(real, this.ashore * (1 - high)).normalize();
    }
    // Move along with the surfer in whole shadow pixels, as the light sees them, so that the edges of shadows do not crawl.
    const pixel = (2 * tuning.picture.shadowReach) / tuning.picture.shadowPixels;
    across.crossVectors(UP, from).normalize();
    along.crossVectors(from, across);
    const { target } = this.sunLight;
    const snap = (v: number) => Math.round(v / pixel) * pixel;
    target.position.set(0, 0, 0)
      .addScaledVector(across, snap(focus.dot(across)))
      .addScaledVector(along, snap(focus.dot(along)))
      .addScaledVector(from, Math.round(focus.dot(from)));
    this.sunLight.position.copy(from).multiplyScalar(120).add(target.position);
  }

  /** Every now and then, take a new picture of the sky for the reflections. */
  private reflect(hour: number) {
    if (Math.abs(hour - this.reflectedAt) < tuning.picture.reflectEvery) return;
    this.reflectedAt = hour;
    const next = this.reflector.fromScene(this.sky.reflected, 0, 1, 3000);
    this.scene.environment = next.texture;
    this.scene.environmentIntensity = tuning.picture.reflections;
    this.reflection?.dispose();
    this.reflection = next;
  }

  render(camera: THREE.PerspectiveCamera, dir: 1 | -1, trip: Trip, dt: number) {
    this.world.scale.x = dir;
    camera.getWorldDirection(this.daylight.look);
    this.daylight.look.x *= dir;
    this.sky.group.position.copy(camera.position); // the sky is infinitely far away
    this.sky.group.position.x *= dir; // from scene position back to un-mirrored world position
    this.picture.render(this.scene, camera, trip, dt);
  }
}
