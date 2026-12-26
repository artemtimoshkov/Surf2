import * as THREE from 'three';
import type { Trip } from '../game/trip';
import { tuning } from '../tuning';

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

/**
 * The melting itself, once per pixel. `k` is how far gone we are, `t` is time.
 * Everything here moves slowly on purpose: it should swim, never flash.
 */
const MELT = /* glsl */ `
  uniform sampler2D tScene, tDepth, tBefore;
  uniform mat4 uUnproject;
  uniform vec3 uEye;
  uniform float k, t, uAspect, uColour, uSky, uTrails;
  varying vec2 vUv;

  vec3 rainbow(float x) {
    return 0.5 + 0.5 * cos(6.2832 * (x + vec3(0.0, 0.33, 0.67)));
  }
  /** Turn all colours round the colour wheel. */
  vec3 turnHue(vec3 c, float a) {
    const vec3 grey = vec3(0.57735);
    return c * cos(a) + cross(grey, c) * sin(a) + grey * dot(grey, c) * (1.0 - cos(a));
  }
  float brightness(vec3 c) {
    return dot(c, vec3(0.3, 0.6, 0.1));
  }

  void main() {
    vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
    float r = length(p);
    float outside = smoothstep(0.08, 0.6, r); // the middle, where you surf, stays the calmest
    float melt = k * mix(0.3, 1.0, outside);

    // 1. Where to look: breathe in and out, swirl round the middle, and ripple.
    p *= 1.0 - k * (0.055 + 0.035 * sin(t * 0.6));
    float swirl = k * 0.16 * sin(t * 0.31) * outside;
    p = mat2(cos(swirl), -sin(swirl), sin(swirl), cos(swirl)) * p;
    p += melt * 0.016 * vec2(
      sin(p.y * 7.0 + t * 1.1) + 0.7 * sin(p.y * 15.0 - t * 0.8 + p.x * 5.0),
      cos(p.x * 6.0 - t * 0.9) + 0.7 * sin(p.x * 13.0 + t * 0.7 - p.y * 4.0));
    vec2 uv = p / vec2(uAspect, 1.0) + 0.5;

    // 2. Red, green and blue drift apart towards the edges.
    vec2 split = p * melt * (0.022 + 0.012 * sin(t * 0.7));
    vec3 col = vec3(texture2D(tScene, uv + split).r, texture2D(tScene, uv).g, texture2D(tScene, uv - split).b);
    float light = brightness(col);

    // 3. The sky is empty, so there is room for a kaleidoscope. It hangs in the world, not on the screen.
    float isSky = step(0.99999, texture2D(tDepth, uv).r) * k * uSky;
    if (isSky > 0.0) {
      vec4 far = uUnproject * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
      vec3 dir = normalize(far.xyz / far.w - uEye);
      const float APART = 6.2832 / 5.0; // five of them round the horizon
      vec2 q = vec2(mod(atan(dir.x, dir.z) + 0.2, APART) - APART * 0.5, asin(clamp(dir.y, -1.0, 1.0)) - 0.42);
      float ring = length(q);
      const float SLICE = 6.2832 / 10.0;
      float a = abs(mod(atan(q.y, q.x) + t * 0.07 + ring * 0.8 * sin(t * 0.17), SLICE) - SLICE * 0.5);
      vec2 f = ring * vec2(cos(a), sin(a));
      float petals = sin(ring * 26.0 - t * 1.1 + 2.0 * sin(f.x * 18.0 + t * 0.5))
                   + sin(f.y * 42.0 + t * 0.8) + sin((f.x - f.y) * 30.0 - t * 0.6);
      vec3 paint = rainbow(petals * 0.13 + ring * 0.7 - t * 0.05 + 0.72);
      paint = mix(paint * paint, vec3(0.4, 0.03, 0.8), 0.35) * (0.8 + 0.25 * petals);
      col = mix(col, max(paint, 0.0), isSky * 0.85);
    }

    // 4. Colours slide round the wheel, and everything leans towards purple.
    float c = k * uColour;
    vec3 wild = turnHue(col, c * (0.7 * sin(t * 0.23) + 0.9 * sin(r * 4.0 - t * 0.45) + 0.8 * light));
    wild = max(mix(vec3(brightness(wild)), wild, 1.0 + 1.3 * c), 0.0);
    float shade = clamp(light, 0.0, 1.0);
    vec3 purple = mix(vec3(0.05, 0.0, 0.2), vec3(0.42, 0.02, 0.85), smoothstep(0.0, 0.3, shade));
    purple = mix(purple, vec3(1.0, 0.16, 0.72), smoothstep(0.25, 0.65, shade));
    purple = mix(purple, vec3(1.0, 0.78, 0.7), smoothstep(0.65, 1.0, shade));
    // In drifting patches it is one or the other. Half and half everywhere would only make grey.
    float patches = sin(p.x * 2.6 + 1.6 * sin(p.y * 3.1 + t * 0.29) + t * 0.21) + 0.5 * sin(p.y * 4.0 - t * 0.33);
    col = mix(col, mix(wild, purple, smoothstep(-1.5, 0.1, patches) * 0.75 + 0.2), c);

    // 5. Rainbow lines creep along everything that is equally bright.
    float line = abs(fract(light * 5.0 - t * 0.16) - 0.5);
    col += rainbow(light * 1.5 + r - t * 0.09) * smoothstep(0.4, 0.5, line) * 0.4 * melt * uColour;

    // 6. Trails: some of the last picture stays, a little bigger and turned.
    float turn = 0.006 * sin(t * 0.4);
    vec2 b = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * ((vUv - 0.5) * vec2(uAspect, 1.0)) * 0.985;
    vec3 before = texture2D(tBefore, b / vec2(uAspect, 1.0) + 0.5).rgb;
    col = mix(col, turnHue(before, 0.03), uTrails * k * mix(0.45, 0.95, outside));

    gl_FragColor = vec4(max(col, 0.0), 1.0);
  }`;

