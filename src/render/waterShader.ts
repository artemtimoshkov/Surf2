/**
 * THE WATER, PIXEL BY PIXEL
 * =========================
 * What makes water look like water, in the order it happens below:
 *
 *   1. Ripples. Three sizes of the same baked patch of wind sea tilt the surface.
 *      Nothing else tells you so clearly that it is wet and moving.
 *   2. Mirror or window? Look along water and it mirrors the sky, look down and you
 *      see into it. That is Fresnel's law, and the most important line in here.
 *   3. The inside. Deep water swallows light and is dark. Thin water, like a crest with
 *      the sun behind it, lets light through and glows green.
 *   4. The sun, broken into sparks by the ripples.
 *   5. Foam, as a net that dissolves into lace. Where a wave has broken it has lumps,
 *      shadows and a dark foot, so that it looks like tons of tumbling water.
 *   6. What the sea wants to say (game/cues.ts): light where you should be, dark where not.
 *
 * All directions are "scene" directions, before the world is mirrored for a left.
 * `LIP` is defined for the falling lip, see whitewater.ts.
 */

import { HAZE } from './underwaterLight';

/** Things both halves of the shader need. */
const SHARED = /* glsl */ `
  uniform vec3 uEye;
  uniform vec2 uFlow, uRoll, uSurfer, uDive;
  uniform vec3 uCatch;
  uniform vec4 uDrift, uWave, uRide, uTube;
  uniform float uTime, uClosing, uLumps, uRipples;
  uniform sampler2D tBoil, tFoam;
  varying vec3 vPlace; // where in the scene
  varying vec2 vWater; // which bit of real water: patterns are pinned to this
  varying vec3 vUp; // the way the surface faces, without ripples
  varying vec4 vFoam; // broken 0..1, old lace 0..1, metres to the bottom, how much the face stretches the water
  varying vec4 vFace; // height 0..1, how much of the sky the wave in front hides, under the lip 0..1, light 0..1 (0.5 = as it is)
  #ifdef LIP
    varying vec3 vLip; // how far along the arc 0..1, how close to the edge 0..1, inside 0..1
  #endif
  #define PATTERN 256.0
  #define STRETCH 5.5 // metres the water is drawn out on its way up the face
`;

