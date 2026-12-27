# The graphics prompt

One brief for a team working in parallel. Everybody gets part 1 to 5, plus their own package from part 6.

---

## 1. The picture we want

You are the art team on a third-person surfing game set on an imaginary Hawaiian coast. The gameplay is finished and loved. It currently looks like a child's drawing: flat colours, faceted shapes, stick limbs, stickers of white on the water. **Make it look like a modern open-world console game**, the class of GTA V: believable materials, light and proportions, with a confident, slightly heightened colour grade. A screenshot must be unmistakably *a game*, and unmistakably *a good looking one*.

What the two reference pictures have, and ours must have:

- **People with real proportions and real faces.** You can tell who is who by face, hair, skin, build and clothes. Cloth looks like cloth.
- **Surfaces with detail at every distance.** Grain, wetness, wear, footprints, bark, weave. Nothing is one flat colour. Nothing shows a facet that is not a real edge.
- **One convincing light.** A warm key, a cool sky fill, contact shadows under everything, reflections of the actual sky, haze that separates near from far.
- **Depth.** Crisp foreground, rich middle distance, big hazy landmark behind.
- **The world shows the way.** In the reference, arrows painted on the street and warm shop light tell you where to go. In ours the *sea* does that (part 3).

Not photorealism, not cartoon. If in doubt: what would a senior environment artist ship?

### Colour and light
- Deep ocean `#06384f` → body `#0a6b83` → sunlit thin water `#2fc7b0` → light through the lip `#9df0d0`. Water is dark and reflective when you look along it, clear when you look down.
- Foam is off-white with blue shadows and holes in it. Never a white sheet, never confetti.
- Sand `#cdb185` dry, `#8a6f4d` wet and mirror-like at the edge. Jungle is many greens, dark in the folds. Rock is warm grey-brown basalt.
- Midday is crisp and a bit warm. Golden hour is the poster shot. Night is moonlit blue with real blacks and warm lamps.
- Saturated colour is for people, boards, umbrellas and the shack. Nature is rich but natural.

## 2. Hard limits

1. **Do not change how the game plays.** Nothing in `src/player`, `src/wave`, `src/game`, `src/camera`, `src/input`, and no existing number in `tuning.ts` outside visuals. What you see is what the physics uses: the water surface you draw must stay where `sea.surface()` says, within 10 cm near the surfer.
2. **60 fps on an ordinary laptop, and playable on a modern phone.** Whole-game budget: 160 draw calls, 400k triangles, 6 ms of JavaScript. Each package has its share below. Reuse buffers, allocate nothing per frame, instance everything that repeats. Fragment shaders: at most about 6 texture reads for a material that can fill the screen, no loops of noise per pixel when a baked texture will do.
3. **A static site.** No downloads from other hosts at run time. Small baked files in `src/assets` are fine: `.webp` or `.jpg` textures (mostly 512, 1024 where it pays), and numbers as `.json`. Each package has a size budget. Generate them with a script in `tools/` (Python with numpy and Pillow is here) so they can be made again.
4. **Only your own work or CC0.** No real brands, no logos, no likeness of a real person.
5. Fine weather only, with sunset and night. No clutter floating in the water, no big white chunks on the waves, no arrows or text in the world, no new HUD. The Magic Shake trip stays exactly as wild as it is.
6. **Readable code.** The owner is learning from it. TypeScript, small functions, comments that say why, plain words. Every visual number worth playing with goes into your own group in `src/tuning.ts` with a comment. No dead code, no `any`.

## 3. The sea explains the game

There are no signs. The player must be able to answer these questions from the picture alone, in half a second, without knowing the rules. All of it is driven by `src/game/cues.ts`, so everything agrees. One language, used everywhere:

> **Light through clear green-gold water = come here. Dark, torn, grey-white water = stay out. Ember light = time is up.**

| Question | What the player sees | Driven by |
|---|---|---|
| **Where does the wave start? When do I paddle?** | The coming swell stands up and the sun shines *through* its peak: a glowing window in the crest, brightest right where it will break (`peakZ`), with wind-blown spray feathering off the top. On the flat water, faint foam lines drift together into a lane running towards the beach at the peak, and quicken as the wave arrives. | `catch`, `peakZ` |
| **Do I need to dive?** | Yes: a tall, dark-footed, boiling wall that throws spray, its shadow racing over the water ahead of it. In front of you a round pool of dark, clear water opens, with a pale ring of foam closing in on it. When the ring meets the pool: dive. No: the face stays smooth, green and glassy with a soft light on its shoulder, and you float over it. | `dive` |
| **Where is the good part of the wave?** | The pocket is lit from behind, with fine streaks running up it. Behind you it darkens and tears into foam. Too far ahead, the face goes flat, dull and grey-blue. | `pocket`, `behind`, `ahead` |
| **Is a barrel opening?** | The lip thickens, a hard bright line runs along its edge, the face underneath hollows out and goes darker and glassier, and curved lines of light converge on the mouth: an eye opening. | `tube` rising, `enter` |
| **Where do I go in there?** | The tunnel is deep blue-green with moving light on the ceiling. The exit is a bright almond of daylight, and light runs along the walls towards it. | `inside`, `left` |
| **Is it closing?** | The far light turns from white to ember, the almond narrows, the ceiling sags and drips, mist blasts out past you from behind. Obvious even in the corner of your eye. | `left` falling, `closing` |
| **Can I jump here?** | A bright bead of light and thin spray run along the lip just above you. | `jump` |
| **Where can I go?** | Water you can use is clean. White water you cannot use looks thick, rough and heavy. Sand is walkable and shows footprints; jungle is a dense dark wall. | always |

