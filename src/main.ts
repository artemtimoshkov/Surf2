import { GameAudio } from './audio/audio';
import { ChaseCamera } from './camera/chaseCamera';
import { DebugPanel } from './debug/debugPanel';
import { Autopilot } from './game/autopilot';
import { Game, type StateName } from './game/game';
import { Hud } from './hud/hud';
import { Menus, type Help } from './hud/menus';
import { Input } from './input/input';
import { Touch } from './input/touch';
import { Stage } from './render/scene';
import { Quality } from './render/quality';
import { Scenery } from './render/scenery';
import { Spray } from './render/spray';
import { Surfer } from './render/surfer';
import { ToyMeshes } from './render/toyMeshes';
import { Trail } from './render/trail';
import { WaveMesh } from './render/waveMesh';
import { Whitewater } from './render/whitewater';
import { tuning } from './tuning';
import { load, save } from './utils/storage';

// --- Simulation: knows nothing about graphics or sound.
const game = new Game();
const { wave, player } = game;
const autopilot = new Autopilot(); // surfs behind the menus

// --- Presentation: reads the simulation, never changes it.
const stage = new Stage();
const scenery = new Scenery();
const waveMesh = new WaveMesh(wave);
const whitewater = new Whitewater(wave, player);
const surfer = new Surfer(wave, player);
const toyMeshes = new ToyMeshes(wave, game.toys);
const spray = new Spray(wave, player);
const trail = new Trail(wave, player);
const chase = new ChaseCamera(player, wave);
stage.world.add(scenery.group, waveMesh.mesh, whitewater.group, trail.mesh, toyMeshes.group, surfer.group, surfer.shadow, spray.mesh);

const audio = new GameAudio(game);
const hud = new Hud(game, () => touch.active);
const touch = new Touch(game);
const input = new Input(touch);

// --- The buttons around the game: menus, pause, restart, camera, mute.
let paused = false;
function setPaused(on: boolean) {
  if (on === paused || (on && game.mode !== 'playing')) return;
  paused = on;
  audio.pause(on);
  input.flush();
}
let help: Help = 'closed';
function openHelp() {
  help = 'open';
}
function closeHelp() {
  const first = help === 'first';
  help = 'closed';
  save('seenHowTo', 1);
  if (first) go();
}
function go() {
  if (game.mode === 'title' && !load('seenHowTo', 0)) {
    help = 'first'; // brand new here: show the ropes before the clock starts
    return;
  }
  setPaused(false);
  game.startRun();
  input.flush();
}
const menus = new Menus(
  game,
  { go, resume: () => setPaused(false), toggleMute: () => audio.toggleMute(), toggleCamera: () => chase.nextView(), openHelp, closeHelp },
  () => ({ muted: audio.muted, camera: chase.viewName, touch: touch.active }),
);
const pauseButton = document.createElement('button');
pauseButton.id = 'pause';
pauseButton.type = 'button';
pauseButton.setAttribute('aria-label', 'Pause');
pauseButton.addEventListener('click', () => setPaused(true));
document.body.append(pauseButton);

/** On the end screen, a last frantic Space must not skip your score. */
const menuReady = () => game.mode === 'title' || (game.mode === 'over' && game.overFor > tuning.session.overPause);
const mainButton = () => { if (help !== 'closed') closeHelp(); else if (menuReady()) go(); };
input.onKey(['Space'], mainButton);
// Somebody tabbing through the buttons expects Enter to press the one they are on.
input.onKey(['Enter'], () => { if (!(document.activeElement instanceof HTMLButtonElement)) mainButton(); });
input.onKey(['KeyR'], () => { if (help === 'closed' && (game.mode === 'playing' || menuReady())) go(); });
input.onKey(['KeyP', 'Escape'], () => { if (help !== 'closed') help = 'closed'; else setPaused(!paused); });
input.onKey(['KeyC'], () => { chase.nextView(); menus.refresh(); });
input.onKey(['KeyM'], () => { audio.toggleMute(); menus.refresh(); });
window.addEventListener('blur', () => setPaused(true));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) setPaused(true);
});
// Browsers only allow sound once the player has clicked, tapped or pressed something.
for (const event of ['pointerup', 'keydown'] as const) window.addEventListener(event, () => audio.unlock(), { capture: true });

const debug = new DebugPanel(game, go);

const quality = new Quality((scale) => stage.setQuality(scale));

let shownWave = 0;
let shownState: StateName = game.state;

function resize() {
  stage.resize(window.innerWidth, window.innerHeight);
  chase.resize(window.innerWidth / window.innerHeight);
}
window.addEventListener('resize', resize);
resize();

/** Move the game on by `dt`, in small equal steps, so the ride feels the same at 30, 60 or 144 fps. */
function simulate(dt: number) {
  const steps = Math.max(1, Math.ceil(dt / tuning.maxStep));
  let action = input.takeAction();
  let strokes = input.takeStrokes();
  for (let i = 0; i < steps; i++) {
    if (game.mode !== 'playing') {
      game.update(autopilot.steer(game), dt / steps);
      continue;
    }
    // On a left the picture is mirrored, so the steering has to be too: the key
    // for "towards the wave" is always the side of the screen the wave is on.
    const { up, down } = input;
    game.update({ steer: input.carve * wave.spec.dir, up, down, action, stroke: strokes > 0 }, dt / steps);
    action = false; // one press, one step
    strokes--;
  }
}

let last = performance.now();
let time = 0; // seconds of play, stands still while paused
stage.renderer.setAnimationLoop((now: number) => {
  const realDt = Math.max(0, (now - last) / 1000);
  last = now;
  const dt = paused ? 0 : Math.min(realDt, tuning.maxFrame);
  time += dt;
  if (!paused) simulate(dt);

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
  const playing = game.mode === 'playing' && !paused;

  if (!paused) {
    const riding = game.state === 'riding';
    waveMesh.update(player.z);
    whitewater.update(dt, chase.tube);
    toyMeshes.update(time);
    surfer.update(dt);
    trail.update(dt, riding || game.state === 'popup');
    spray.update(dt, riding);
    const inTheWater = game.state === 'waiting' || game.state === 'paddling' || (game.state === 'rideEnd' && game.endReason !== 'finished');
    chase.update(dt, inTheWater);
    scenery.update(chase.camera.position.x * wave.spec.dir, chase.camera.position.z);
    audio.update(dt, time);
  }
  hud.update();
  menus.update(paused, help);
  touch.update(playing);
  pauseButton.hidden = !playing;
  debug.update(realDt);
  quality.update(realDt);
  stage.render(chase.camera, wave.spec.dir);
});
