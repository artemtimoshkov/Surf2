# Surfing Game

Arcade, third-person surfing in the browser, with a look like a modern console game. Vite + TypeScript + Three.js, no physics engine.

One endless coast with no clock, no loading and always fine weather. You start out among the waiting surfers. Catch a wave by swimming with it, and dive under the whitewater on your way back out. The other surfers catch waves too, and sometimes they want yours. Ride it all the way in, pick up your board and wander along the beach, past people who stroll, chat, sunbathe, toss their hair, play ball, throw boules and rings, think about chess, do yoga and buy shakes. The day goes by while you play, from morning to a golden sunset to moonlight. Fish and turtles live under the surface and keep out of your way, and once in a while two dolphins surf in front of you. Your points and your best wave ever are kept in this browser.

```bash
npm install
npm run dev      # play at http://localhost:5173
npm run build    # type-check and build the static site into dist/
```

## Controls

| Key | Does |
| --- | --- |
| W or up arrow | Hold to walk or swim. Swim for the beach as a wave arrives and it takes you along. In the air: front flip |
| S or down arrow | Walking and swimming: go backwards. Riding: go into a barrel and stay there. Together with D at the lip: leave the wave. In the air: back flip |
| A / D or left / right arrows | Walking and swimming: turn. Riding: drop / climb. In the air: spin |
| Space | Swimming: dive, and press again to come up (after 3 seconds you pop up by yourself). Caught a wave: pop up in the green, or it leaves without you. Near the lip: jump |
| E | At the Magic Shake shack: buy one and drink it. At people with a beach ball, at the yoga class, the boules, the rings or the chess board: join in |
| W A S D | Playing ball: hit it, when the ring closes round the key |
| W S + A D | Yoga: hold the pose with W or S, keep your balance with A and D |
| A D + W | Pétanque and rings: aim or pick a lane with A and D, hold W to swing back, let go to throw |
| W A S D + Space | Chess: go to a square, pick up and put down. Or click, or drag the piece |
| R | Leave a game. After a fall or on the beach: straight back to where the waves start. You keep your score, and the day goes on |
| Click and drag | Look around. The camera swings back behind you once you move. Wrong way round for you? Pause, Controls, Reverse X axis or Reverse Y axis |
| P or Escape | Pause: your records, sound, full screen and the controls |
| M | Mute |
| T | Show or hide the tuning panel and FPS (shown by default in dev only) |

**Points on a wave:** everything you do on a wave goes into a pot next to your score, like `+1,240 ×3`. The pot grows all the time, and faster near the breaking part and inside a barrel. The number behind the × goes up by one for every clean trick and every barrel you come out of, up to ×10. The same trick twice in a row pays 40% and does not raise it. A sketchy landing pays half and does not raise it either. Get off the wave cleanly and you keep pot times multiplier. If the wave leaves you behind you keep only the pot, and if you fall you get nothing.

**On the beach** the games are about 50 metres apart, one of each at every surf spot. Coming in from the waves the shack is in front of you. The chess player, yoga and then three in a row are to one side of it, pétanque and then beach ball to the other.

**Beach ball:** walk up to people with a ball and press E. The ball comes to you high (W), low (S), left (A) or right (D). Press that key when the white ring closes round it. Every hit makes it faster. Hit it just right and it flies off as a smash, which the others often miss. One mistake and you are out. The last one standing wins 20,000 points, or 50,000 after a Magic Shake.

**Yoga:** there is a class on the beach at every surf spot, not far from the shack. Walk up, press E, and follow the teacher through eight poses. Two things at once: hold the key on the bar (W for poses up high, S for those down low), and keep it in the middle with A and D, because it rolls to the side you are leaning to. Every pose is worth up to 1,500 points, the calmer the more. A whole class without falling over gives 8,000 on top. After a Magic Shake you sway a lot more, and everything counts three times.

**Pétanque:** the pitch is near the shack. You and Henri have three boules each, and whoever gets closest to the little red jack scores: one point for every boule that is closer than the best of the other. Three points win 20,000 points, or 50,000 after a Magic Shake. It is not one throw each: whoever is further away throws, until they are closer. The dots on the sand show where you aim, and the green on the bar is the strength that reaches the jack. You can knock boules out of the way, and so can Henri.

