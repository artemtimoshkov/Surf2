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
  /** For slow machines. Takes effect with the next picture. */
  cheap = false;
  /** 0..1 */
  night = 0;
  private wasCheap = false;
  private light: THREE.WebGLRenderTarget | null = null; // the world, in HDR
  private bloom: THREE.WebGLRenderTarget[] = []; // each half the size of the one before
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
    vec4 sum = vec4(0.0);
    void add(vec2 uv) {
      vec3 c = clamp(texture2D(tFrom, uv).rgb, 0.0, 24.0);
      float top = max(c.r, max(c.g, c.b));
      if (uFrom > 0.0) {
        // One tiny glint must not flash like a lamp, so the brighter it is the less it counts.
        float share = 1.0 / (1.0 + 0.15 * top);
        sum += vec4(c * max(0.0, top - uFrom) / max(top, 0.0001) * share, share);
      } else sum += vec4(c, 1.0);
    }
    void main() {
      add(vUv + uTexel * vec2(-1, -1));
      add(vUv + uTexel * vec2(1, -1));
      add(vUv + uTexel * vec2(-1, 1));
      add(vUv + uTexel * vec2(1, 1));
      gl_FragColor = vec4(sum.rgb / sum.a, 1.0);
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
    uniform float uExposure, uBloom, uContrast, uSaturation, uCorners, uShoulder, uBlacks, uNightEyes;
    uniform vec3 uShadows, uHighlights;
    varying vec2 vUv;
    // Our film. Up to mid grey it is honest, then it rolls off ever more slowly, so white
    // paper in the sun (1) lands just under white and there is still room for the sun itself.
    vec3 film(vec3 c) {
      c = c * c / (c + uBlacks); // a bit of depth in the shadows
      vec3 over = max(c - uShoulder, 0.0) / (2.0 * (1.0 - uShoulder));
      return mix(c, 1.0 - (1.0 - uShoulder) / ((1.0 + over) * (1.0 + over)), step(uShoulder, c));
    }
    void main() {
      vec3 c = texture2D(tLight, vUv).rgb + texture2D(tBloom, vUv).rgb * uBloom;
      vec2 out_ = vUv - 0.5;
      c = max(c, 0.0) * uExposure * (1.0 - uCorners * smoothstep(0.2, 0.85, length(out_))); // a lens loses light at the edges
      // Very bright colours bleed into their neighbours, so they burn out to white and not to a flat primary.
      c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))), 0.04);
      float dim = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(c, dim * vec3(0.5, 0.92, 1.7), uNightEyes * (1.0 - smoothstep(0.04, 0.4, max(c.r, max(c.g, c.b))))); // lamps stay as warm as they are
      c = film(c);
      float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = max(mix(vec3(grey), c, uSaturation), 0.0);
      c *= mix(uShadows, uHighlights, smoothstep(0.0, 0.6, grey));
      c = sRGBTransferOETF(vec4(min(c, 1.0), 1.0)).rgb;
      c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
      // A pinch of noise, so skies have no visible steps in them.
      vec2 dice = fract(sin(vec2(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)), dot(gl_FragCoord.xy, vec2(39.346, 11.135)))) * 43758.5453);
      c += (dice.x + dice.y - 1.0) / 255.0;
      if (uMore) c = sRGBTransferEOTF(vec4(c, 1.0)).rgb; // more to come: back to amounts of light
      gl_FragColor = vec4(c, 1.0);
    }`, {
    uMore: { value: false }, tLight: { value: null }, tBloom: { value: null },
    uExposure: { value: 1 }, uBloom: { value: 0 }, uContrast: { value: 0 }, uSaturation: { value: 1 }, uCorners: { value: 0 },
    uShoulder: { value: 0 }, uBlacks: { value: 0 }, uNightEyes: { value: 0 }, uShadows: { value: new THREE.Color() }, uHighlights: { value: new THREE.Color() },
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
    let { x: width, y: height } = this.size;
    for (let i = 0; i < bloom.length; i++) {
      shrink.uniforms.tFrom.value = from;
      shrink.uniforms.uTexel.value.set(1 / width, 1 / height);
      shrink.uniforms.uFrom.value = i ? 0 : tuning.picture.bloomFrom;
      this.draw(shrink, bloom[i]);
      from = bloom[i].texture;
      ({ width, height } = bloom[i]);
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
    u.uShoulder.value = p.shoulder;
    u.uBlacks.value = p.blacks;
    u.uNightEyes.value = p.nightEyes * this.night;
    u.uShadows.value.set(p.shadows);
    u.uHighlights.value.set(p.highlights);
    u.uMore.value = tripping;
    this.draw(develop, this.sober);
    if (this.sober) this.trip.render(this.sober.texture, this.light!.depthTexture!, camera, trip, dt);
    else this.trip.stop();
  }

  /** Targets the size of the screen. Only a trip needs to know how far away things are. */
  private prepare(withDepth: boolean) {
    const { x, y } = this.renderer.getDrawingBufferSize(this.size);
    if (this.light && this.light.width === x && this.light.height === y && !!this.light.depthTexture === withDepth && this.cheap === this.wasCheap) return;
    this.wasCheap = this.cheap;
    this.light?.depthTexture?.dispose();
    this.light?.dispose();
    this.sober?.dispose();
    for (const b of this.bloom) b.dispose();
    const type = THREE.HalfFloatType;
    const mirror = THREE.MirroredRepeatWrapping; // melting looks just past the edge
    this.light = new THREE.WebGLRenderTarget(x, y, {
      type, samples: this.cheap ? tuning.picture.cheapSamples : tuning.picture.samples,
      depthTexture: withDepth ? new THREE.DepthTexture(x, y) : null,
    });
    this.sober = withDepth ? new THREE.WebGLRenderTarget(x, y, { type, depthBuffer: false, wrapS: mirror, wrapT: mirror }) : null;
    this.bloom = Array.from({ length: this.cheap ? tuning.picture.cheapBloomSteps : tuning.picture.bloomSteps }, (_, i) =>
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
