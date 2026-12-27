import * as THREE from 'three';
import type { Trip } from '../game/trip';
import { tuning } from '../tuning';
import { TripView } from './tripView';

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

/** Each bloom step is half the size of the one before. */
const BLOOM_STEPS = 4;

/**
 * From light to picture, like a film camera.
 *
 * The world is first drawn into an HDR target: numbers there are amounts of light and
 * may go far above 1, like the sun on wet water. Then:
 *   1. bloom: whatever is brighter than white bleeds a soft glow around itself
 *   2. tone mapping squeezes all that light into what a screen can show, the way
 *      film does: bright things roll off gently to white instead of clipping
 *   3. a light grade: contrast, saturation, darker corners
 *   4. a Magic Shake melts the result, if you had one (tripView.ts)
 */
export class Picture {
  private light: THREE.WebGLRenderTarget | null = null; // the world, in HDR
  private bloom: THREE.WebGLRenderTarget[] = [];
  private sober: THREE.WebGLRenderTarget | null = null; // the finished picture, only when a trip still has to melt it
  private trip: TripView;
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private size = new THREE.Vector2();

  /** Halve the picture. The first time also throws away everything that is not bright. */
  private shrink = pass(/* glsl */ `
    uniform sampler2D tFrom;
    uniform vec2 uTexel;
    uniform float uFrom;
    varying vec2 vUv;
    vec3 bright(vec2 uv) {
      vec3 c = min(texture2D(tFrom, uv).rgb, vec3(24.0)); // one crazy pixel must not flash
      float top = max(c.r, max(c.g, c.b));
      return c * max(0.0, top - uFrom) / max(top, 0.0001);
    }
    void main() {
      vec3 sum = bright(vUv + uTexel * vec2(-1, -1)) + bright(vUv + uTexel * vec2(1, -1))
               + bright(vUv + uTexel * vec2(-1, 1)) + bright(vUv + uTexel * vec2(1, 1));
      gl_FragColor = vec4(sum * 0.25, 1.0);
    }`, { tFrom: { value: null }, uTexel: { value: new THREE.Vector2() }, uFrom: { value: 0 } });

  /** Add a smaller, blurrier step back onto the bigger one. */
  private grow = pass(/* glsl */ `
    uniform sampler2D tFrom;
    uniform vec2 uTexel;
    varying vec2 vUv;
    void main() {
      vec3 sum = texture2D(tFrom, vUv).rgb * 4.0;
      for (int x = -1; x <= 1; x += 2) for (int y = -1; y <= 1; y += 2) sum += texture2D(tFrom, vUv + uTexel * vec2(x, y)).rgb * 2.0;
      sum += texture2D(tFrom, vUv + uTexel * vec2(2, 0)).rgb + texture2D(tFrom, vUv - uTexel * vec2(2, 0)).rgb
           + texture2D(tFrom, vUv + uTexel * vec2(0, 2)).rgb + texture2D(tFrom, vUv - uTexel * vec2(0, 2)).rgb;
      gl_FragColor = vec4(sum / 16.0, 1.0);
    }`, { tFrom: { value: null }, uTexel: { value: new THREE.Vector2() } });

  private develop = pass(/* glsl */ `
    uniform sampler2D tLight, tBloom;
    uniform bool uMore;
    uniform float uExposure, uBloom, uContrast, uSaturation, uCorners;
    varying vec2 vUv;
    // The film curve most games use (ACES, as fitted by Stephen Hill).
    vec3 film(vec3 c) {
      const mat3 into = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
      const mat3 back = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
      c = into * (c / 0.6);
      c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
      return clamp(back * c, 0.0, 1.0);
    }
    void main() {
      vec3 c = texture2D(tLight, vUv).rgb + texture2D(tBloom, vUv).rgb * uBloom;
      c = film(max(c, 0.0) * uExposure);
      c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
      c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
      c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSaturation);
      vec2 out_ = vUv - 0.5;
      c *= 1.0 - uCorners * smoothstep(0.25, 0.8, length(out_));
      // A pinch of noise, so skies have no visible steps in them.
      c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
      if (uMore) c = sRGBTransferEOTF(vec4(c, 1.0)).rgb; // more to come: back to amounts of light
      gl_FragColor = vec4(c, 1.0);
    }`, {
    uMore: { value: false }, tLight: { value: null }, tBloom: { value: null },
    uExposure: { value: 1 }, uBloom: { value: 0 }, uContrast: { value: 0 }, uSaturation: { value: 1 }, uCorners: { value: 0 },
  });

