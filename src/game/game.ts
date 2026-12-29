import { tuning } from '../tuning';
import { clamp, damp, lerp, smoothstep } from '../utils/math';
import { Player, type Landing } from '../player/player';
import { Sea, spotNear } from '../wave/sea';
import type { Wave } from '../wave/wave';
import { load, save } from '../utils/storage';
import { type BallKey, BeachBall, type BallNews } from './beachBall';
import { BeachLife } from './beachLife';
import { type ChessNews, ChessTable, LIFT } from './chess';
import { Crowd, type You } from './crowd';
import { Petanque } from './petanque';
import { RingToss } from './ringToss';
import { describeTrick, Score } from './score';
import { BOARD_TOP, counterNear, YOUR_SEAT } from '../wave/beach';
import { groundAt } from '../wave/ground';
import { Day } from './day';
import { SeaLife } from './sealife';
import type { ThrowGame, ThrowKeys, ThrowNews } from './throwing';
import { Trip } from './trip';
import { YogaClass, type YogaKeys } from './yoga';

/**
 * THE STATE MACHINE
 * =================
 *
 *   walking     on the beach, board under your arm. You start here
 *      |  ^     wade in past your waist: swimming. Swim in to knee deep: walking
 *      |  |     press E at the Magic Shake shack: drinking, then walking again
 *      |  |     press E at people with a ball: volley, until you drop it or win (see beachBall.ts)
 *      |  |     press E at the yoga class: yoga, until it is over (see yoga.ts)
 *      |  |     press E at the chess board: chess, puzzle after puzzle until you press R (see chess.ts)
 *      |  |     press E at the boules or the rings: throwing, until somebody has won (see petanque.ts, ringToss.ts)
 *      v  |
 *   swimming    free: go anywhere, dive under the whitewater   --> hit by it: wipeout
 *      |        swim for the beach as a wave arrives behind you, and it takes you along
 *   popup       caught, time the stand-up   --> outside the green: swimming, wave rolls on
 *      |
 *   riding      the real thing              --> eaten by foam: wipeout
 *      |                                    --> lost it or kicked out: swimming
 *      |                                    --> rode it to the beach: walking
 *   airborne    off the lip and back        --> bad landing: wipeout
 *
 *   wipeout leads back to swimming too. Nothing ever resets: you carry on from
 *   wherever in the sea you ended up.
 *
 *   The barrel is a sub-state of riding, not a box of its own: steering, speed
 *   and danger all work the same in there. `player.inBarrel` says if we are in it.
 *   Likewise waiting for a wave is just swimming about: see `invite`.
 *
 * AROUND IT ALL sits `mode`: the title screen, or playing. Behind the title a demo
 * ride goes on, steered by autopilot.ts, using this very same machine. There is no
 * clock and no end: you surf for as long as you like.
 *
 * The rules: exactly one state is active. Each state is one entry in the
 * `states` table, with `enter` (runs once) and `update` (runs every step). The
 * only way to change state is `go`. So to understand any behaviour, find the
 * state it happens in and read that one block.
 */
export type StateName = 'walking' | 'drinking' | 'volley' | 'yoga' | 'throwing' | 'chess' | 'swimming' | 'popup' | 'riding' | 'airborne' | 'wipeout';
/** `finished`: all the way to the beach. `early` / `late`: pop-up outside the green. */
export type EndReason = 'early' | 'late' | 'lost' | 'finished' | 'kickout';

export type Mode = 'title' | 'playing';

/** Things worth a noise. Collected here, played by audio.ts. */
export type Sound =
  | 'popup' | 'launch' | 'land' | 'sketchy' | 'score' | 'bigScore' | 'wipeout' | 'bank' | 'missed'
  | 'bowl' | 'calm' | 'plop' | 'namaste' | 'ball' | 'smash' | 'thud' | 'ballOut' | 'ballWon' | 'throw' | 'clack' | 'ringOn' | 'chessPick' | 'chessPut' | 'chessWrong'
  | 'barrel' | 'start' | 'dive' | 'surface' | 'washed' | 'step' | 'wetStep' | 'ashore' | 'bump' | 'slurp' | 'woah' | 'dolphins';

/** What the player is pressing this step. Steering is already un-mirrored. */
export interface Controls {
  steer: number;
  /** W held: walk, swim or paddle, front flip. */
  up: boolean;
  /** S: go backwards, into a barrel, back flip. */
  down: boolean;
  /** True only on the step Space went down. */
  action: boolean;
  /** The same for E: order something, or join in. */
  use?: boolean;
  /** The direction key that went down on this step, for the beach ball. */
  tap?: BallKey | null;
}