Subtle when calm, unmissable when it matters. It has to feel like the light and the water doing it, never like an effect laid on top. Colour-blind safe: every cue also differs in brightness, shape or movement, not only in hue.

## 4. What is already there

- `render/scene.ts` (`Stage`): one sun with shadows round the surfer, sky fill, `scene.environment` made from the sky, fog.
- `render/picture.ts`: the world is drawn in HDR, then bloom, film tone mapping and a grade. **Work in real light:** colours are linear, 1 = white paper in the sun, a sun glint may be 10. Do no tone mapping or colour conversion in your own shaders.
- `render/assets.ts`: `texture(url, {colour, repeat})`. The game waits for all of them before it starts.
- `render/daylight.ts`: the colours of this hour. Unlit things must be dimmed by `daylight.unlit`; the `Glowing` class does it for basic, Lambert and Standard materials, and `userData.neon` materials light up at night.
- `render/worldWarp.ts`: `bendable()` patches every `Mesh` material once so the world can melt. It wraps your `onBeforeCompile`, so set that first, keep `#include <project_vertex>` in every vertex shader, and give each patched material its own `customProgramCacheKey`. Put new meshes into `things` in `main.ts` before that call.
- `render/shoreRow.ts`: endless rows of the same thing along the beach.
- Scene x = metres in front of the reference wave (`+` = beach), z = along the coast, world x = scene x + `sea.wave.x`. The camera travels for kilometres along z, so keep numbers sent to the GPU small and wrap texture offsets.
- Prefer `MeshStandardMaterial` with maps and `onBeforeCompile` over writing whole shaders: you get the sun, shadows, reflections, fog and night for free.
- Shadows: set `castShadow` on things that stand near the surfer, `receiveShadow` on what they fall on. The light only covers about 34 m each way.

## 5. How to work

1. Look at the current pictures of your part first. Then decide on the *one* thing that will impress most, and get that right before anything else.
2. Work in passes: big shapes and light, then material, then small detail. Take pictures all the time, and look at them as a harsh art director: *would this pass in a shipped game?* If it still looks like a drawing, find out why (flat colour? no contact shadow? wrong scale of detail? too saturated?) and fix that.
3. Check noon, 18.4 h, and 23 h. Check near and far. Check it moving: no shimmering, popping or swimming textures.
4. Stay inside your own files. If you need something from somebody else's, say so in your report.
5. Done means: `npx tsc --noEmit` and `npm run build` pass, no warnings in the browser console, within budget, committed on your branch.

## 6. The packages

**A. Water** — `waveMesh.ts`, `whitewater.ts`. The hero of the game, on screen always. A physically plausible sea: smooth normals plus two scrolling normal maps, Fresnel reflection of the sky, sun glitter, light scattering through thin water at the crest, clear shallows over sand, layered foam that dissolves into lace, a broken wave that looks like tons of tumbling water, a thick glassy lip and a real tunnel. Carries the light cues of part 3 on the wave itself. Budget: 12 draw calls, 90k triangles, 1 MB.

**B. Spray, foam and guides** — `spray.ts`, `trail.ts`, `shoreline.ts`, new `guides.ts`. Fine soft spray lit by the sun instead of cubes, sheets of water off a hard turn, feathering at the peak, mist and spit in the barrel, exploding white water, a foaming wake, lacy swash on the beach. The lane and the dive pool of part 3, draped on the water. Budget: 10 draw calls, 40k triangles, 0.5 MB.

**C. People** — `surfer.ts`, `crowdView.ts`, `people.ts`. Real bodies and faces for you, the other surfers and everybody on the beach. Budget: 40 draw calls, 150k triangles, 5 MB.

**D. Beach** — `scenery.ts`, `shacks.ts`, `shoreRow.ts`. Sand with ripples and footprints, wet mirror at the edge, palms you would photograph, undergrowth, towels, umbrellas, a weathered lifeguard tower, and the Magic Shake shack as the warm, glowing place you are drawn to. Budget: 30 draw calls, 120k triangles, 2.5 MB.

**E. Mountains, sky and light** — `mountains.ts`, `sky.ts`, `daylight.ts`, `scene.ts`, `picture.ts`, `palette.ts`. The big landmark: fluted green cliffs like Oahu's, with real erosion, haze and cloud shadows. A sky with scattering and believable clouds, sunsets worth stopping for, a night with a moon you can see by. The grade of the whole game. Budget: 10 draw calls, 60k triangles, 2.5 MB.

**F. Under water** — `sealifeView.ts`, `seaFloor.ts`. Rippled sand with dancing light, reef with coral heads, turtles, fish and dolphins you would recognise from a nature film. The surface seen from below. Budget: 15 draw calls, 70k triangles, 1.5 MB.
