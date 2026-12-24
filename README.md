# Surfing Game

Arcade, low-poly, third-person surfing in the browser. Vite + TypeScript + Three.js, no physics engine.

**Status: Milestone 3, air, tricks and barrels.** Launch off the lip, spin, flip and grab, stall into barrels, and get off the wave cleanly to bank your points.

```bash
npm install
npm run dev      # play at http://localhost:5173
npm run build    # type-check and build the static site into dist/
```

## Controls

| Key | Does |
| --- | --- |
| W or up arrow | Hold to paddle. Riding: pump, best in rhythm. In the air: front flip |
| S or down arrow | Riding: stall, to let a barrel catch you. In the air: back flip |
| A / D or left / right arrows | Carve. The key on the wave's side climbs, the other drops. In the air: spin |
| Space | Pop up in the green. Near the lip: jump. After a ride: next wave |
| 1 / 2 / 3 | In the air: nose grab, indy, superman. Let go before landing |

Hold climb at the lip to launch. Hold climb and S together to kick out over the back instead, which ends the ride and banks your points.
| T | Show or hide the tuning panel and FPS (shown by default in dev only) |

## Where things live

| File | What it does |
| --- | --- |
| `src/tuning.ts` | Every gameplay number |
| `src/wave/wave.ts` | The wave as a height function. **Start reading here** |
| `src/game/game.ts` | The state machine: paddling, popup, riding, wipeout, rideEnd. **Read this second** |
| `src/game/score.ts` | Pot, multiplier, banking and trick names |
| `src/wave/sets.ts` | Deals out waves in sets |
| `src/player/player.ts` | How the surfer moves in each state |
| `src/camera/chaseCamera.ts` | Chase camera |
| `src/input/input.ts` | Keyboard |
| `src/render/` | Water, lip and foam, spray, trail, surfer, sky |
| `src/hud/` | On-screen prompts, timing bar and warnings |
| `src/debug/debugPanel.ts` | Sliders, FPS, live readout |
| `src/main.ts` | Wires it together and runs the loop |
