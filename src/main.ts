import * as THREE from 'three';
import { GameAudio } from './audio/audio';
import { ChaseCamera, type Shot } from './camera/chaseCamera';
import { DebugPanel } from './debug/debugPanel';
import { mirrored } from './game/beachBall';
import { Cues } from './game/cues';
import { Autopilot } from './game/autopilot';
import { Game, type StateName } from './game/game';
import { Hud } from './hud/hud';
import './hud/magic.css';
import { Menus } from './hud/menus';
import { Input } from './input/input';
import { Look } from './input/look';
import { Pointing } from './input/pointing';
import { Touch } from './input/touch';
import { Stage } from './render/scene';
import { Quality } from './render/quality';
import { Glowing } from './render/daylight';
import { allLoaded } from './render/assets';
import { breathe } from './render/bodies';
import { CrowdView } from './render/crowdView';
import { Mountains } from './render/mountains';
import { People } from './render/people';
import { SeaLifeView } from './render/sealifeView';
import { Scenery } from './render/scenery';
import { SeaFloor } from './render/seaFloor';
import { Shoreline } from './render/shoreline';
import { Spray } from './render/spray';
import { Surfer } from './render/surfer';
import { Trail } from './render/trail';
import { WaterLook } from './render/waterMaterial';
import { WaveMesh } from './render/waveMesh';
import { bend, bendable } from './render/worldWarp';
import { Whitewater } from './render/whitewater';
import { Underwater } from './render/underwater';
import { litBySeaAll } from './render/underwaterLight';
import { tuning } from './tuning';

// --- Simulation: knows nothing about graphics or sound.
const game = new Game();
const { sea, player } = game;
const autopilot = new Autopilot(); // surfs behind the menus
const cues = new Cues(game);

// --- Presentation: reads the simulation, never changes it.
const stage = new Stage();
const mountains = new Mountains();
const scenery = new Scenery();
const seaFloor = new SeaFloor();
const waterLook = new WaterLook(sea, player, cues);
const waveMesh = new WaveMesh(sea, waterLook);
const whitewater = new Whitewater(sea, player, waterLook);
const surfer = new Surfer(sea, player);
const people = new People(game, (out) => surfer.rightPalm(out));
const spray = new Spray(sea, player, cues, (out) => surfer.rightPalm(out));
const trail = new Trail(sea, player);
const others = new CrowdView(game.crowd, sea);
const shoreline = new Shoreline(sea);
const animals = new SeaLifeView(game.life, sea);
const underwater = new Underwater(player, sea);
const chase = new ChaseCamera(player, sea);
const things = new THREE.Group(); // everything but the sky
things.add(mountains.group, scenery.group, people.group, seaFloor.group, others.group, animals.group, waveMesh.mesh, whitewater.mesh, shoreline.mesh, trail.mesh, surfer.group, surfer.shadow, spray.group, underwater.group);
for (const wet of [surfer.group, others.group, scenery.group]) litBySeaAll(wet); // the same light plays over them, and over the sand at the water's edge

const glowing = new Glowing(things);
stage.world.add(things);
bendable(stage.world);
await allLoaded();

const audio = new GameAudio(game);
const hud = new Hud(game, () => touch.active);
const touch = new Touch(game);
const input = new Input(touch);
const mouse = new Look(stage.renderer.domElement);

new Pointing(
  game,
  (x, y) => people.chess.squareUnder((x / window.innerWidth) * 2 - 1, 1 - (y / window.innerHeight) * 2, chase.camera),
  () => game.mode === 'playing' && !paused,
);

// --- The buttons around the game: menus, pause, mute.
let paused = false;
function setPaused(on: boolean) {
  if (on === paused || (on && game.mode !== 'playing')) return;
  paused = on;
  audio.pause(on);
  input.flush();
}
function go() {
  setPaused(false);
  game.startRun();
  input.flush();
}
const menus = new Menus(
  game,
  { go, resume: () => setPaused(false), toggleMute: () => audio.toggleMute(), reverseX: () => mouse.toggle('reverseX'), reverseY: () => mouse.toggle('reverseY') },
  () => ({ muted: audio.muted, reverseX: mouse.reverseX, reverseY: mouse.reverseY, touch: touch.active }),
);
const pauseButton = document.createElement('button');
pauseButton.id = 'pause';
pauseButton.type = 'button';
pauseButton.setAttribute('aria-label', 'Pause');
pauseButton.addEventListener('click', () => setPaused(true));
document.body.append(pauseButton);

const mainButton = () => { if (game.mode === 'title') go(); };
input.onKey(['Space'], mainButton);
// Somebody tabbing through the buttons expects Enter to press the one they are on.
input.onKey(['Enter'], () => { if (!(document.activeElement instanceof HTMLButtonElement)) mainButton(); });
input.onKey(['KeyP', 'Escape'], () => setPaused(!paused));
input.onKey(['KeyR'], () => { if (!paused) game.back(); });
input.onKey(['KeyM'], () => { audio.toggleMute(); menus.refresh(); });
window.addEventListener('blur', () => setPaused(true));
// In full screen the browser keeps Escape for itself: it only takes you out. So that pauses too.
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setPaused(true); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) setPaused(true);
});
// Browsers only allow sound once the player has clicked, tapped or pressed something.
for (const event of ['pointerup', 'keydown'] as const) window.addEventListener(event, () => audio.unlock(), { capture: true });

