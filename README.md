# Surfing Game

Arcade, low-poly, third-person surfing in the browser. Vite + TypeScript + Three.js, no physics engine.

**Status: Milestone 2, full ride loop.** Paddle in, pop up, ride, wipe out or lose the wave, and go again. Waves come in sets of varying size, speed and direction.

```bash
npm install
npm run dev      # play at http://localhost:5173
npm run build    # type-check and build the static site into dist/
```

## Controls

| Key | Does |
| --- | --- |
| W or up arrow | Hold to paddle for the wave |
| Space | Pop up when the marker is in the green. Also skips to the next wave |
| A / D or left / right arrows | Carve. The key on the wave's side climbs, the other drops |
| T | Show or hide the tuning panel and FPS (shown by default in dev only) |

## Where things live

| File | What it does |
| --- | --- |
| `src/tuning.ts` | Every gameplay number |
| `src/wave/wave.ts` | The wave as a height function. **Start reading here** |
| `src/game/game.ts` | The state machine: paddling, popup, riding, wipeout, rideEnd. **Read this second** |
| `src/wave/sets.ts` | Deals out waves in sets |
| `src/player/player.ts` | How the surfer moves in each state |
| `src/camera/chaseCamera.ts` | Chase camera |
| `src/input/input.ts` | Keyboard |
| `src/render/` | Water, lip and foam, spray, trail, surfer, sky |
| `src/hud/` | On-screen prompts, timing bar and warnings |
| `src/debug/debugPanel.ts` | Sliders, FPS, live readout |
| `src/main.ts` | Wires it together and runs the loop |