const BALL_SOUNDS: Record<BallNews, Sound> = { hit: 'ball', smash: 'smash', thud: 'thud', out: 'ballOut', won: 'ballWon' };
const THROW_SOUNDS: Record<ThrowNews, Sound> = { throw: 'throw', land: 'thud', clack: 'clack', on: 'ringOn', point: 'calm', lost: 'missed', won: 'ballWon', out: 'ballOut' };

const CHESS_SOUNDS: Record<ChessNews, Sound> = { pick: 'chessPick', put: 'chessPut', wrong: 'chessWrong', solved: 'ballWon' };

/** Where a game wants the camera, and what it looks at: places in the world. */
export interface Look {
  eye: [number, number, number];
  at: [number, number, number];
  /** `at` is not the middle of the picture, but what you see at the bottom edge. It opens up by `fov` degrees, or more if `wide` metres would not fit in from left to right. */
  frame?: { fov: number; wide: number };
}

interface State {
  enter?: () => void;
  update: (c: Controls, dt: number) => void;
}

export class Game {
  readonly sea = new Sea();
  readonly player = new Player(this.sea);
  /** Everybody else in the water. */
  readonly crowd = new Crowd(this.sea, this.player);
  readonly beach = new BeachLife();
  /** The game you can play with some of them. */
  readonly ball = new BeachBall();
  readonly yoga = new YogaClass();
  readonly petanque = new Petanque();
  readonly rings = new RingToss();
  readonly chess = new ChessTable();
  /** The wave being ridden, or the nearest one. */
  get wave() {
    return this.sea.wave;
  }
  readonly score = new Score();
  /** The Magic Shake at work. */
  readonly trip = new Trip();
  readonly day = new Day();
  readonly life = new SeaLife(this.sea, this.player, this.crowd);

  mode: Mode = 'title';
  /** The most points anybody has banked from one wave on this device. */
  bestWave = load('bestWave', 0);
  isRecord = false; // did the last wave set it?
  sounds: Sound[] = [];

  state: StateName = 'swimming';
  /** Seconds in the current state. */
  time = 0;
  /** Seconds standing on this wave. */
  rideTime = 0;
  private lastTrick = '';

  /** Seconds in the barrel we are in or just left. */
  private tubeTime = 0;
  barrelPaid = false; // has the current barrel paid its exit bonus?
  /** Why the last wipeout happened, for the HUD. */
  wipeoutReason = '';
  /** Knocked over while swimming, rather than falling off a wave. */
  washed = false;
  /** 0..1 white-out, only when starting over. */
  fade = 0;
  /** Goes up by one per jump to somewhere else, so the camera and trail can jump too. */
  cuts = 0;

  constructor() {
    this.startDemo();
  }

  /** GO. Also the restart. You begin where the waves are caught, sitting on your board and facing the sea. */
  startRun() {
    this.mode = 'playing';
    this.score.reset();
    this.trip.reset();
    this.day.reset();
    this.untilBarrel = tuning.barrel.first;
    this.toLineup(0, tuning.swim.firstWave);
    this.sounds.push('start');
  }

  /** On your board where the waves are caught, facing the sea, with the next wave this many metres away. */
  private toLineup(z: number, nextWave: number, again = false) {
    const x = tuning.coast.startAt;
    this.stopPlaying();
    this.waiting = null;
    this.sea.reset(x - nextWave, x, z, false);
    this.player.place(x, z, Math.PI / 2);
    this.crowd.reset(); // they were on the old waves
    this.life.reset(again);
    this.cuts++;
    this.fade = 1;
    this.go('swimming');
    this.player.sitDown();
  }

  /** Far from the waves, after a fall or on the beach: is there a shortcut back? */
  get canGoBack() {
    if (this.mode !== 'playing') return false;
    return this.state === 'walking' || this.state === 'wipeout' || (this.state === 'swimming' && !this.inLineup);
  }

  /** R: straight back to the waves of this surf spot. Not a new game: score, time of day and Magic Shake go on. */
  back() {
    if (this.onStage) { // one thing at a time: first out of the ball game or the class
      if (this.state === 'chess') this.leaveTable();
      this.stopPlaying();
      return this.go('walking');
    }
    if (!this.canGoBack) return;
    this.toLineup(spotNear(this.player.z), tuning.swim.backWave, true);
    this.sounds.push('surface');
  }

  /** From the chess board: the camera was in your head, so again there is a cut. You stand behind your sunbed. */
  private leaveTable() {
    const { x, z } = this.chess.seat;
    this.player.putAt(x + tuning.chess.standUp, z, this.player.heading);
    this.player.chess.on = 0;
    this.cuts++;
    this.fade = tuning.throwing.fade;
  }

