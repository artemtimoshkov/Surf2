import { ChaseCamera } from './camera/chaseCamera';
import { DebugPanel } from './debug/debugPanel';
import { Input } from './input/input';
import { Game, type StateName } from './game/game';
import { Hud } from './hud/hud';
import { Stage } from './render/scene';
import { Scenery } from './render/scenery';
import { Spray } from './render/spray';
import { Surfer } from './render/surfer';
import { Trail } from './render/trail';
import { WaveMesh } from './render/waveMesh';
import { Whitewater } from './render/whitewater';
import { tuning } from './tuning';

// --- Simulation: knows nothing about graphics.
const input = new Input();
const game = new Game();
const { wave, player } = game;

// --- Presentation: reads the simulation, never changes it.
const stage = new Stage();
const scenery = new Scenery();
const waveMesh = new WaveMesh(wave);
const whitewater = new Whitewater(wave, player);
const surfer = new Surfer(wave, player);
const spray = new Spray(wave, player);
const trail = new Trail(wave, player);
const chase = new ChaseCamera(player, wave);
stage.world.add(scenery.group, waveMesh.mesh, whitewater.group, trail.mesh, surfer.group, surfer.shadow, spray.mesh);

const debug = new DebugPanel(game, () => game.restart());
const hud = new Hud(game);

let shownWave = 0;
let shownState: StateName = game.state;

function resize() {
  stage.resize(window.innerWidth, window.innerHeight);
  chase.resize(window.innerWidth / window.innerHeight);
}
window.addEventListener('resize', resize);
resize();

let last = performance.now();
stage.renderer.setAnimationLoop((now: number) => {
  const realDt = Math.max(0, (now - last) / 1000);
  last = now;
  const dt = Math.min(realDt, tuning.maxFrame);

  // Cut the frame into small equal physics steps, so the ride feels the same
  // at 30, 60 or 144 frames per second.
  const steps = Math.max(1, Math.ceil(dt / tuning.maxStep));
  let action = input.takeAction();
  let strokes = input.takeStrokes();
  for (let i = 0; i < steps; i++) {
    // On a left the picture is mirrored, so the steering has to be too: the key
    // for "towards the wave" is always the side of the screen the wave is on.
    const { up, down } = input;
    game.update({ steer: input.carve * wave.spec.dir, up, down, action, stroke: strokes > 0 }, dt / steps);
    action = false; // one press, one step
    strokes--;
  }

  // Things that happen once, when something changes.
  if (game.waveCount !== shownWave) {
    shownWave = game.waveCount;
    trail.reset();
    chase.reset();
  }
  if (game.state !== shownState) {
    shownState = game.state;
    if (game.state === 'wipeout') chase.startShake();
  }
  const riding = game.state === 'riding';

  waveMesh.update(player.z);
  whitewater.update(dt, chase.tube);
  surfer.update(dt);
  trail.update(dt, riding || game.state === 'popup');
  spray.update(dt, riding);
  const inTheWater = game.state === 'waiting' || game.state === 'paddling' || (game.state === 'rideEnd' && game.endReason !== 'finished');
  chase.update(dt, inTheWater);
  scenery.update(chase.camera.position.x * wave.spec.dir, chase.camera.position.z);
  hud.update();
  debug.update(realDt);
  stage.render(chase.camera, wave.spec.dir);
});
