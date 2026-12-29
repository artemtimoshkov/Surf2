import * as THREE from 'three';
import { type ChessTable, LIFT, type Place } from '../game/chess';
import { type Kind, kindOf, type Letter, sideOf } from '../game/chessRules';
import { BeachLife } from '../game/beachLife';
import { tuning } from '../tuning';
import { BED_AT, BOARD_TOP, HIS_SEAT, POLE_AT } from '../wave/beach';
import { bodies, type Bodies, type Person, type Who } from './bodies';
import type { Daylight } from './daylight';
import { makeSunbed, makeUmbrella } from './furniture';
import { propsMaterial } from './props';
import { HEIGHT, makePieces } from './chessPieces';
import { ChessPlayer, type Mood, WRIST } from './chessPlayer';
import { smoothstep } from '../utils/math';
import { weld } from './shapes';

/** An original character: a young champion from the far north, on holiday. */
export const CHAMPION: Who = 'lars';
const KINDS: Kind[] = ['p', 'n', 'b', 'r', 'q', 'k'];
const COLOURS = { w: new THREE.Color('#ffe9bd'), b: new THREE.Color('#5a3220') };
const LIGHT = '#ecd6a8';
const DARK = '#a8693d';
const LAST = new THREE.Color('#f2c230'); // the two squares of the last move
const PICKED = new THREE.Color('#4fb06a');
const CURSOR = new THREE.Color('#ffffff');
const CHECK = new THREE.Color('#e5452f');
const HIS_COLOUR = new THREE.Color('#1f8a8c');
const YOUR_COLOUR = new THREE.Color('#ec7d3a');
const LAMP = '#ffc27a';
const KNIGHT = 0.95; // radians
const FRAMES = 5; // up to so many squares are lit or framed at a time, with four edges each
const FAR = 70; // metres: from further away nobody can see pieces

/** What the chess player's table looks like. What happens on it is decided in game/chess.ts. */
export class ChessView {
  readonly group = new THREE.Group();
  /** After sunset the lantern on the table lights up the board. */
  private lamp = { value: new THREE.Color(0) };
  private furniture = new THREE.Mesh(makeTable(), this.lit(new THREE.MeshLambertMaterial({ vertexColors: true })));
  private beds = new THREE.InstancedMesh(makeSunbed(), propsMaterial, 2);
  private umbrella = new THREE.InstancedMesh(makeUmbrella(true), propsMaterial, 1);
  private pieces = {} as Record<Kind, THREE.InstancedMesh>;
  private marks = flat(new THREE.PlaneGeometry(1, 1), FRAMES * 4, this.lit(onTop(1)));
  private dots = flat(new THREE.CircleGeometry(0.5, 18), 32, this.lit(onTop(2)));
  private count = 0; // marks so far
  private person: Person;
  private player = new ChessPlayer(bodies[CHAMPION].joints);
  private mood: Mood = { out: 0, hand: new THREE.Vector3(), no: 0, shake: 0, up: 0 };
  private d = new THREE.Object3D();
  private upright = new THREE.Matrix4();
  private since = 0;
  private shown = NaN; // the table for which the beds stand

  /** `join` puts somebody on the beach, with a row of bones of their own. */
  constructor(private chess: ChessTable, join: (who: Who) => Person) {
    this.person = join(CHAMPION);
    const { square } = tuning.chess;
    const shapes = makePieces();
    const material = this.lit(new THREE.MeshStandardMaterial({ roughness: 0.42 }));
    for (const kind of KINDS) {
      const mesh = new THREE.InstancedMesh(shapes[kind].scale(square, square, square), material, kind === 'p' ? 16 : 10);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.setColorAt(0, COLOURS.w); // so that every piece may have its own
      this.pieces[kind] = mesh;
      this.group.add(mesh);
    }
    for (const mesh of [this.furniture, this.beds, this.umbrella]) mesh.castShadow = mesh.receiveShadow = true;
    for (const mesh of [this.beds, this.umbrella]) mesh.frustumCulled = false;
    this.beds.setColorAt(0, HIS_COLOUR);
    this.beds.setColorAt(1, YOUR_COLOUR);
    this.umbrella.setColorAt(0, YOUR_COLOUR);
    this.group.add(this.furniture, this.beds, this.umbrella, this.marks, this.dots);
  }

