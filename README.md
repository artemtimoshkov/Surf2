# Surfing Game

Arcade, low-poly, third-person surfing in the browser. Vite + TypeScript + Three.js, no physics engine.

**Status: Milestone 5, polished.** Press GO and you have 3 minutes to score as much as you can. The clock stops while you wait for a wave, and you always get to finish your last one. Your best score is kept in this browser.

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
| P or Escape | Pause |
| R | Restart the run |
| C | Near or far camera |
| M | Mute |
| T | Show or hide the tuning panel and FPS (shown by default in dev only) |

**Touch:** tap anywhere to paddle, hold the left or right half of the screen to steer, swipe up to pop up or jump. The two round buttons change with the situation: stall, kick out, jump and flips.

**On the wave:** bonk the beach balls, pass close to buoys (three in a row is a slalom), jump through the rings. Do not hit anything with a red arrow over it: turtles from wave 2, other surfers from wave 3.

**Speed:** drop down the face, swing back up, repeat. Each full swing fills the speed bar, and a fuller bar means a bigger jump.

**Leaving the wave:** hold climb at the lip to launch. Hold climb and S together to kick out over the back instead, which ends the ride and banks your points.

## Where things live

| File | What it does |
| --- | --- |
| `src/tuning.ts` | Every gameplay number |
| `src/wave/wave.ts` | The wave as a height function. **Start reading here** |
| `src/game/game.ts` | The state machine: waiting, paddling, popup, riding, airborne, wipeout, rideEnd. **Read this second** |
| `src/game/score.ts` | Pot, multiplier, banking and trick names |
| `src/game/toys.ts` | Buoys, balls, rings, turtles and other surfers |
| `src/game/autopilot.ts` | Surfs behind the menus |
| `src/audio/audio.ts` | Every sound, made from tones and noise |
| `src/wave/nextWave.ts` | Rolls the dice for each new wave |
| `src/player/player.ts` | How the surfer moves in each state |
| `src/camera/chaseCamera.ts` | Chase camera |
| `src/input/` | Keyboard and touch |
| `src/render/` | Water, lip and foam, spray, trail, surfer, toys, sky, mountains and beach |
| `src/render/quality.ts` | Lowers the resolution on devices that cannot keep up |
| `src/hud/` | Score, clock, prompts and warnings, plus the title, how-to-play, pause and end screens |
| `src/debug/debugPanel.ts` | Sliders, FPS, live readout |
| `src/main.ts` | Wires it together and runs the loop |

## Putting it online

`npm run build` makes a `dist/` folder that works on any static host. Link previews (the picture you see when you paste a link in a chat) need the full address, so tell the build where the game will live:

```bash
SITE_URL=https://your-address.com npm run build
```

On Vercel this happens by itself. The picture is `public/og.jpg` and the icon is `public/favicon.svg`.