  private stopPlaying() {
    for (const game of [this.ball, this.yoga, this.petanque, this.rings, this.chess]) game.leave();
  }

  /** An endless easy ride to look at behind the menus. */
  private startDemo() {
    this.sea.reset(tuning.coast.demoAt, tuning.coast.demoAt, 0, true);
    this.player.startMidRide(tuning.pocket.center + 6);
    this.crowd.reset();
    this.cuts++;
    this.go('riding');
  }

  update(controls: Controls, dt: number) {
    this.time += dt;
    this.trip.update(dt);
    if (this.mode === 'playing') this.day.update(dt);
    this.fade = Math.max(0, this.fade - dt / tuning.fadeTime);
    this.sea.update(dt, this.player.x, this.player.z);
    this.states[this.state].update(controls, dt);
    this.stretch(controls, dt);
    this.moveArms(dt);
    this.throwThings(controls, dt);
    this.playChess(dt);
    if (this.mode !== 'playing') return;
    this.meetOthers(dt);
    if (this.life.update(dt, this.state === 'swimming', this.state === 'riding' || this.state === 'airborne', this.roomForDolphins)) this.sounds.push('dolphins');
  }

  /** Dolphins come when you have the wave to yourself, and in the second half of a ride: the first half is for barrels. */
  private get roomForDolphins() {
    const { crowd, wave } = this;
    return !wave.canStillBarrel && !crowd.crossing && !crowd.sharing(wave) && wave.barrelPhase === 'none';
  }

  // ------------------------------------------------------------- other surfers

  /** Move everybody else, then see if we touched one of them. */
  private meetOthers(dt: number) {
    const { state, crowd, player } = this;
    const onWave = state === 'riding' || state === 'airborne';
    this.you.inLineup = this.inLineup && state === 'swimming';
    this.you.wave = onWave ? this.wave : null;
    this.you.dolphins = this.life.podWave !== null;
    crowd.update(dt, this.you);
    if (state === 'wipeout' || state === 'walking' || state === 'drinking' || this.onStage || state === 'popup') return;
    const meeting = crowd.meet(onWave ? 'riding' : player.chasing ? 'paddling' : 'floating');
    if (!meeting) return;
    this.sounds.push('bump');
    if (meeting === 'crashed') return this.wipeOut('You ran into another surfer');
    if (meeting === 'theyFell') return this.tumble();
    if (onWave) player.bump();
    if (meeting === 'shovedYou') player.bump(tuning.crowd.shovedSpeed);
  }
  private you: You = { inLineup: false, wave: null, dolphins: false };

  // ----------------------------------------------------------- the Magic Shake

  /** The way to the nearest shack: how far, and how much to turn (+ = right). */
  get toShack() {
    const counter = counterNear(this.player.z);
    return this.wayTo(counter.x, counter.z);
  }

  /** Close enough to order? */
  get atShack() {
    return this.state === 'walking' && this.toShack.distance < tuning.trip.reach;
  }

  // ----------------------------------------------------------- games on the beach

  /** Taking part in something, with the board on the sand. */
  get onStage() {
    return this.state === 'volley' || this.state === 'yoga' || this.state === 'throwing' || this.state === 'chess';
  }

  /** Yoga counts more after a Magic Shake. */
  private get yogaTimes() {
    return this.trip.active ? tuning.score.yogaMagic : 1;
  }

  /** Press E or Space on the beach: a shake, a ball, a mat, a seat, or something to throw. */
  private useBeach() {
    if (this.atShack) this.go('drinking');
    else if (this.ballParty) this.startBall();
    else if (this.atYoga) {
      this.yoga.join(this.player.z);
      this.go('yoga');
    } else if (this.atChess) {
      this.chess.join(this.player.z);
      this.go('chess');
    } else if (this.throwGame) {
      this.throwGame.join(this.player.z);
      this.go('throwing');
    }
  }

  // ------------------------------------------------------------ the yoga class

  /** Is there a mat for you right here? */
  get atYoga() {
    return this.state === 'walking' && !this.atShack && this.yoga.near(this.player.x, this.player.z);
  }

  /** What a whole class without a fall was worth on top. */
  yogaPrize = 0;