const SHOW = /* glsl */ `
  uniform sampler2D tPicture;
  varying vec2 vUv;
  void main() {
    gl_FragColor = vec4(texture2D(tPicture, vUv).rgb, 1.0);
    #include <colorspace_fragment>
  }`;

/**
 * Draws the scene through a Magic Shake: first into a picture off screen, then that
 * picture gets melted, and the result is shown and kept for the trails of the next
 * frame. When you are sober none of this runs, and the game draws straight to the screen.
 */
export class TripView {
  private scene: THREE.WebGLRenderTarget | null = null;
  private now: THREE.WebGLRenderTarget | null = null;
  private before: THREE.WebGLRenderTarget | null = null;
  private size = new THREE.Vector2();
  private melt = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: MELT, depthTest: false, depthWrite: false,
    uniforms: {
      tScene: { value: null }, tDepth: { value: null }, tBefore: { value: null },
      uUnproject: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() },
      k: { value: 0 }, t: { value: 0 }, uAspect: { value: 1 }, uColour: { value: 1 }, uSky: { value: 1 }, uTrails: { value: 0 },
    },
  });
  private show = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: SHOW, depthTest: false, depthWrite: false,
    uniforms: { tPicture: { value: null } },
  });
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.melt);
  private camera = new THREE.Camera();

  constructor(private renderer: THREE.WebGLRenderer) {
    this.quad.frustumCulled = false;
  }

  /** Make the off-screen pictures as big as the screen, or let go of them. */
  private prepare(on: boolean) {
    this.renderer.getDrawingBufferSize(this.size);
    const fewer = Math.min(1, Math.sqrt(tuning.trip.maxPixels / (this.size.x * this.size.y)));
    const { x, y } = this.size.multiplyScalar(fewer).round();
    if (this.scene && on && this.scene.width === x && this.scene.height === y) return;
    for (const target of [this.scene, this.now, this.before]) {
      target?.depthTexture?.dispose();
      target?.dispose();
    }
    this.scene = this.now = this.before = null;
    if (!on) return;
    const type = THREE.HalfFloatType;
    const mirror = THREE.MirroredRepeatWrapping; // looking just past the edge shows no smears
    this.scene = new THREE.WebGLRenderTarget(x, y, { type, samples: 4, wrapS: mirror, wrapT: mirror, depthTexture: new THREE.DepthTexture(x, y) });
    this.now = new THREE.WebGLRenderTarget(x, y, { type, depthBuffer: false });
    this.before = new THREE.WebGLRenderTarget(x, y, { type, depthBuffer: false });
    this.fresh = true;
  }
  private fresh = true; // nothing in `before` yet

  /** False if there is nothing to do, and the scene should be drawn the normal way. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, trip: Trip, dt: number): boolean {
    const k = trip.level;
    if (k <= 0) {
      if (this.scene) this.prepare(false);
      return false;
    }
    this.prepare(true);
    const { renderer, melt } = this;
    const u = melt.uniforms;
    const s = tuning.trip;

    renderer.setRenderTarget(this.scene);
    renderer.render(scene, camera);

    u.tScene.value = this.scene!.texture;
    u.tDepth.value = this.scene!.depthTexture;
    u.tBefore.value = this.before!.texture;
    u.uUnproject.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    u.uEye.value.setFromMatrixPosition(camera.matrixWorld);
    u.k.value = k * s.melt;
    u.t.value = trip.time;
    u.uAspect.value = this.size.x / this.size.y;
    u.uColour.value = s.colour;
    u.uSky.value = s.sky;
    // The same trail whatever the frame rate. Paused, the picture stands still.
    u.uTrails.value = this.fresh ? 0 : Math.exp(-dt / s.trails);
    this.fresh = false;
    if (dt > 0) {
      this.draw(melt, this.now);
      [this.now, this.before] = [this.before, this.now];
    }
    this.show.uniforms.tPicture.value = this.before!.texture;
    this.draw(this.show, null);
    return true;
  }

  private draw(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quad, this.camera);
  }
}
