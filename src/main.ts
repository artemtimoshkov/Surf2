import { ChaseCamera } from './camera/chaseCamera';
import { DebugPanel } from './debug/debugPanel';
import { Input } from './input/input';
import { Player } from './player/player';
import { Stage } from './render/scene';
import { Spray } from './render/spray';
import { Surfer } from './render/surfer';
import { Trail } from './render/trail';
import { WaveMesh } from './render/waveMesh';
import { Whitewater } from './render/whitewater';
import { tuning } from './tuning';
import { Wave } from './wave/wave';

// --- Simulation: knows nothing about graphics.
const input = new Input();
const wave = new Wave();
const player = new Player(wave);

// --- Presentation: reads the simulation, never changes it.
const stage = new Stage();
const waveMesh = new WaveMesh(wave);
const whitewater = new Whitewater(wave, player);
const surfer = new Surfer(wave, player);
const spray = new Spray(wave, player);
const trail = new Trail(wave, player);
const chase = new ChaseCamera(player, wave);
stage.scene.add(waveMesh.mesh, whitewater.group, trail.mesh, surfer.group, spray.mesh);

const debug = new DebugPanel(player, () => {
  player.reset();
  trail.reset();
  chase.reset();
});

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
  for (let i = 0; i < steps; i++) {
    wave.update(dt / steps);
    player.ride(input.carve, dt / steps);
  }

  waveMesh.update(player.z);
  whitewater.update();
  surfer.update(dt);
  trail.update(dt);
  spray.update(dt);
  chase.update(dt);
  debug.update(realDt);
  stage.render(chase.camera);
});