**Three in a row:** noughts and crosses with rings, against Kai, beyond the yoga class. Nine pegs in a square, and you take turns. A and D pick the left, middle or right lane. Hold W, and a circle runs along that lane: it shows where your ring will land. Let go when it turns green and the peg is yours. The first with three in a row wins, in any direction, so stop Kai when he has two. A win is worth 10,000 points, or 25,000 after a Magic Shake. After a draw you play once more.

**Chess:** Lars sits on a sunbed next to the shack, under an umbrella, and plays by himself. The board stands on a small table between his sunbed and yours. Press E and he shows you a puzzle: he makes a move, and you find the best answer. Click a piece and then a square, drag it there, or use W A S D and Space. Green dots show where a piece can go. A good move stays on the board. At a wrong one he shakes his head and puts the piece back, and you try again. Solve it and he shakes your hand, then sets up the next one. A puzzle is worth 10,000 points, or 25,000 after a Magic Shake, and every wrong move leaves you 60% of that. There are 401 of them, from the free collection of [Lichess](https://database.lichess.org/#puzzles). They get harder as you go, and this browser remembers how far you are. Too hard? Stand up and sit down again for another.

**The Magic Shake:** there is a purple shack on the beach at every surf spot. Walk up to the counter and press E. It takes about twenty seconds to kick in, and two minutes to be over. The wave itself never changes, only how you see it.

**Touch:** hold anywhere to walk or swim and drag sideways to turn, hold the left or right half of the screen to steer, swipe up to pop up or jump. The two round buttons change with the situation: dive, go inside a barrel, kick out, jump and flips, and back to the waves.

**Getting out there:** only solid white water knocks you over, so dive just before it reaches you. A wave without foam you simply float over. To catch one, turn towards the beach a few seconds before it gets to you and keep swimming.

**Other surfers:** now and then somebody paddles for your wave. Steer into them and you shove them out of it. If you don't, they shove you and ride along. Run into anybody, on a wave or paddling out, and you both go down. Brush past and you only wobble. You can also jump right over them.

**Barrels:** about once a minute the lip throws right over and makes a tunnel. Hold S to go in, deeper the longer you hold. Let go to shoot out of the front before it shuts.

**Reading the water:** there are no arrows, the sea shows you what to do.

| You see | It means |
| --- | --- |
| Sunlight shining through the top of a coming wave | The wave starts there. Be in front of it and swim |
| A wall of white water with its shadow racing towards you | Dive just before it hits. A wave without foam will not hurt you |
| Bright streaks running up the face | The fast part. Stay here |
| Grey, dull water ahead / a shadow behind you | Too far out in front / too close to the white water |
| The lip gets a bright edge and light gathers in front of its mouth | A barrel is opening. Go in |
| The light at the end turns warm, water drips from the roof | It is closing. Get out |
| A bead of light and drops on the lip above you | Close enough to jump |

**Speed:** drop down the face, swing back up, repeat. Each full swing makes you faster, and the faster you climb, the higher you jump.

**Leaving the wave:** hold climb at the lip to launch. Hold climb and S together to kick out over the back instead, which ends the ride and banks your points.

## Where things live

| File | What it does |
| --- | --- |
| `src/tuning.ts` | Every gameplay number |
| `src/wave/wave.ts` | The wave as a height function. **Start reading here** |
| `src/game/game.ts` | The state machine: walking, drinking, swimming, popup, riding, airborne, wipeout. **Read this second** |
| `src/game/cues.ts` | What the sea is telling you: when to swim, dive, go in, get out |
| `src/game/score.ts` | Pot, multiplier, banking and trick names |
| `src/game/autopilot.ts` | Surfs behind the menus |
| `src/audio/audio.ts` | Every sound, made from tones and noise |
| `src/wave/sea.ts` | The train of waves rolling in, and everything about where things are in the world. **Then this** |
| `src/wave/ground.ts` | Height of the sea floor and the beach |
| `src/wave/beach.ts` | Where the palms, umbrellas, towers and people are, and bumping into them |
| `src/wave/nextWave.ts` | Rolls the dice for each new wave |
| `src/game/trip.ts` | The Magic Shake: how far gone you are right now |
| `src/game/sealife.ts` | Fish, turtles and dolphins: where they go and what scares them |
| `src/render/sealifeView.ts` | What they look like |
| `src/game/day.ts` | The time of day |
| `src/render/daylight.ts` | Turns the hour into colours for everything else |
| `src/render/scene.ts` | The sun, its shadows, and the light from the sky |
| `src/render/picture.ts` | Develops the picture like film: glow round bright things, then contrast and colour |
| `src/render/sky.ts` | Sky, sun, moon and stars. `atmosphere.ts` and `clouds.ts` belong to it |
| `src/render/mountains.ts` | The hills behind the beach and the far islands |
| `src/render/worldWarp.ts` | Bends the whole world after a shake |
| `src/render/tripView.ts` | Melts the picture: purple, trails, the kaleidoscope sky |
| `src/render/shacks.ts` | The Magic Shake shack |
| `src/game/beachBall.ts` | The beach ball game: rallies, timing, and how it gets harder |
| `src/game/throwing.ts` | How to throw something: your arm, how things fly and roll, and the sums for a perfect throw |
| `src/game/petanque.ts`, `ringToss.ts` | The rules of pétanque and of three in a row, and how good Henri and Kai are |
| `src/render/tossView.ts`, `throwMotion.ts` | The pitch, boules, pegs and rings, and the arm that throws them |
| `src/game/chessRules.ts` | The rules of chess: which moves are allowed, and what is checkmate |
| `src/game/chess.ts` | The chess player: puzzle after puzzle, his moves and yours |
| `src/render/chessView.ts`, `chessPieces.ts`, `chessPlayer.ts` | His sunbeds and table, the pieces, and himself |
| `src/game/yoga.ts` | The yoga class: its clock, your balance, and what it is worth |
| `src/render/yogaPoses.ts`, `yogi.ts`, `yogaView.ts` | What every pose looks like, how a body gets from one to the next, and the class on its mats |
| `src/render/turning.ts` | How knees, elbows, heads, hands and feet turn from one yoga pose to the next without flipping over |
| `src/game/beachLife.ts` | What the people on the beach do all day: a small state machine per group |
| `src/render/people.ts` | Draws everybody on the beach |
| `src/render/hair.ts` | Long hair that swings behind the head |
| `src/render/beachgoers.ts`, `poses.ts` | How they walk, wave, laugh and sit |
| `src/game/crowd.ts` | The other surfers: who gets which wave, and what happens when you meet |
| `src/game/buddy.ts` | What one of them does: wait, paddle, ride, fall, swim, walk |
| `src/player/rider.ts` | What you and they have in common, so all share one body |
| `src/player/player.ts` | How the surfer moves in each state |
| `src/camera/chaseCamera.ts` | Chase camera |
| `src/input/` | Keyboard, touch and looking around with the mouse |
| `src/render/waterShader.ts` | **What water looks like**: ripples, reflections, light through the wave, foam |
| `src/render/waveMesh.ts`, `whitewater.ts` | The shape of the sea, and the lip that makes the barrel |
| `src/render/spray.ts`, `trail.ts` | Spray and mist, and the wake |
| `src/render/scenery.ts` | The beach: sand, jungle, palms, umbrellas, lifeguard towers, shacks |
| `src/render/crowdView.ts` | Draws all the other surfers in one go |
| `src/render/shoreline.ts` | The white line where the sea meets the sand |
| `src/render/seaFloor.ts`, `reef.ts`, `underwater.ts` | Sand, reef and the light under the water |
| `src/assets/`, `tools/` | Pictures and shapes, and the scripts that made them |
| `docs/graphics-prompt.md` | The brief the look was made from |
| `src/render/quality.ts` | Lowers the resolution on devices that cannot keep up |
| `src/hud/` | Score and key hints, plus the title and pause screens. Colours, letters and shapes are in `magic.css` |
| `src/assets/fonts/` | The letters on the buttons, a free font, see `LICENSE.txt` there |
| `src/debug/debugPanel.ts` | Sliders, FPS, live readout |
| `src/main.ts` | Wires it together and runs the loop |

## Putting it online

`npm run build` makes a `dist/` folder that works on any static host. Link previews (the picture you see when you paste a link in a chat) need the full address, so tell the build where the game will live:

```bash
SITE_URL=https://your-address.com npm run build
```

On Vercel this happens by itself. The picture is `public/og.jpg` and the icon is `public/favicon.svg`.