  /** The class goes on whether you take part or not. This also moves your own body along with it. */
  private stretch(keys: YogaKeys, dt: number) {
    const { yoga, player, trip } = this;
    yoga.update(dt, player.z, keys, lerp(1, tuning.yoga.magic, trip.level));
    const body = player.yoga;
    body.on = lerp(body.on, yoga.joined && this.time > 0.5 ? 1 : 0, damp(4, dt));
    if (body.on < 0.001) body.on = 0;
    body.pose = yoga.joined ? yoga.pose : 'mountain';
    body.lean = yoga.lean;
    if (!yoga.joined) return;
    const { x, z } = yoga.mat;
    // Your mat lies just like all the others, see `slopeAt` in render/shapes.ts.
    const reach = 1.2;
    body.slope.x = (groundAt(x + reach, z) - groundAt(x - reach, z)) / (2 * reach);
    body.slope.z = (groundAt(x, z + reach) - groundAt(x, z - reach)) / (2 * reach);
  }

  // ----------------------------------------------------------- pétanque and rings

  /** The game that you are in, or could join right here. */
  get throwGame(): ThrowGame | null {
    const { player, state } = this;
    const games = [this.petanque, this.rings];
    if (state === 'throwing') return games.find((g) => g.joined) ?? null;
    return state === 'walking' && !this.atShack ? (games.find((g) => g.near(player.x, player.z)) ?? null) : null;
  }

  /** Where you stand in the world, and which way you face. */
  private throwPlace({ pitch, place, facing }: ThrowGame) {
    const { x, z } = pitch.toBeach(place);
    return { x: tuning.coast.shore + x, z, heading: pitch.yaw + facing };
  }

  /** They play on whether you take part or not. This also moves your own body along with it. */
  private throwThings(keys: ThrowKeys, dt: number) {
    const { player } = this;
    const sway = lerp(1, tuning.throwing.magic, this.trip.level);
    for (const game of [this.petanque, this.rings]) {
      game.update(dt, player.z, keys, sway);
      for (const news of game.takeNews()) {
        if (!game.joined) continue; // what the others do makes no sound
        this.sounds.push(THROW_SOUNDS[news]);
        if (news === 'won') this.winThrowing(game);
      }
    }
    const body = player.toss;
    const mine = this.state === 'throwing' ? this.throwGame : null;
    body.on = lerp(body.on, mine ? 1 : 0, damp(5, dt));
    if (body.on < 0.001) body.on = 0;
    body.cheer = lerp(body.cheer, mine?.won ? 1 : 0, damp(6, dt));
    if (!mine) return;
    body.ready = lerp(body.ready, mine.aiming || mine.swing.since < 1 ? 1 : 0, damp(6, dt));
    Object.assign(body.swing, mine.swing);
    // Your board lies this far behind you and to the right, see `carryBoard` in render/puppet.ts.
    const board = mine.pitch.toBeach({ a: mine.place.a - 0.75, c: mine.place.c + 1.85 });
    body.rise = groundAt(tuning.coast.shore + board.x, board.z) - player.y;
  }

  private winThrowing(game: ThrowGame) {
    const s = tuning.score;
    this.magicWin = this.trip.active;
    if (game === this.petanque) this.throwPrize = this.magicWin ? s.petanqueWinMagic : s.petanqueWin;
    else this.throwPrize = this.magicWin ? s.ringsWinMagic : s.ringsWin;
    this.score.win(this.throwPrize);
  }
  /** What the last win was worth. */
  throwPrize = 0;

  // ----------------------------------------------------------- the chess player

  /** Is there a free seat right here? */
  get atChess() {
    return this.state === 'walking' && !this.atShack && this.chess.near(this.player.x, this.player.z);
  }

  /** What the last puzzle was worth. */
  chessPrize = 0;

  /** He plays on whether you sit there or not. This also moves your own body along with it. */
  private playChess(dt: number) {
    const { chess, player } = this;
    chess.update(dt, player.z);
    for (const news of chess.takeNews()) {
      if (!chess.joined) continue;
      this.sounds.push(CHESS_SOUNDS[news]);
      if (news === 'solved') this.solveChess();
    }
    const body = player.chess;
    body.on = lerp(body.on, chess.joined ? 1 : 0, damp(5, dt));
    if (body.on < 0.001) body.on = 0;
    const solved = chess.joined && chess.phase === 'solved';
    body.shake = lerp(body.shake, solved && chess.clock > 0.3 && chess.clock < tuning.chess.solved - 1 ? 1 : 0, damp(7, dt));
    body.time = chess.clock;
    if (!chess.joined) return void (body.out = lerp(body.out, 0, damp(8, dt)));
    body.table = groundAt(tuning.coast.shore + chess.middle.x, chess.middle.z) + BOARD_TOP - player.y;
    const { hand } = chess;
    const { square } = tuning.chess;
    body.out = hand && chess.carry?.by === 'you' ? hand.out : 0;
    if (body.out > 0) Object.assign(body.hand, { right: (hand!.col - 3.5) * square, up: body.table + 0.13 + LIFT * hand!.up, ahead: YOUR_SEAT + (hand!.row - 3.5) * square });
    // Your surfboard lies behind you and to the right, like in `throwThings`.
    body.rise = groundAt(player.x + 0.75, player.z - 1.85) - player.y;
  }

