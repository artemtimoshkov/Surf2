import * as THREE from 'three';
import { tuning } from '../tuning';
import type { Trip } from '../game/trip';
import type { Weather } from '../game/weather';
import { lerp, smoothstep } from '../utils/math';
import { Daylight } from './daylight';
import { palette } from './palette';
import { Sky } from './sky';
import { TripView } from './tripView';

/** Renderer, lights, sky and fog. Nothing here affects gameplay. */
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
  private tripView: TripView;

  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.setQuality(1);
    document.body.appendChild(this.renderer.domElement);

    this.tripView = new TripView(this.renderer);
    this.scene.fog = this.fog;

    // Cheat: the light comes from over the camera's shoulder rather than from the
    // visible sun, otherwise the surfer is a dark silhouette the whole ride.
    this.sunLight.position.set(0.75, 0.8, -0.45);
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

  /** Lights, sky and fog for this moment. Under the surface you see blue, and not very far. */
  setLight(weather: Weather, under: boolean) {
    const { daylight: d, sunLight, skyLight, fog } = this;
    d.update(weather);
    sunLight.color.copy(d.light);
    sunLight.intensity = d.power;
    sunLight.position.y = lerp(0.42, 0.8, Math.max(d.night, smoothstep(0, 0.45, d.sun.y))); // long low light in the evening
    skyLight.color.copy(d.above);
    skyLight.groundColor.copy(d.below);
    skyLight.intensity = d.fill;
    this.sky.update(d);
    fog.color.copy(under ? d.dim(palette.underwater) : d.horizon);
    fog.near = under ? 4 : lerp(70, 35, d.storm);
    fog.far = under ? 60 : lerp(480, 330, d.storm);
    this.sky.group.visible = !under;
    this.scene.background = under ? fog.color : null;
  }

  render(camera: THREE.PerspectiveCamera, dir: 1 | -1, trip: Trip, dt: number) {
    this.world.scale.x = dir;
    this.sky.group.position.copy(camera.position); // the sky is infinitely far away
    this.sky.group.position.x *= dir; // from scene position back to un-mirrored world position
    if (!this.tripView.render(this.scene, camera, trip, dt)) this.renderer.render(this.scene, camera);
  }
}