const debug = new DebugPanel(game, go);

const quality = new Quality((scale) => stage.setQuality(scale));

let tripping = false;
let shownCut = 0;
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
  let use = input.takeUse();
  const key = input.takeTap();
  let tap = key && mirrored(key, sea.wave.spec.dir);
  for (let i = 0; i < steps; i++) {
    if (game.mode !== 'playing') {
      game.update(autopilot.steer(game), dt / steps);
      continue;
    }
    // On a left the picture is mirrored, so the steering has to be too: the key
    // for "towards the wave" is always the side of the screen the wave is on.
    const { up, down } = input;
    game.update({ steer: input.carve * sea.wave.spec.dir, up, down, action, use, tap }, dt / steps);
    action = use = false; // one press, one step
    tap = null;
  }
}

/** The first picture is there: fade the loading screen out. */
let loading = document.getElementById('loading');
function curtainUp() {
  const curtain = loading!;
  loading = null;
  curtain.style.opacity = '0';
  setTimeout(() => curtain.remove(), 700);
}

const focus = new THREE.Vector3(); // where the shadows are
const inScene = new THREE.Vector3(); // where the camera is, before the picture is mirrored
let last = performance.now();
let time = 0; // seconds of play, stands still while paused
stage.renderer.setAnimationLoop((now: number) => {
  const realDt = Math.max(0, (now - last) / 1000);
  last = now;
  const dt = paused ? 0 : Math.min(realDt, tuning.maxFrame);
  time += dt;
  if (!paused) {
    simulate(dt);
    cues.update(dt);
  }

  // Things that happen once, when something changes.
  const dx = sea.takeShift(); // another wave became the reference: everything moves over with it
  if (dx) for (const thing of [trail, spray, chase]) thing.shift(dx);
  if (game.cuts !== shownCut) {
    shownCut = game.cuts;
    trail.reset();
    spray.reset();
    chase.reset();
  }
  if (game.state !== shownState) {
    shownState = game.state;
    if (game.state === 'wipeout' && !game.washed) chase.startShake();
  }
  const playing = game.mode === 'playing' && !paused;

  if (!paused) {
    const { state } = game;
    const riding = state === 'riding';
    const swimming = state === 'swimming';
    const walking = state === 'walking' || state === 'drinking' || game.onStage;
    const { x } = sea.wave; // turns a place in the world into a place in the scene

    waveMesh.update(dt, player, chase.lookZ, chase.camera.position);
    whitewater.update(dt, chase.tube);
    surfer.update(dt, chase.camera);
    others.update(dt, player.z, chase.camera);
    game.beach.update(dt, { x: player.x, z: player.z, afoot: walking });
    people.update(tuning.coast.shore - x, dt, time, chase.camera);
    breathe(time);
    shoreline.update(dt, player.x, player.z);
    trail.update(dt, riding || state === 'popup' || (swimming && !player.isUnder), swimming);
    spray.update(dt, riding, swimming);
    let shot: Shot = 'ride';
    if (swimming || walking || (riding && player.ridingIn) || (state === 'wipeout' && game.washed)) shot = 'free';
    const drag = mouse.take();
    if (state === 'chess') drag.yaw = drag.pitch = 0; // there you drag pieces
    document.body.classList.toggle('chess', state === 'chess');
    if (playing) chase.look(drag, mouse.held, !(swimming || walking) || game.onStage || Math.abs(player.speed) > 1, dt);
    chase.update(dt, shot, game.crowd.comingUp, game.look);
    animals.update(time, player.z, game.mode === 'playing', chase.submerged);
    seaFloor.update(tuning.coast.shore - x, inScene.copy(chase.camera.position).setX(chase.camera.position.x * sea.wave.spec.dir), chase.submerged);
    stage.setLight(game.day, focus.set(player.u, player.y, player.z), chase.submerged, walking, dt);
    const { daylight } = stage;
    glowing.update(daylight);
    waterLook.setLight(daylight);
    spray.setLight(daylight);
    people.chess.setLight(daylight);
    underwater.update(dt, time, chase.camera.position, chase.submerged, daylight);
    const eye = chase.camera.position;
    const shore = tuning.coast.shore - x;
    whitewater.mesh.visible = !chase.submerged; // the lip hangs over the water, so from below you cannot see it
    mountains.group.visible = scenery.group.visible = people.group.visible = !chase.submerged; // the mountains ignore fog, so they would shine through
    mountains.update(eye.x * sea.wave.spec.dir, eye.z, daylight, game.day.hour);
    scenery.update(eye, shore, time, daylight);
    scenery.walk(dt, shore, player, walking);
    bend(game.trip, x);
    audio.update(dt, time, chase.submerged);
  }
  hud.update(paused);
  menus.update(paused);
  touch.update(playing);
  pauseButton.hidden = !playing;
  debug.update(realDt);
  if (!tripping && game.trip.active) quality.remember();
  if (tripping && !game.trip.active) quality.again(); // the melting was hard work
  tripping = game.trip.active;
  quality.update(realDt);
  stage.render(chase.camera, sea.wave.spec.dir, game.trip, dt);
  if (loading) curtainUp();
});