  private solveChess() {
    const s = tuning.score;
    this.magicWin = this.trip.active;
    this.chessPrize = Math.round(((this.magicWin ? s.chessWinMagic : s.chessWin) * s.chessMistake ** this.chess.mistakes) / 100) * 100;
    this.score.win(this.chessPrize);
  }

  /** Where the camera has to be, if a game wants to decide that. */
  get look(): Look | null {
    const { shore } = tuning.coast;
    if (this.state === 'chess') {
      const { middle } = this.chess;
      const { viewBack, viewUp, viewFrom, viewFov, viewWide } = tuning.chess;
      const x = shore + middle.x;
      const y = groundAt(x, middle.z) + BOARD_TOP;
      return { eye: [x + viewBack, y + viewUp, middle.z], at: [x + viewFrom, y, middle.z], frame: { fov: viewFov, wide: viewWide } };
    }
    const game = this.state === 'throwing' ? this.throwGame : null;
    if (!game) return null;
    const place = ({ a, c, up }: ThrowGame['view']['eye']): Look['eye'] => {
      const { x, z } = game.pitch.toBeach({ a, c });
      return [shore + x, game.pitch.ground(a, c) + up, z];
    };
    return { eye: place(game.view.eye), at: place(game.view.at) };
  }

  // ----------------------------------------------------------- the beach ball

  /** People playing ball right here, if you could join them. */
  get ballParty() {
    return this.state === 'walking' && !this.atShack ? this.beach.ballNear(this.player.x, this.player.z) : null;
  }

  /** What the last win was worth, and was it under the influence of a Magic Shake? */
  ballPrize = 0;
  magicWin = false;

  private startBall() {
    const party = this.ballParty;
    if (!party) return;
    this.ball.join(party, this.player.x - tuning.coast.shore, this.player.z);
    this.go('volley');
  }

  /** What your body does in the ball game: hands out to where the ball will be, a push, and eyes on the ball. */
  private moveArms(dt: number) {
    const { ball, player } = this;
    const { volley: v } = player;
    const { playing, place, touch } = ball;
    v.free = lerp(v.free, playing && this.time > 0.3 ? 1 : 0, damp(5, dt));
    if (!playing) {
      v.reach = v.cheer = v.hit = 0;
      return;
    }
    v.hit = Math.exp(-touch.age * 5);
    v.cheer = lerp(v.cheer, ball.won ? 1 : 0, damp(6, dt));
    v.reach = lerp(v.reach, ball.yours ? 1 : 0, damp(ball.asking ? 14 : 5, dt));
    if (touch.age < 0.3) v.key = touch.key;
    else if (ball.asking) v.key = ball.key;
    else if (v.reach < 0.6) v.key = 'up';
    const at = ball.ball;
    if (!at) return;
    const [dx, dz] = [at.x - place.x, at.z - place.z];
    const [sin, cos] = [Math.sin(place.heading), Math.cos(place.heading)];
    const far = Math.max(1, Math.hypot(dx, dz));
    v.look.right = (-cos * dx - sin * dz) / far;
    v.look.front = (-sin * dx + cos * dz) / far;
    v.look.up = (at.y - 1.65 * tuning.people.size) / far;
  }

  // ----------------------------------------------------------- finding a wave

  /** Are we where waves can be caught? */
  get inLineup() {
    const c = tuning.coast;
    const { x } = this.player;
    return x > c.lineupFrom && x < c.lineupTo;
  }

  private wayTo(toX: number, toZ: number) {
    const { x, z, heading } = this.player;
    const dx = toX - x;
    const dz = toZ - z;
    const turn = Math.atan2(-dx, dz) - heading;
    return { distance: Math.hypot(dx, dz), turn: Math.atan2(Math.sin(turn), Math.cos(turn)) };
  }

  /** Seconds until the next wave you could catch is here, or Infinity. */
  get nextWave() {
    const next = this.inLineup ? this.sea.incoming(this.player.u) : null;
    return next && next.wave.phase === 'swell' ? next.distance / tuning.wave.travelSpeed : Infinity;
  }

