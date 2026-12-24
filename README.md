# Surfing Game

Arcade, low-poly, third-person surfing in the browser. Vite + TypeScript + Three.js, no physics engine.

**Status: Milestone 3, air, tricks and barrels, plus the first round of playtest changes.** Wait for a wave, spam W to catch it, time the pop-up, swing up and down the face to build speed, then launch.

```bash
npm install
npm run dev      # play at http://localhost:5173
npm run build    # type-check and build the static site into dist/
```

## Controls

| Key | Does |
| --- | --- |
| W or up arrow | Tap fast to paddle: each tap is one stroke. In the air: front flip |
| S or down arrow | Riding: stall, to let a barrel catch you. In the air: back flip |
| A / D or left / right arrows | Riding: drop / climb. In the air: spin |
| Space | Pop up in the green, or the wave leaves without you. Near the lip: jump. After a ride: next wave |
| T | Show or hide the tuning panel and FPS (shown by default in dev only) |

**Speed:** drop down the face, swing back up, repeat. Each full swing fills the speed bar, and a fuller bar means a bigger jump.

**Leaving the wave:** hold climb at the lip to launch. Hold climb and S together to kick out over the back instead, which ends the ride and banks your points.

## Where things live

| File | What it does |
| --- | --- |
| `src/tuning.ts` | Every gameplay number |
| `src/wave/wave.ts` | The wave as a height function. **Start reading here** |
| `src/game/game.ts` | The state machine: waiting, paddling, popup, riding, airborne, wipeout, rideEnd. **Read this second** |
| `src/game/score.ts` | Pot, multiplier, banking and trick names |
| `src/wave/nextWave.ts` | Rolls the dice for each new wave |
| `src/player/player.ts` | How the surfer moves in each state |
| `src/camera/chaseCamera.ts` | Chase camera |
| `src/input/input.ts` | Keyboard |
| `src/render/` | Water, lip and foam, spray, trail, surfer, sky, mountains and beach |
| `src/hud/` | On-screen prompts, timing bar and warnings |
| `src/debug/debugPanel.ts` | Sliders, FPS, live readout |
| `src/main.ts` | Wires it together and runs the loop |
