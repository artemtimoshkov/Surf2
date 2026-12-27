import * as THREE from 'three';
import { tuning } from '../tuning';
import type { Trip } from '../game/trip';
import type { Day } from '../game/day';
import { lerp, smoothstep } from '../utils/math';
import { Daylight } from './daylight';
import { palette } from './palette';
import { Picture } from './picture';
import { Sky } from './sky';

/** Renderer, lights, shadows, sky and fog. Nothing here affects gameplay. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  /** The light of this moment. */
  readonly daylight = new Daylight();
  private sky = new Sky();
  private sunLight = new THREE.DirectionalLight();
  private skyLight = new THREE.HemisphereLight();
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
    this.setQuality(1);
    document.body.appendChild(this.renderer.domElement);

    this.picture = new Picture(this.renderer);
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
    this.world.add(this.sunLight, this.sunLight.target);
    this.scene.add(this.world, this.skyLight);

    this.world.add(this.sky.group);
  }

  /** `scale` 1 = as sharp as is useful, lower = fewer pixels. */
  setQuality(scale: number) {
    this.scale = scale;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, tuning.quality.maxPixelRatio) * scale);
  }

  resize(width: number, height: number) {
    this.setQuality(this.scale); // the window may have moved to a sharper screen
    this.renderer.setSize(width, height);
  }

  /**
   * Lights, shadows, sky and fog for this moment. Shadows are drawn round `focus`,
   * a place in the scene. Under the surface you see blue, and not very far.
   */
  setLight(day: Day, focus: THREE.Vector3, under: boolean) {
    const { daylight: d, sunLight, skyLight, fog } = this;
    d.update(day);
    sunLight.color.copy(d.light);
    sunLight.intensity = d.power;
    // Cheat: the light comes from over the camera's shoulder rather than from the
    // visible sun, otherwise the surfer is a dark silhouette the whole ride.
    const height = lerp(0.42, 0.8, Math.max(d.night, smoothstep(0, 0.45, d.sun.y))); // long low light in the evening
    this.aim(focus, height);
    skyLight.color.copy(d.above);
    skyLight.groundColor.copy(d.below);
    skyLight.intensity = d.fill * tuning.picture.fill;
    this.sky.update(d);
    this.reflect(day.hour);
    fog.color.copy(under ? d.dim(palette.underwater) : d.horizon);
    fog.near = under ? 4 : 70;
    fog.far = under ? 60 : 480;
    this.sky.group.visible = !under;
    this.scene.background = under ? fog.color : null;
  }

  /** Move the light along with the surfer, in whole shadow pixels, so that the edges of shadows do not crawl. */
  private aim(focus: THREE.Vector3, height: number) {
    const { shadowReach, shadowPixels } = tuning.picture;
    const pixel = ((2 * shadowReach) / shadowPixels) * 4;
    const snap = (v: number) => Math.round(v / pixel) * pixel;
    const { target } = this.sunLight;
    target.position.set(snap(focus.x), snap(focus.y), snap(focus.z));
    this.sunLight.position.set(0.75, height, -0.45).normalize().multiplyScalar(120).add(target.position);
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
    this.sky.group.position.copy(camera.position); // the sky is infinitely far away
    this.sky.group.position.x *= dir; // from scene position back to un-mirrored world position
    this.picture.render(this.scene, camera, trip, dt);
  }
}