  constructor(private renderer: THREE.WebGLRenderer) {
    this.trip = new TripView(renderer);
    this.quad.frustumCulled = false;
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, trip: Trip, dt: number) {
    const { renderer } = this;
    const tripping = trip.level > 0;
    this.prepare(tripping);
    renderer.setRenderTarget(this.light);
    renderer.render(scene, camera);

    // Bloom: down the stairs, and back up again.
    const { shrink, grow, develop, bloom } = this;
    let from: THREE.Texture = this.light!.texture;
    let size = this.size.clone();
    for (const [i, to] of bloom.entries()) {
      shrink.uniforms.tFrom.value = from;
      shrink.uniforms.uTexel.value.set(1 / size.x, 1 / size.y);
      shrink.uniforms.uFrom.value = i ? 0 : tuning.picture.bloomFrom;
      this.draw(shrink, to);
      from = to.texture;
      size = new THREE.Vector2(to.width, to.height);
    }
    renderer.autoClear = false;
    for (let i = bloom.length - 1; i > 0; i--) {
      grow.uniforms.tFrom.value = bloom[i].texture;
      grow.uniforms.uTexel.value.set(1 / bloom[i].width, 1 / bloom[i].height);
      this.draw(grow, bloom[i - 1]);
    }
    renderer.autoClear = true;

    const u = develop.uniforms;
    const p = tuning.picture;
    u.tLight.value = this.light!.texture;
    u.tBloom.value = bloom[0].texture;
    u.uExposure.value = p.exposure;
    u.uBloom.value = p.bloom / bloom.length;
    u.uContrast.value = p.contrast;
    u.uSaturation.value = p.saturation;
    u.uCorners.value = p.corners;
    u.uMore.value = tripping;
    this.draw(develop, this.sober);
    if (this.sober) this.trip.render(this.sober.texture, this.light!.depthTexture!, camera, trip, dt);
    else this.trip.stop();
  }

  /** Targets the size of the screen. Only a trip needs to know how far away things are. */
  private prepare(withDepth: boolean) {
    const { x, y } = this.renderer.getDrawingBufferSize(this.size);
    if (this.light && this.light.width === x && this.light.height === y && !!this.light.depthTexture === withDepth) return;
    this.light?.depthTexture?.dispose();
    this.light?.dispose();
    this.sober?.dispose();
    for (const b of this.bloom) b.dispose();
    const type = THREE.HalfFloatType;
    const mirror = THREE.MirroredRepeatWrapping; // melting looks just past the edge
    this.light = new THREE.WebGLRenderTarget(x, y, {
      type, samples: tuning.picture.samples,
      depthTexture: withDepth ? new THREE.DepthTexture(x, y) : null,
    });
    this.sober = withDepth ? new THREE.WebGLRenderTarget(x, y, { type, depthBuffer: false, wrapS: mirror, wrapT: mirror }) : null;
    this.bloom = Array.from({ length: BLOOM_STEPS }, (_, i) =>
      new THREE.WebGLRenderTarget(Math.max(1, x >> (i + 1)), Math.max(1, y >> (i + 1)), { type, depthBuffer: false }));
  }

  private draw(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quad, this.camera);
  }
}

/** `grow` adds to what is there, the others replace it. */
function pass(fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
  const adds = !('uFrom' in uniforms) && !('tLight' in uniforms);
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false,
    blending: adds ? THREE.AdditiveBlending : THREE.NoBlending,
  });
}