  /** Let the lantern shine on this: it brings out its own colour. */
  private lit<M extends THREE.Material>(material: M) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uLamp = this.lamp;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uLamp;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * uLamp;');
    };
    material.customProgramCacheKey = () => 'lantern';
    return material;
  }

  setLight(sky: Daylight) {
    this.lamp.value.set(LAMP).multiplyScalar(0.55 * sky.night);
  }

  /** `shore` is where the waterline is in the scene. */
  update(dt: number, shore: number, camera: THREE.Camera, all: Bodies) {
    const { x, z } = this.chess.middle;
    const far = Math.hypot(shore + x - camera.position.x, z - camera.position.z);
    this.group.position.set(x, BeachLife.ground(x, z) + BOARD_TOP, z); // 0 = the middle of the board
    if (z !== this.shown) this.layOut();
    this.umbrella.castShadow = !this.chess.joined; // you cannot see it from your seat, and half a board in the shade is hard to read
    const seen = far < FAR;
    for (const mesh of [...Object.values(this.pieces), this.marks, this.dots]) mesh.visible = seen;
    if (seen) {
      this.setPieces();
      this.mark();
    }
    this.play(dt, all, far);
  }

  /** Beds and umbrella stand on the sand, however high that is. */
  private layOut() {
    const { x, z } = this.chess.middle;
    this.shown = z;
    const stand = (mesh: THREE.InstancedMesh, i: number, dx: number, dz: number, lean = 0) => {
      const up = BeachLife.ground(x + dx, z + dz) - BeachLife.ground(x, z) - BOARD_TOP;
      mesh.setMatrixAt(i, this.upright.clone().makeRotationX(-lean).setPosition(dx, up, dz));
      mesh.instanceMatrix.needsUpdate = true;
    };
    stand(this.beds, 0, -BED_AT, 0);
    stand(this.beds, 1, BED_AT, 0);
    stand(this.umbrella, 0, 0, POLE_AT, 0.1); // it leans over the board
  }

  /** The place of a square in the group. You sit on the +X side and look to -X, so your right is -Z. */
  private spot({ col, row }: Place, up = 0) {
    const { square } = tuning.chess;
    return this.d.position.set((3.5 - row) * square, up, (3.5 - col) * square);
  }

  private setPieces() {
    const { chess, d, pieces } = this;
    const { carry, way, position } = chess;
    const { square } = tuning.chess;
    for (const kind of KINDS) pieces[kind].count = 0;
    const [main, rook] = carry?.moves ?? [];
    // Wrong move taken back: whatever it took is only there again when the piece has left.
    const taken = carry && chess.phase !== 'wrong' ? position.taken(main) : -1;
    const add = (piece: Letter, size = 1) => {
      const mesh = pieces[kindOf(piece)];
      const side = sideOf(piece);
      // Knights look at the enemy, but a little to the side: from behind you would not know what they are.
      d.rotation.set(0, side === chess.side ? -Math.PI / 2 - KNIGHT : Math.PI / 2 + KNIGHT, 0);
      d.scale.setScalar(size);
      d.updateMatrix();
      mesh.setMatrixAt(mesh.count, d.matrix);
      mesh.setColorAt(mesh.count++, COLOURS[side]);
    };
    position.board.forEach((piece, at) => {
      if (!piece) return;
      if (at === main?.from) this.held(chess.hand!);
      else if (at === rook?.from) {
        const [a, b] = [chess.placeOf(rook.from), chess.placeOf(rook.to)];
        this.spot({ col: a.col + (b.col - a.col) * way, row: a.row + (b.row - a.row) * way }, 0.3 * square * Math.sin(way * Math.PI));
      } else this.spot(chess.placeOf(at), at === chess.picked ? 0.25 * square : 0);
      add(piece, at === taken ? 1 - smoothstep(0.65, 0.95, way) : 1);
    });
    for (const kind of KINDS) {
      pieces[kind].instanceMatrix.needsUpdate = true;
      pieces[kind].instanceColor!.needsUpdate = true;
    }
  }

  private held({ col, row, up }: { col: number; row: number; up: number }) {
    this.spot({ col, row }, LIFT * up);
  }

  // ---------------------------------------------------------- coloured squares and dots

  private mark() {
    const { chess, d, dots, marks } = this;
    const { square } = tuning.chess;
    this.count = 0;
    if (chess.last) for (const at of [chess.last.from, chess.last.to]) this.fill(at, LAST);
    if (chess.position.check && !chess.carry) this.fill(chess.position.board.indexOf(chess.position.turn === 'w' ? 'K' : 'k'), CHECK);
    if (chess.picked >= 0) this.fill(chess.picked, PICKED);
    if (chess.yourTurn) this.frame(chess.cursor);
    marks.count = this.count;
    marks.instanceMatrix.needsUpdate = true;
    if (marks.instanceColor) marks.instanceColor.needsUpdate = true;
    // Where the piece in your hand may go.
    dots.count = chess.targets.length;
    chess.targets.forEach((at, i) => {
      this.spot(chess.placeOf(at), 0.004);
      d.rotation.set(-Math.PI / 2, 0, 0);
      d.scale.setScalar(square * (chess.position.board[at] ? 0.94 : 0.34)); // a big one: you can take that
      d.updateMatrix();
      dots.setMatrixAt(i, d.matrix);
      dots.setColorAt(i, PICKED);
    });
    dots.instanceMatrix.needsUpdate = true;
    if (dots.instanceColor) dots.instanceColor.needsUpdate = true;
  }

  private fill(at: number, colour: THREE.Color) {
    const { square } = tuning.chess;
    this.spot(this.chess.placeOf(at), 0.002);
    this.quad(square, square, colour);
  }

  /** Four thin lines round a square. */
  private frame(at: number) {
    const { square } = tuning.chess;
    const line = square * 0.09;
    const off = (square - line) / 2;
    for (const [x, z, wide, long] of [[off, 0, line, square], [-off, 0, line, square], [0, off, square, line], [0, -off, square, line]]) {
      this.spot(this.chess.placeOf(at), 0.005).add(TMP.set(x, 0, z));
      this.quad(wide, long, CURSOR);
    }
  }

  private quad(x: number, z: number, colour: THREE.Color) {
    const { d, marks } = this;
    d.rotation.set(-Math.PI / 2, 0, 0);
    d.scale.set(x, z, 1);
    d.updateMatrix();
    marks.setMatrixAt(this.count, d.matrix);
    marks.setColorAt(this.count++, colour);
  }

  // ---------------------------------------------------------- pointing at the board

  /** Which square is under a place on the screen (both -1..1, from the middle)? -1 = none. */
  squareUnder(x: number, y: number, camera: THREE.Camera) {
    const { chess } = this;
    this.ray.setFromCamera(this.at.set(x, y), camera);
    const flat = this.hit(0);
    // Pieces stand in front of the squares behind them. So look for one from the top down, but not when you could go to that square.
    if (!chess.targets.includes(flat)) {
      for (let up = 1.6; up > 0.2; up -= 0.2) {
        const square = this.hit(up, 0.3);
        const piece = square >= 0 && chess.position.board[square];
        if (piece && HEIGHT[kindOf(piece)] >= up) return square;
      }
    }
    return flat;
  }

  /** Where the line of sight comes through, so many squares above the board. `within`: this close to the middle of a square. */
  private hit(up: number, within = 0.5) {
    const { square } = tuning.chess;
    const { origin, direction } = this.ray.ray;
    this.group.getWorldPosition(TMP);
    const t = (TMP.y + up * square - origin.y) / direction.y;
    const row = 3.5 - (origin.x + direction.x * t - TMP.x) / square;
    const col = 3.5 - (origin.z + direction.z * t - TMP.z) / square;
    const place = { col: Math.round(col), row: Math.round(row) };
    if (t < 0 || Math.max(Math.abs(col - place.col), Math.abs(row - place.row)) > within) return -1;
    if (place.col < 0 || place.col > 7 || place.row < 0 || place.row > 7) return -1;
    return this.chess.squareAt(place);
  }
  private ray = new THREE.Raycaster();
  private at = new THREE.Vector2();

  // ---------------------------------------------------------- the man himself

  private play(dt: number, all: Bodies, far: number) {
    const { chess, person, mood } = this;
    this.since += dt;
    const { near } = tuning.people;
    if (dt <= 0 || this.since < (far < near * 2 ? 0 : far < near * 5 ? 1 / 30 : 1 / 12)) return;
    const { x, z } = chess.middle;
    const place = person.place.set(x + HIS_SEAT, BeachLife.ground(x + HIS_SEAT, z), z);
    person.yaw = Math.PI / 2; // to the land, to you
    const { hand, phase, clock, joined } = chess;
    mood.out = hand && chess.carry!.by === 'lars' ? hand.out : 0;
    if (mood.out > 0) {
      // From the table to his own body: his left is -Z on the beach, ahead is +X.
      const at = this.spot(hand!, LIFT * hand!.up + 0.13);
      mood.hand.set(-at.z, this.group.position.y + at.y - place.y, at.x - HIS_SEAT).divideScalar(person.size);
      mood.hand.z -= WRIST.back;
      mood.hand.y += WRIST.up;
    }
    const wrong = phase === 'wrong' && !chess.carry;
    const solved = joined && phase === 'solved';
    mood.no = wrong ? 1 : 0;
    mood.shake = solved && clock > 0.3 && clock < tuning.chess.solved - 1 ? 1 : 0;
    mood.up = wrong || solved || (joined && phase === 'show') ? 1 : 0;
    // Where hands meet is as high above the table for him as it is for you.
    this.player.level = (this.group.position.y - place.y) / person.size;
    this.player.update(this.since, mood, clock);
    this.player.skeleton.write(all.bones, all.offset(person.row), this.upright);
    this.since = 0;
  }
}