export const WATER_VERTEX = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  #include <shadowmap_pars_vertex>
  ${SHARED}
  attribute vec4 foam, face;
  #ifdef LIP
    attribute vec4 lip; // the three of vLip, and metres of water from the crest to here
  #else
    attribute vec2 slope;
  #endif

  void main() {
    vec3 transformed = position;
    vWater = position.xz + uFlow;
    #ifdef LIP
      vUp = normal;
      vLip = lip.xyz;
      vWater.x = uFlow.x - lip.w;
      // About to fall shut: the ceiling sags and shivers.
      float hang = lip.x * (1.0 - lip.x) * 4.0;
      transformed.y -= uClosing * hang * (0.16 + 0.12 * sin(position.z * 1.1 + uTime * 9.0));
    #else
      vUp = normalize(vec3(-slope.x, 1.0, -slope.y));
    #endif
    vFoam = vec4(foam.xy, foam.z * foam.z * 16.0, foam.w);
    vWater.x += foam.w * STRETCH;
    vFace = face;

    // Broken water is made of lumps that roll over each other. Not right at the
    // surfer's feet: there the water has to be where the board thinks it is.
    if (foam.x > 0.004) {
      float lumps = textureLod(tBoil, vec2(position.x - position.y - uRoll.x, vWater.y) / 25.6, 4.0).b
                  + textureLod(tBoil, vec2(position.x - position.y - uRoll.y, vWater.y + 3.0) / 12.8, 5.0).b;
      float room = smoothstep(2.0, 7.0, distance(position.xz, uSurfer)) * smoothstep(2.0, 8.0, distance(position, uEye));
      transformed += vUp * foam.x * foam.x * room * uLumps * (lumps - 0.95) * (1.0 + 0.5 * uDive.y);
    }

    vPlace = transformed;
    vec3 transformedNormal = normalMatrix * vUp;
    #include <project_vertex>
    vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
    #include <shadowmap_vertex>
    #include <fog_vertex>
  }`;

export const WATER_FRAGMENT = /* glsl */ `
  #include <common>
  #include <envmap_common_pars_fragment>
  #include <fog_pars_fragment>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  ${SHARED}
  uniform sampler2D tWaves;
  uniform float opacity;
  uniform vec3 uSunFrom, uSunshine;
  uniform vec3 uDeep, uBody, uThin, uGlow, uDull, uFoam, uFoamShade, uEmber;
  uniform float uSight; // how far you can see under water
  ${HAZE}
  uniform float uOldFoam, uClear, uGlitter, uSunThrough, uSide;

  /** The patch of wind sea three times: turned and scaled, but always so that it fits into PATTERN. */
  const mat2 BIG = mat2(5.0, -2.0, 2.0, 5.0);
  const mat2 MIDDLE = mat2(17.0, 9.0, -9.0, 17.0);
  const mat2 SMALL = mat2(79.0, -33.0, 33.0, 79.0);
  const vec2 DRAWN = vec2(9.0, 37.0); // foam, pulled into long threads up the face
  const mat2 NET = mat2(21.0, 12.0, -12.0, 21.0);
  const mat2 FINE_NET = mat2(61.0, -37.0, 37.0, 61.0);
  vec2 tiltOf(vec3 waves, mat2 turn) {
    return (waves.xy - 0.5) * turn / length(turn[0]); // times a matrix from the left = turned back
  }

  vec3 skyAt(vec3 dir, float blur) {
    #ifdef USE_ENVMAP
      return textureLod(envMap, envMapRotation * dir, blur * ENVMAP_MAX_LOD).rgb * envMapIntensity;
    #else
      return fogColor;
    #endif
  }

  /**
   * The surface from below. Nearly overhead you see the whole sky squeezed into a round
   * window (Snell's window). Further out the surface is a mirror: silvery, showing the deep.
   */
  vec3 fromBelow(vec3 n, vec3 toEye, float far) {
    vec3 look = -toEye;
    vec3 down = -n;
    float upwards = max(dot(look, n), 0.0);
    vec3 mirrored = seaHaze(reflect(look, down), fogColor) + uHazeLight * 0.35 * smoothstep(0.2, 0.66, upwards);
    vec3 out_ = refract(look, down, 1.333);
    float window = smoothstep(0.655, 0.75, upwards) * step(0.01, dot(out_, out_));
    vec3 sky = skyAt(vec3(out_.x, abs(out_.y) + 0.03, out_.z), 0.05);
    sky += uSunshine * 0.1 * pow(max(dot(out_, uSunFrom), 0.0), 5.0);
    sky += uSunshine * 9.0 * pow(max(dot(out_, uSunFrom), 0.0), 220.0);
    vec3 color = mix(mirrored, sky * vec3(0.75, 0.97, 1.0) + uHazeLight * 0.25, window);
    // The same haze as everything else down here, see underwaterLight.ts.
    vec3 gone = 1.0 - exp(-pow(far / uSight, 1.5) * vec3(3.4, 2.4, 2.1));
    vec3 way = vec3(look.x * uSide, look.yz);
    return mix(color, seaHaze(way, fogColor), gone);
  }

  void main() {
    vec3 away = uEye - vPlace;
    float far = length(away);
    vec3 toEye = away / far;
    // At the edge of a triangle these can land a little outside 0..1.
    vec4 face = clamp(vFace, 0.0, 1.0);
    float broken = clamp(vFoam.x, 0.0, 1.0), high = face.x, under = face.z;
    float steep = clamp(vFoam.w, 0.0, 1.0); // 1 = top of a hollow face
    float deep = max(vFoam.z, 0.0);
    #ifdef LIP
      vec3 sheet = clamp(vLip, 0.0, 1.0);
    #endif
    float s = vPlace.z - uWave.x; // metres ahead of the breaking point

    // ---- 1. Ripples. Small ones only where you can see them, or they would flicker.
    vec2 at = vWater / PATTERN;
    // How fast that changes from pixel to pixel. Textures we only need here and there are
    // looked up inside an "if", and in there the chip cannot work out by itself how blurred they should be.
    vec2 atX = dFdx(at), atY = dFdy(at);
    vec3 big = texture2D(tWaves, BIG * at + uDrift.xy).xyz;
    vec3 middle = texture2D(tWaves, MIDDLE * at - uDrift.yz).xyz;
    vec3 small = vec3(0.5);
    if (far < 70.0) small = textureGrad(tWaves, SMALL * at + uDrift.zw, SMALL * atX, SMALL * atY).xyz;
    float gust = texture2D(tFoam, mat2(3.0, 1.0, -1.0, 3.0) * at + uDrift.xy).b; // wind comes in patches: rough here, smooth there
    float glassy = (0.45 + 0.85 * gust) * (1.0 - 0.5 * smoothstep(0.1, 0.8, steep)); // and a steep face is pulled smooth
    vec2 tilt = tiltOf(big, BIG) * 0.62 * (1.0 - 0.5 * smoothstep(120.0, 420.0, far))
              + tiltOf(middle, MIDDLE) * 0.55 * glassy * (1.0 - 0.8 * smoothstep(60.0, 260.0, far))
              + tiltOf(small, SMALL) * 0.5 * glassy * (1.0 - smoothstep(14.0, 70.0, far));
    tilt *= uRipples;
    vec3 up = normalize(vUp);
    vec3 across = normalize(cross(up, vec3(0.0, 0.0, 1.0))); // towards the beach, along the surface
    vec3 n = normalize(up - across * tilt.x - vec3(0.0, 0.0, 1.0) * tilt.y);
    float rough = mix(0.06, 0.26, smoothstep(10.0, 260.0, far)); // what the ripples we left out would have done

    // ---- Light. What falls on the surface from the sky and from the side.
    vec3 fromSky = skyAt(up, 1.0) + hemisphereLights[0].skyColor * RECIPROCAL_PI;
    fromSky = mix(fromSky, vec3(dot(fromSky, vec3(0.3, 0.6, 0.1))), 0.45); // less blue: clouds, hills and sand shine on it too
    vec3 fromSide = directionalLights[0].color * RECIPROCAL_PI;
    vec3 side = directionalLights[0].direction * mat3(viewMatrix);
    side.x *= uSide;
    float shadow = getShadowMask();
    vec3 light = fromSky + fromSide * 0.7;

    #ifndef LIP
      if (!gl_FrontFacing) {
        gl_FragColor = vec4(fromBelow(n, toEye, far), 1.0);
        return;
      }
    #endif

    // Under the lip there is only what comes in at the mouth, and through the roof.
    float inwards = max(0.0, uWave.z - 3.0 - s);
    float mouth = exp(-inwards / 6.5);
    float warning = 1.0 - smoothstep(0.0, 0.35, uTube.w) * (1.0 - uClosing); // the tube is about to fall shut
    vec3 exitLight = mix(vec3(1.0), uEmber * 1.7, warning * 0.4);
    // The colour of the way out only reaches the walls next to it. Deeper in, water stays the colour of water.
    vec3 dim = mix(vec3(1.0), 0.2 + 0.9 * mouth * mix(vec3(0.62, 0.95, 1.0), exitLight, mouth * mouth * mouth), under);
    fromSky *= dim;
    fromSide *= dim * (1.0 - under * 0.9);

    // ---- 2. Mirror or window?
    float facing = dot(n, toEye);
    n = normalize(n + toEye * max(0.0, 0.04 - facing)); // a ripple tilted away from us is hidden by its neighbour
    facing = clamp(dot(n, toEye), 0.04, 1.0);
    float mirror = 0.02 + 0.98 * pow(1.0 - facing, 5.0) * (1.0 - 1.7 * rough);
    vec3 bounce = reflect(-toEye, n);
    #ifndef LIP
      bounce.y = abs(bounce.y);
    #endif
    vec3 reflected = skyAt(bounce, rough);

    // ---- 3. The inside.
    // Light goes in on one side of a ripple and comes out a bit further, so relief shows even where nothing is mirrored.
    vec3 relief = normalize(up - across * tilt.x * 2.5 - vec3(0.0, 0.0, 1.0) * tilt.y * 2.5);
    float ndl = max(dot(relief, side), 0.0);
    float shade = mix(0.62, 1.0, shadow);
    vec3 inner = (fromSky + fromSide * (0.12 + 1.15 * ndl)) * shade;
    float shallow = exp(-deep * 0.22);
    vec3 body = mix(uDeep, uBody, clamp(0.15 + 0.5 * facing + 0.55 * high, 0.0, 1.0));
    body = mix(body, uThin * 0.55, shallow * 0.7);
    // The higher up a wave, the thinner the water, and the more light gets through. In
    // streaks, because the face is drawn out into ribs on its way up.
    vec3 drawn = vec3(0.5);
    if (steep + high > 0.02) drawn = textureGrad(tFoam, DRAWN * at + tilt * 0.01, DRAWN * atX, DRAWN * atY).xyz;
    float ribs = 0.4 * drawn.b + 0.25 * drawn.g + 0.35 * middle.z;
    float thin = smoothstep(0.42, 1.12, high + (ribs - 0.5) * 0.4) * smoothstep(0.0, 0.45, steep + 0.2);
    thin *= thin * (0.6 + 0.8 * ribs);
    float against = pow(max(dot(-toEye, uSunFrom), 0.0), 3.0);
    body *= 0.7 + 0.6 * mix(big.z, ribs, clamp(steep * 1.5, 0.0, 1.0));
    vec3 inside = body * inner + mix(uThin, uGlow, thin * 0.35) * thin * uSunThrough * (0.5 * inner + 1.5 * against * uSunshine * (1.0 - under))
                + uSunshine * 0.22 * against * thin * thin * (1.0 - under); // and right in front of the sun it is simply gold

    // The wave in front of flat water hides part of the sky, and you see its dark face instead.
    vec3 calm = reflect(-toEye, normalize(up * 0.6 + n * 0.4));
    float hides = smoothstep(-0.25, 0.25, face.y * 2.0 - abs(calm.y) / max(-calm.x, 0.02)) * smoothstep(0.0, 0.25, -calm.x) * (1.0 - high);
    reflected = mix(reflected, mix(uDeep, uBody, 0.5) * light * 1.1, hides * 0.85);
    // In the tunnel you see the other wall, and daylight only towards the mouth.
    vec3 wall = (mix(uDeep, uBody, 0.6) + uThin * 0.12) * light * (0.3 + 0.7 * mouth);
    reflected = mix(reflected, mix(wall, reflected * exitLight, smoothstep(0.35, 0.85, bounce.z) * mouth), under);

    vec3 water = mix(inside, reflected, mirror);

    // ---- 4. Sparks of sun.
    vec3 half_ = normalize(uSunFrom + toEye);
    float a2 = pow2(rough * rough + 0.012);
    float nh = max(dot(n, half_), 0.0);
    float d = nh * nh * (a2 - 1.0) + 1.0;
    float spark = a2 / (PI * d * d) * (0.02 + 0.98 * pow(1.0 - clamp(dot(toEye, half_), 0.0, 1.0), 5.0)) * 0.25 / max(facing, 0.12);
    water += uSunshine * min(spark * uGlitter, 14.0) * smoothstep(0.0, 0.08, dot(n, uSunFrom)) * shadow * (1.0 - under) * (1.0 - 0.6 * hides);

    // ---- 5. Foam.
    // Here and there the net of an old wave is still afloat. The face pulls it into streaks.
    float amount = clamp(vFoam.y, 0.0, 1.0) * (0.7 + 0.6 * gust) + uOldFoam * (smoothstep(0.5, 0.95, gust) + 0.45 * steep);
    vec3 netA = vec3(0.0), netB = vec3(0.0);
    float net = 0.0;
    #ifndef LIP
    if (amount + broken > 0.01)
    #endif
    {
      netA = textureGrad(tFoam, NET * at + tilt * 0.02, NET * atX, NET * atY).xyz;
      netB = textureGrad(tFoam, FINE_NET * at + tilt * 0.04, FINE_NET * atX, FINE_NET * atY).xyz;
      net = sqrt(mix(netA.r, drawn.r, steep * 0.8) * (0.35 + 0.65 * netB.r)); // thin lines, only where both nets agree
    }
    #ifdef LIP
      net = drawn.r * 0.5 + netB.r * 0.5;
      amount *= 1.0 - sheet.z;
    #endif
    float lace = smoothstep(1.0 - amount, 1.16 - amount * 0.8, net) * smoothstep(0.0, 0.06, amount);
    float cover = lace * min(1.0, 0.35 + 0.6 * amount);
    vec3 white = mix(uFoamShade, uFoam, 0.4 + 0.6 * netB.g) * (fromSky + fromSide * (0.25 + 0.75 * max(dot(up, side), 0.0)) * shadow);

    vec2 front = vec2(vPlace.x - vPlace.y, vWater.y) / 12.8; // down the front rather than flat across it, or the lumps would be stretched
    vec2 frontX = dFdx(front), frontY = dFdy(front);
    if (broken > 0.004) {
      // Two layers of lumps, tumbling down the front at different speeds.
      vec3 l1 = textureGrad(tBoil, front - vec2(uRoll.x / 12.8, 0.0), frontX, frontY).xyz;
      vec3 l2 = textureGrad(tBoil, front * 4.0 - vec2(uRoll.y / 3.2, 0.3), frontX * 4.0, frontY * 4.0).xyz;
      vec2 lean = (l1.xy - 0.5) * 2.6 + (l2.xy - 0.5) * 2.2 * (1.0 - smoothstep(40.0, 140.0, far));
      vec3 bump = normalize(up - across * lean.x - vec3(0.0, 0.0, 1.0) * lean.y);
      float height = l1.z * 0.55 + l2.z * 0.45;
      float crease = smoothstep(0.12, 0.62, height); // dark between the lumps
      // Froth runs down the front in streaks, faster than the lumps themselves.
      vec3 run = textureGrad(tFoam, vec2(front.x * 0.5 - uRoll.y / 6.4, front.y * 2.0) + lean * 0.02, frontX * vec2(0.5, 2.0), frontY * vec2(0.5, 2.0)).xyz;
      // Light bounces about between the bubbles, so shadows in foam are pale and blue, never grey.
      vec3 lit = (fromSky + fromSide * uFoamShade * 0.22) * mix(0.55, 1.0, crease) * (0.62 + 0.38 * bump.y)
               + fromSide * (0.2 * crease + 0.95 * max(dot(bump, side), 0.0)) * shadow * mix(0.55, 1.0, crease);
      float billow = smoothstep(0.15, 0.75, l1.z) * (0.75 + 0.25 * smoothstep(0.0, 0.5, high)); // each big lump overshadows the next
      vec3 mass = mix(uFoamShade, uFoam, billow * 0.75 + 0.25 * netB.g) * lit * (0.55 + 0.4 * billow) * (0.85 + 0.25 * netB.r);
      // Between the lumps and low down it is not foam but water full of air: green, with froth on it.
      vec3 airy = mix(uBody, mix(uThin, uFoamShade, 0.45), 0.25 + 0.6 * height) * light * mix(0.85, 0.6, uDive.y);
      float froth = height * 0.75 + run.r * 0.45 + run.b * 0.25;
      float lowest = 1.0 - smoothstep(0.0, 0.42, high);
      mass = mix(airy, mass, smoothstep(0.36, 0.74, froth + 0.02 - 0.22 * lowest));
      float solid = smoothstep(0.2, 0.55, broken + (height - 0.5) * 0.9 + (net - 0.5) * 0.7);
      white = mix(white, mass, smoothstep(0.1, 0.5, broken));
      cover = max(cover, solid);
    }

    // ---- 6. What the sea says.
    vec3 glow = vec3(0.0);
    float lightHere = face.w * 2.0 - 1.0;
    // The good part of the wave is lit from behind, in streaks that rush up the face.
    glow += mix(uThin, uGlow, high * high * 0.6) * max(lightHere, 0.0) * smoothstep(0.1, 0.8, high) * (0.2 + 1.5 * ribs * ribs) * light * 0.6;
    // The bad part lies in shadow.
    water *= 1.0 - 0.62 * max(-lightHere, 0.0);
    white *= 1.0 - 0.5 * max(-lightHere, 0.0);
    // Too far out, the face goes dull and grey.
    float dull = uRide.z * smoothstep(uWave.y + 7.0, uWave.y + 24.0, s) * (1.0 - smoothstep(8.0, 20.0, abs(vPlace.x - 4.0)));
    water = mix(water, (uDull * 0.4 + 0.25 * dot(water, vec3(0.33))) * light, dull * 0.62);

    // Here comes your wave: the sun stands behind the peak and shines right through it.
    if (uCatch.z > 0.003) {
      float dx = vPlace.x - uCatch.y;
      vec2 off = vec2((vPlace.z - uCatch.x) / 15.0, (1.0 - high) / 0.55);
      float window = exp(-dot(off, off)) * smoothstep(-3.0, 0.0, dx) * (1.0 - smoothstep(8.0, 18.0, dx));
      float shafts = 0.45 + 1.1 * drawn.b;
      glow += uGlow * window * shafts * uCatch.z * light * (0.8 + 1.4 * window * window);
      water *= 1.0 - 0.35 * uCatch.z * (1.0 - window) * smoothstep(0.1, 0.4, high);
    }

    // A tube is opening: threads of light on the face bend towards its mouth, and run into it.
    float opening = max(uTube.x * 0.5, uTube.y) * (1.0 - uTube.z) * step(0.01, uTube.x);
    if (opening > 0.01) {
      vec2 arm = vec2(vPlace.x - uWave.w * 0.45, (s - uWave.z + 4.0) * 0.55);
      float reach = max(length(arm), 0.01);
      // It is the water itself that is drawn in: ripples stretched long, broken up by the
      // small ones, and catching the light only here and there.
      float turn = atan(arm.x, arm.y) + 0.7 * log(reach) + (middle.z - 0.5) * 0.3 + tilt.y * 0.25;
      float inwards_ = log(reach) * 0.16 + uTime * 0.06;
      float wide = textureLod(tFoam, vec2(turn * 0.7, inwards_), 4.0).b;
      float fine = textureLod(tFoam, vec2(turn * 2.3, inwards_ * 1.7), 3.0).r;
      float streaks = smoothstep(0.5, 1.0, wide) * (0.35 + smoothstep(0.35, 0.9, fine)) * (0.35 + 1.6 * middle.z * ribs);
      float pull = exp(-pow2(reach / 6.5)) * smoothstep(1.5, 4.0, reach) * smoothstep(-2.0, 2.0, arm.y) * smoothstep(-1.0, 1.5, vPlace.x) * smoothstep(0.02, 0.3, high);
      glow += mix(uThin, uGlow, streaks) * opening * pull * streaks * light * 1.7;
      water *= 1.0 - 0.4 * opening * pull * (1.0 - streaks);
    }

    // In the tube: light runs along the walls to the way out.
    if (under * uTube.z > 0.01) {
      #ifdef LIP
        float round_ = sheet.x * 9.0;
      #else
        float round_ = vPlace.x + 20.0;
      #endif
      float run = textureLod(tFoam, vec2(round_ * 0.5, vWater.y * 5.0 / PATTERN - uTime * 0.35), 2.5).b;
      float highlight = run * run * smoothstep(0.45, 0.8, ribs + (middle.z - 0.5) * 0.5) * middle.z; // on the crests of the ribs only
      float nearOut = (0.25 + ribs) * mouth * mouth * (0.25 + 0.75 * uClosing);
      vec3 runLight = uGlow * (highlight * 0.7 + nearOut * mouth);
      // The warning: a few long warm streaks near the way out. The walls themselves stay green.
      runLight += uEmber * warning * mouth * mouth * smoothstep(0.55, 0.9, run) * (0.6 + 0.9 * ribs);
      glow += runLight * under * uTube.z * mouth * light * 0.75;
    }

    #ifdef LIP
      // The falling edge: thick bright glass, torn into white threads.
      float rim = smoothstep(0.78, 1.0, sheet.y);
      float torn = 0.6 * net + 0.4 * drawn.r;
      cover = max(cover, smoothstep(0.35, 0.95, torn + rim * 0.55 - 0.3) * smoothstep(0.35, 0.95, sheet.y) * 0.7);
      cover = max(cover, smoothstep(0.88, 0.97, sheet.y) * (0.55 + 0.35 * drawn.r));
      glow += mix(uGlow, uEmber * 2.0, uClosing * 0.8) * light * smoothstep(0.93, 1.0, sheet.y) * uTube.x * (0.5 + 1.2 * uTube.y + uClosing * (0.7 + 0.5 * sin(uTime * 9.0)));
      // The sun comes in through the roof, most where it is thinnest.
      float roof = sheet.z * uTube.x;
      float thinnest = pow(sheet.x, 3.0) * 0.3 + 0.3 * mouth * mouth;
      glow += mix(uThin, uGlow, sheet.x * mouth) * light * roof * (0.035 + 1.3 * thinnest) * (0.1 + 2.4 * ribs * ribs) * (1.0 - 0.15 * uClosing);
    #else
      // The lip just above you is within reach.
      vec2 bead = vec2((vPlace.z - uSurfer.y - 1.0) / 2.4, (vPlace.x - 0.1) / 0.35);
      glow += mix(uGlow, vec3(1.0), 0.6) * uRide.w * exp(-dot(bead, bead)) * (0.3 + 1.4 * ribs * ribs) * light * 1.7;
    #endif

    vec3 color = max(mix(water, white, cover) + glow * (1.0 - 0.5 * cover), vec3(0.0));
    // How much of the bottom do you see through it?
    float through = exp(-deep * uClear / max(facing, 0.3)) * (1.0 - mirror) * (1.0 - cover);
    float alpha = 1.0 - through;
    #ifdef LIP
      alpha = opacity * smoothstep(0.0, 0.7, (1.0 - sheet.y) * 6.0 + drawn.r * 1.2 - 0.2);
    #endif
    gl_FragColor = vec4(color, alpha);
    #include <fog_fragment>
  }`;
