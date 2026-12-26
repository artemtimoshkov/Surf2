import * as THREE from 'three';
import { tuning } from '../tuning';
import type { Trip } from '../game/trip';
import { palette } from './palette';
import { TripView } from './tripView';

/** Renderer, lights, sky and fog. Nothing here affects gameplay. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  private sky = new THREE.Group();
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

    const sunDir = new THREE.Vector3(0.55, 0.42, 0.8).normalize();
    // Cheat: the light comes from over the camera's shoulder rather than from the
    // visible sun, otherwise the surfer is a dark silhouette the whole ride.
    const sunLight = new THREE.DirectionalLight('#fff4dc', 2.2);
    sunLight.position.set(0.75, 0.8, -0.45);
    this.world.add(sunLight, sunLight.target);
    this.scene.add(this.world, new THREE.HemisphereLight('#f2fcff', '#7cc4cc', 1.75));

    // Gradient sky: a big sphere coloured by how high each vertex is.
    const dome = new THREE.SphereGeometry(1500, 24, 24);
    const pos = dome.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const t = Math.pow(Math.max(0, pos.getY(i) / 1500), 0.6);
      c.lerpColors(palette.skyHorizon, palette.skyTop, t).toArray(colors, i * 3);
    }
    dome.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const skyMat = { side: THREE.BackSide, fog: false, depthWrite: false };
    this.sky.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ ...skyMat, vertexColors: true })));

    // Big soft sun: a disc with two fainter halos.
    for (const [radius, opacity] of [[190, 0.18], [135, 0.3], [90, 1]]) {
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 32),
        new THREE.MeshBasicMaterial({ color: palette.sun, transparent: true, opacity, fog: false, depthWrite: false }),
      );
      disc.position.copy(sunDir).multiplyScalar(1300);
      disc.lookAt(0, 0, 0);
      this.sky.add(disc);
    }
    this.sky.renderOrder = -1;
    this.world.add(this.sky);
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

  /** Under the surface you see blue, and not very far. */
  setUnderwater(under: boolean) {
    this.fog.color.copy(under ? palette.underwater : palette.skyHorizon);
    this.fog.near = under ? 4 : 70;
    this.fog.far = under ? 60 : 480;
    this.sky.visible = !under;
    this.scene.background = under ? palette.underwater : null;
  }

  render(camera: THREE.PerspectiveCamera, dir: 1 | -1, trip: Trip, dt: number) {
    this.world.scale.x = dir;
    this.sky.position.copy(camera.position); // the sky is infinitely far away
    this.sky.position.x *= dir; // from scene position back to un-mirrored world position
    if (!this.tripView.render(this.scene, camera, trip, dt)) this.renderer.render(this.scene, camera);
  }
}