const TMP = new THREE.Vector3();

/** For flat things on the board. The higher `layer` lies on top. */
const onTop = (layer: number) => new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -layer, polygonOffsetUnits: -layer });

/** Many flat things of one shape. */
function flat(geometry: THREE.BufferGeometry, count: number, material: THREE.Material) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.setColorAt(0, CURSOR);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.count = 0;
  return mesh;
}

/** A round leg from here to there. */
function pole(r: number, from: THREE.Vector3Tuple, to: THREE.Vector3Tuple, colour: string): [THREE.BufferGeometry, string] {
  const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
  const way = b.clone().sub(a);
  const leg = new THREE.CylinderGeometry(r, r * 0.8, way.length(), 8).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize()));
  const middle = a.lerp(b, 0.5);
  return [leg.translate(middle.x, middle.y, middle.z), colour];
}

/** The table with its board, and the clock that no puzzle needs. The middle of the board is at 0. */
function makeTable() {
  const { square } = tuning.chess;
  const parts: [THREE.BufferGeometry, string][] = [];
  const box = (w: number, h: number, l: number, x: number, y: number, z: number, colour: string) => parts.push([new THREE.BoxGeometry(w, h, l).translate(x, y, z), colour]);
  // The board: a dark frame, 64 squares.
  const half = square * 4;
  box(half * 2 + 0.07, 0.035, half * 2 + 0.07, 0, -0.0185, 0, '#5e3520');
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      parts.push([new THREE.PlaneGeometry(square, square).rotateX(-Math.PI / 2).translate((3.5 - row) * square, 0, (3.5 - col) * square), (row + col) % 2 ? LIGHT : DARK]);
    }
  }
  // The table: five planks on four legs that stand apart.
  const top = -0.036;
  for (let i = 0; i < 5; i++) box(0.176, 0.05, 1.3, (i - 2) * 0.18, top - 0.025, 0, ['#c99a63', '#bf8f58', '#d0a36d', '#c4955d', '#ba8a54'][i]);
  for (const x of [-1, 1]) for (const z of [-1, 1]) parts.push(pole(0.035, [x * 0.4, -BOARD_TOP - 0.25, z * 0.56], [x * 0.33, top - 0.04, z * 0.5], '#a87a48'));
  for (const z of [-0.51, 0.51]) box(0.66, 0.07, 0.03, 0, top - 0.085, z, '#a87a48');
  // The lantern, on his left.
  const lz = -0.53;
  for (const y of [0.01, 0.21]) parts.push([new THREE.CylinderGeometry(0.055, 0.062, 0.02, 12).translate(0, top + y, lz), '#3b3f45']);
  parts.push([new THREE.CylinderGeometry(0.042, 0.046, 0.18, 12).translate(0, top + 0.11, lz), '#fff0c0']);
  parts.push([new THREE.ConeGeometry(0.056, 0.05, 12).translate(0, top + 0.245, lz), '#3b3f45']);
  parts.push([new THREE.TorusGeometry(0.035, 0.005, 5, 16).translate(0, top + 0.3, lz), '#3b3f45']);
  // The clock, on his right.
  const [cx, cz] = [-0.05, 0.53];
  box(0.26, 0.13, 0.1, cx, top + 0.065, cz, '#7a2f24');
  for (const x of [-0.065, 0.065]) {
    for (const s of [-1, 1]) parts.push([new THREE.CylinderGeometry(0.045, 0.045, 0.006, 18).rotateX(Math.PI / 2).translate(cx + x, top + 0.065, cz + s * 0.051), '#fbf4e2']);
    for (const s of [-1, 1]) parts.push([new THREE.BoxGeometry(0.006, 0.036, 0.004).translate(cx + x, top + 0.081, cz + s * 0.056), '#26201c']);
    parts.push([new THREE.CylinderGeometry(0.014, 0.014, 0.03, 10).translate(cx + x, top + 0.14, cz), '#e8c04a']);
  }
  return weld(parts);
}