  /**
   * The wave does its part, while you go wherever you like. Float about, or swim for the
   * beach, and its peak comes to you. It also waits a moment before it breaks on your back.
   */
  private invite(dt: number) {
    const { player, sea } = this;
    const pd = tuning.paddle;
    const next = sea.incoming(player.u);
    const wave = next?.wave;
    if (this.waiting && this.waiting !== wave) {
      this.waiting.held = false;
      this.waiting = null;
    }
    const keen = this.inLineup && !player.isUnder && (Math.abs(player.speed) < 1.5 || player.towardsBeach > 0.3);
    if (!keen || !next || !wave || wave.phase !== 'swell') return;
    if (next.distance < pd.peakFrom) wave.movePeak(player.z - pd.startAhead, damp(pd.peakRate, dt));
    if (next.distance < pd.holdFrom && player.chasing) (this.waiting = wave).held = true;
  }
  private waiting: Wave | null = null; // the wave that is held for us

  /** Seconds until whitewater hits us, or Infinity. Drives the "dive" warning. */
  get secondsToImpact() {
    const { player: p, sea } = this;
    const next = sea.incoming(p.u);
    if (!next || this.state !== 'swimming') return Infinity;
    const closing = tuning.wave.travelSpeed + Math.sin(p.heading) * p.speed;
    const front = next.wave.faceWidth * tuning.swim.hitReach;
    const seconds = Math.max(0, next.distance - front) / Math.max(2, closing);
    return next.wave.willHit(p.z + Math.cos(p.heading) * p.speed * seconds, seconds) && !p.isSafe(seconds) ? seconds : Infinity;
  }

  private go(next: StateName) {
    this.state = next;
    this.time = 0;
    this.states[next].enter?.();
  }

