# Surfing Game

Arcade, low-poly, third-person surfing in the browser. Vite + TypeScript + Three.js, no physics engine.

**Status: Milestone 1, core feel prototype.** An endless wave, carving, chase camera, spray and live tuning.

```bash
npm install
npm run dev      # play at http://localhost:5173
npm run build    # type-check and build the static site into dist/
```

## Controls

| Key | Does |
| --- | --- |
| A / D or left / right arrows | Carve. D climbs the face, A drops down it |
| T | Show or hide the tuning panel and FPS (shown by default in dev only) |

## Where things live

| File | What it does |
| --- | --- |
| `src/tuning.ts` | Every gameplay number |
| `src/wave/wave.ts` | The wave as a height function. **Start reading here** |
| `src/player/player.ts` | Steering, speed and movement |
| `src/camera/chaseCamera.ts` | Chase camera |
| `src/input/input.ts` | Keyboard |
| `src/render/` | Water, lip and foam, spray, trail, surfer, sky |
| `src/debug/debugPanel.ts` | Sliders, FPS, live readout |
| `src/main.ts` | Wires it together and runs the loop |