  private readonly states: Record<StateName, State> = {
    /** The beach is yours too. Knee deep is where walking and swimming meet. */
    walking: {
      enter: () => this.player.startWalking(),
      update: (c, dt) => {
        const { player, sea } = this;
        player.walk(c.steer, (c.up ? 1 : 0) - (c.down ? 1 : 0), dt);
        player.u += sea.follow(player.u);
        this.beach.block(player);
        if (player.steps(dt)) this.sounds.push(player.isWet ? 'wetStep' : 'step');
        if (player.depth > tuning.walk.swimDeep) this.go('swimming');
        else if (c.use || c.action) this.useBeach();
      },
    },

    /** One game of beach ball. You stand in the ring and only hit the ball. */
    volley: {
      update: (c, dt) => {
        const { player, sea, ball } = this;
        ball.update(dt, c.tap ?? null);
        player.standAt(tuning.coast.shore + ball.place.x, ball.place.z, ball.place.heading, dt);
        player.u += sea.follow(player.u);
        for (const news of ball.takeNews()) {
          this.sounds.push(BALL_SOUNDS[news]);
          if (news !== 'won') continue;
          this.magicWin = this.trip.active;
          this.ballPrize = this.magicWin ? tuning.score.ballWinMagic : tuning.score.ballWin;
          this.score.win(this.ballPrize);
        }
        if (!ball.playing) this.go('walking');
      },
    },

    /** One yoga class. What you do in it is decided in yoga.ts, see also `stretch`. */
    yoga: {
      update: (_, dt) => {
        const { player, sea, yoga, score } = this;
        const { x, z } = yoga.mat;
        player.standAt(x, z, Math.PI / 2, dt);
        player.u += sea.follow(player.u);
        for (const news of yoga.takeNews()) {
          if (news.what === 'next') this.sounds.push('bowl');
          else if (news.what === 'fell') this.sounds.push('plop');
          else if (news.what === 'points') {
            const points = Math.round(tuning.score.yogaPose * news.share) * this.yogaTimes;
            score.win(points);
            score.say(news.name, points);
            this.sounds.push('calm');
          } else {
            this.sounds.push('namaste');
            this.yogaPrize = yoga.perfect ? tuning.score.yogaPerfect * this.yogaTimes : 0;
            score.win(this.yogaPrize);
          }
        }
        if (!yoga.joined) this.go('walking');
      },
    },

    /** Pétanque or ring toss, see `throwThings`. You stand in your place and only throw. */
    throwing: {
      // With a cut: you stand ready, the camera is behind you, and nothing has to swing round.
      enter: () => {
        const { x, z, heading } = this.throwPlace(this.throwGame!);
        this.player.putAt(x, z, heading);
        this.player.toss.on = 1;
        this.cuts++;
        this.fade = tuning.throwing.fade;
      },
      update: (_, dt) => {
        const { player, sea, throwGame: game } = this;
        if (!game) return this.go('walking'); // it is over
        const { x, z, heading } = this.throwPlace(game);
        player.standAt(x, z, heading, dt);
        player.u += sea.follow(player.u);
      },
    },

    /** At the board, see `playChess`. Choosing squares with a finger or the mouse goes through input/pointing.ts. */
    chess: {
      // With a cut, like throwing: there is no good way to film somebody squeezing in behind a table.
      enter: () => {
        const { x, z } = this.chess.seat;
        this.player.putAt(x, z, Math.PI / 2);
        this.player.chess.on = 1;
        this.cuts++;
        this.fade = tuning.throwing.fade;
      },
      update: (c, dt) => {
        const { player, sea, chess } = this;
        const { x, z } = chess.seat;
        player.standAt(x, z, Math.PI / 2, dt);
        player.u += sea.follow(player.u);
        if (c.tap) chess.tap(c.tap);
        if (c.action || c.use) chess.choose();
      },
    },

    /** One Magic Shake, bottoms up. It starts to work a little later: see trip.ts. */
    drinking: {
      enter: () => this.sounds.push('slurp'),
      update: (_, dt) => {
        const { player, sea } = this;
        const all = tuning.trip.drinkTime;
        player.walk(0, 0, dt);
        player.u += sea.follow(player.u);
        player.drinking = smoothstep(0, 0.4, this.time) * (1 - smoothstep(all - 0.35, all, this.time));
        if (this.time < all) return;
        player.drinking = 0;
        this.trip.drink();
        this.sounds.push('woah');
        this.go('walking');
      },
    },

    /** The whole sea is yours. A wave takes you along if you swim with it. */
    swimming: {
      enter: () => this.player.startSwimming(),
      update: (c, dt) => {
        const { player, sea } = this;
        const wasDiving = player.diving;
        const hit = player.swim(c.steer, (c.up ? 1 : 0) - (c.down ? 1 : 0), c.action, dt);
        if (player.diving !== wasDiving) this.sounds.push(wasDiving ? 'surface' : 'dive'); // coming up is Space, or running out of breath
        player.u += sea.follow(player.u); // another wave may be nearer by now
        if (hit) return this.tumble();
        if (player.depth < tuning.walk.kneeDeep) {
          this.sounds.push('ashore');
          return this.go('walking');
        }
        this.invite(dt);
        if (player.caught) this.go('popup');
      },
    },

    /** The wave has us. Press Space as the marker crosses the sweet zone. */
    popup: {
      enter: () => {
        this.waiting = null;
        this.wave.held = false;
        this.wave.startBreaking();
      },
      update: (c, dt) => {
        this.player.popUp(dt);
        if (c.action || this.popupProgress >= 1) this.standUp();
      },
    },

    /** The real thing. Two meters can end it early, or the wave runs out. */
    riding: {
      update: (c, dt) => {
        const { player, wave } = this;
        this.rideTime += dt;
        const event = player.ride(c.steer, c.down, c.action, dt);
        this.scoreRiding(dt);
        this.bringBarrels(dt);

        const dying = wave.phase === 'dying'; // no cruel deaths on the way in
        if (event === 'launch') {
          this.sounds.push('launch');
          this.go('airborne');
        } else if (player.depth < tuning.walk.kneeDeep) this.endRide('finished');
        else if (event === 'kickout') this.endRide('kickout');
        else if (player.tubing && player.ahead < tuning.barrel.fullReach && wave.barrelPhase === 'closing' && wave.tube < tuning.barrel.shutAt) this.wipeOut('The barrel shut on you');
        else if (!dying && player.foamDanger >= 1) this.wipeOut('Eaten by the whitewater');
        else if (!dying && player.loseDanger >= 1) this.endRide('lost');
      },
    },

    /** Off the lip. Spin, flip, and be straight again before you land. */
    airborne: {
      update: (c, dt) => {
        this.rideTime += dt;
        const flip = (c.up ? 1 : 0) - (c.down ? 1 : 0);
        const landing = this.player.fly(c.steer, flip, dt);
        if (landing) this.land(landing);
      },
    },

    /** Tumble about, then climb back on and swim. */
    wipeout: {
      enter: () => {
        if (!this.washed) this.score.bank('nothing');
        this.sounds.push(this.washed ? 'washed' : 'wipeout');
        this.player.startTumble();
      },
      update: (_, dt) => {
        this.player.tumble(dt);
        if (this.time >= (this.washed ? tuning.swim.washTime : tuning.wipeout.duration)) this.go('swimming');
      },
    },

  };

  /** 0..1 position of the pop-up timing marker. */
  get popupProgress() {
    return clamp(this.time / tuning.popup.duration, 0, 1);
  }

  /** Hit the green and you are up. Anything else, and the wave rolls under you. */
  private standUp() {
    const { sweetStart, sweetEnd } = tuning.popup;
    const t = this.popupProgress;
    if (t < sweetStart) this.endRide('early');
    else if (t > sweetEnd) this.endRide('late');
    else {
      this.score.startRide();
      this.rideTime = this.tubeTime = 0;
      this.lastTrick = '';
      this.player.startRiding();
      this.sounds.push('popup');
      this.go('riding');
    }
  }

  private land(landing: Landing) {
    const { player, score } = this;
    if (landing === 'crash') {
      this.wipeOut(player.foam > tuning.air.foamCrash ? 'Landed in the whitewater' : 'Landed all wrong');
      return;
    }
    if (this.mode !== 'playing') return this.go('riding'); // the demo does not score
    const trick = describeTrick(player.spin, player.flip, player.airTime);
    const clean = landing === 'clean';
    this.sounds.push(clean ? 'land' : 'sketchy');
    score.biggestAir = Math.max(score.biggestAir, player.airHeight);
    // Variety pays: only a real trick, different from the last one, grows the multiplier.
    const repeat = trick.isTrick && trick.name === this.lastTrick;
    const counts = trick.isTrick && !repeat;
    if (trick.isTrick) this.lastTrick = trick.name;
    if (clean) {
      const points = trick.points + tuning.score.cleanLanding;
      if (repeat) score.award(points * tuning.score.repeatFactor, `${trick.name} again`, false);
      else score.award(points, trick.name, counts);
      if (counts) this.sounds.push('bigScore');
    } else {
      score.award(trick.points * tuning.score.sketchyFactor, `Sketchy ${trick.name}`, false);
    }
    this.go('riding');
  }

  /** Every so often, once enough time has been spent on waves, one of them turns into a barrel. */
  private bringBarrels(dt: number) {
    if (this.mode !== 'playing') return;
    this.untilBarrel -= dt;
    if (this.untilBarrel > 0 || this.crowd.crossing || !this.wave.startBarrel()) return;
    this.untilBarrel = lerp(tuning.barrel.gapMin, tuning.barrel.gapMax, Math.random());
    this.sounds.push('barrel');
  }
  private untilBarrel = 0; // seconds of riding

  /** Points that tick up while riding, plus the bonus for escaping a barrel. */
  private scoreRiding(dt: number) {
    if (this.mode !== 'playing') return;
    const { player, score } = this;
    const s = tuning.score;
    const pocket = player.foam === 0 ? player.pocket * s.pocketPerSecond : 0;
    score.drip((s.perSecond + pocket + player.speed * s.perMetre) * dt);

    if (this.wave.barrelPhase === 'none') this.barrelPaid = false;
    if (player.inBarrel) {
      this.tubeTime += dt;
      score.longestBarrel = Math.max(score.longestBarrel, this.tubeTime);
      score.drip(s.barrelPerSecond * (1 + player.barrelDepth) * dt);
    } else if (this.tubeTime > 0 && player.foamDanger < 1) {
      // One bonus per barrel, so bobbing in and out of the same one earns nothing extra.
      if (this.tubeTime >= tuning.barrel.minTime && !this.barrelPaid) {
        this.barrelPaid = true;
        score.award(s.barrelExit, `Barrel ${this.tubeTime.toFixed(1)} s`, true);
        this.sounds.push('bigScore');
      }
      this.tubeTime = 0;
    }
  }

  private wipeOut(reason: string) {
    this.wipeoutReason = reason;
    this.washed = false;
    this.go('wipeout');
  }

  /** Knocked over in the water. */
  private tumble() {
    this.washed = true;
    this.go('wipeout');
  }

  /** The wave is gone but we are still on the board. Bank the points and swim. */
  private endRide(reason: EndReason) {
    if (this.mode !== 'playing') return this.startDemo();
    const { score } = this;
    this.isRecord = false;
    if (reason === 'early' || reason === 'late') this.sounds.push('missed');
    else {
      score.bank(reason === 'lost' ? 'noMultiplier' : 'full');
      this.sounds.push('bank');
      this.isRecord = score.lastBank > this.bestWave;
      if (score.lastBank) score.say(this.isRecord ? 'Best wave yet' : 'Wave', score.lastBank);
      if (this.isRecord) save('bestWave', (this.bestWave = score.lastBank));
    }
    this.go(reason === 'finished' ? 'walking' : 'swimming');
  }
}
