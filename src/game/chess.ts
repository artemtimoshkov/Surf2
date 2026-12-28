import puzzleList from '../assets/chess/puzzles.txt?raw';
import { tuning } from '../tuning';
import { clamp, hash, smoothstep } from '../utils/math';
import { load, save } from '../utils/storage';
import { chessNear, YOUR_SEAT } from '../wave/beach';
import type { BallKey } from './beachBall';
import { type Move, Position, readMove, sameMove, sideOf, type Side } from './chessRules';

/**
 * THE CHESS PLAYER
 * ================
 * Lars sits on the beach and thinks. Sit down, and he shows you a puzzle: he makes a move, and you find the answer.
 *
 *   show ----> his ----> you ----> yours ----> his ----> ... ----> solved ----> show
 *   the       he makes  you pick  your piece  he answers          he shakes    the next
 *   pieces    a move    a move    goes there                      your hand    puzzle
 *                         ^          |
 *                         +-- wrong -+   he shakes his head and puts it back
 *
 * A puzzle is a position and a list of moves. The first one is his, then you take turns. There is only ever one good
 * move for you, that is what makes it a puzzle. But if there is more than one way to checkmate, any will do.
 *
 * Nobody there? Then he plays them through by himself.
 *
 * SQUARES are numbered like in chessRules.ts. A PLACE is where a square lies for you: col 0 = left, row 0 = near you.
 */
type Phase = 'show' | 'his' | 'you' | 'yours' | 'wrong' | 'solved';
export interface Place { col: number; row: number }

interface Puzzle { start: Position; moves: Move[] }
const puzzles: Puzzle[] = puzzleList.trim().split('\n').map((line) => {
  const [fen, moves] = line.split(';');
  return { start: Position.read(fen), moves: moves.trim().split(' ').map(readMove) };
});

/** How high a hand lifts a piece on its way, in metres. */
export const LIFT = 0.16;

/** A hand that takes a piece from one square to another. */
export interface Carry { by: 'you' | 'lars'; moves: Move[]; time: number; all: number }
/** Where the hand is during a move: over the board, how high, and how far it is stretched out (0..1). */
export interface HandAt extends Place { up: number; out: number }

export type ChessNews = 'pick' | 'put' | 'wrong' | 'solved';

export class ChessTable {
  joined = false;
  /** Where the table is: metres from the waterline, and along the coast. */
  middle = { x: 0, z: NaN };
  phase: Phase = 'show';
  position = puzzles[0].start;
  /** The side you play. Your pieces are the ones near you. */
  side: Side = 'w';
  /** The last move, to mark its two squares. */
  last: Move | null = null;
  carry: Carry | null = null;
  /** The square under your finger, mouse or arrow keys. */
  cursor = 12;
  /** The piece you have picked, and where it may go. */
  picked = -1;
  targets: number[] = [];
  mistakes = 0;
  /** Seconds in this phase. */
  clock = 0;

  private puzzle = puzzles[0];
  private step = 0; // this move of the puzzle is next
  private number = load('chessNext', 0); // which puzzle is next for you
  private fresh = false; // picked with the press that is still going on
  private news: ChessNews[] = [];

  takeNews() {
    return this.news.splice(0);
  }

  // ---------------------------------------------------------- coming and going

  near(x: number, z: number) {
    const at = chessNear(z);
    return Math.hypot(tuning.coast.shore + at.inland - x, at.z - z) < tuning.chess.reach;
  }

  /** Your seat, as a place in the world. */
  get seat() {
    return { x: tuning.coast.shore + this.middle.x + YOUR_SEAT, z: this.middle.z };
  }

  join(z: number) {
    this.find(z);
    this.joined = true;
    this.news.length = 0;
    this.next();
  }

  leave() {
    if (!this.joined) return;
    this.joined = false;
    this.next();
  }

  private find(z: number) {
    const at = chessNear(z);
    if (at.z === this.middle.z) return;
    this.middle = { x: at.inland, z: at.z };
  }

  /** Put up another puzzle. You get them one after the other, for himself he takes any. */
  private next() {
    const { length } = puzzles;
    this.puzzle = puzzles[this.joined ? this.number % length : Math.floor(Math.random() * length)];
    if (this.joined) save('chessNext', (this.number = (this.number + 1) % length));
    this.position = this.puzzle.start;
    this.side = this.puzzle.moves.length % 2 ? this.position.turn : this.position.after(this.puzzle.moves[0]).turn;
    this.step = this.mistakes = 0;
    this.last = this.carry = null;
    this.cursor = this.squareAt({ col: 4, row: 1 });
    this.unpick();
    this.go('show');
  }

  private go(phase: Phase) {
    this.phase = phase;
    this.clock = 0;
  }

  // ---------------------------------------------------------- where a square is

  placeOf(square: number): Place {
    const [col, row] = [square % 8, square >> 3];
    return this.side === 'w' ? { col, row } : { col: 7 - col, row: 7 - row };
  }

  squareAt({ col, row }: Place) {
    return this.side === 'w' ? row * 8 + col : (7 - row) * 8 + 7 - col;
  }

  // ---------------------------------------------------------- choosing a move

  get yourTurn() {
    return this.joined && this.phase === 'you';
  }

  /** How it stands, in a few words. */
  get goal() {
    const { moves, start } = this.puzzle;
    const yours = moves.length >> 1;
    this.mates ??= new Map();
    if (!this.mates.has(this.puzzle)) this.mates.set(this.puzzle, moves.reduce((p, move) => p.after(move), start).mate);
    const colour = this.side === 'w' ? 'White' : 'Black';
    return this.mates.get(this.puzzle) ? `${colour} mates in ${yours}` : `${colour} to move`;
  }
  private mates?: Map<Puzzle, boolean>;

  /** The arrow keys: one square further, as you see it. */
  tap(key: BallKey) {
    const { col, row } = this.placeOf(this.cursor);
    const [right, up] = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] }[key];
    this.cursor = this.squareAt({ col: clamp(col + right, 0, 7), row: clamp(row + up, 0, 7) });
  }

  /** Space: pick up what is under the cursor, or put it down there. */
  choose() {
    if (this.picked === this.cursor) return this.unpick();
    this.press(this.cursor);
    this.fresh = false;
  }

  /** A finger or the mouse goes down on a square (-1 = next to the board)... */
  press(square: number) {
    if (!this.yourTurn) return;
    if (square >= 0) this.cursor = square;
    const piece = square >= 0 && this.position.board[square];
    if (piece && sideOf(piece) === this.side) {
      this.fresh = square !== this.picked;
      this.picked = square;
      this.targets = [...new Set(this.position.movesFrom(square).map((move) => move.to))];
      if (this.fresh) this.news.push('pick');
    } else this.play(square);
  }

  /** ...and up again. On another square: you dragged the piece there. On the same one for the second time: put it back. */
  release(square: number) {
    if (this.picked < 0 || !this.yourTurn) return;
    if (square !== this.picked) {
      if (this.targets.includes(square)) this.play(square);
    } else if (!this.fresh) this.unpick();
    this.fresh = false;
  }

  private unpick() {
    this.picked = -1;
    this.targets = [];
    this.fresh = false;
  }

  /** Your move. If it is not allowed, the piece just goes back into your hand. */
  private play(to: number) {
    const { picked: from, puzzle, step } = this;
    const allowed = this.targets.includes(to);
    this.unpick();
    if (!allowed) return;
    // A pawn at the end becomes a queen, unless the puzzle wants something else.
    const wanted = puzzle.moves[step];
    const promote = wanted.from === from && wanted.to === to ? wanted.promote : undefined;
    this.lift('you', { from, to, promote }, tuning.chess.yourMove);
    this.go('yours');
  }

  // ---------------------------------------------------------- moving pieces

  private lift(by: Carry['by'], move: Move, all: number) {
    const rook = this.position.rookOf(move);
    this.carry = { by, moves: rook ? [move, rook] : [move], time: 0, all };
  }

  /** 0 = the piece still stands on its old square, 1 = on the new one. The hand gets there first, and goes away last. */
  get way() {
    const { carry } = this;
    return carry ? smoothstep(0.3, 0.8, carry.time / carry.all) : 0;
  }

  get hand(): HandAt | null {
    const { carry } = this;
    if (!carry) return null;
    const { from, to } = carry.moves[0];
    const [a, b] = [this.placeOf(from), this.placeOf(to)];
    const { way } = this;
    const t = carry.time / carry.all;
    return { col: a.col + (b.col - a.col) * way, row: a.row + (b.row - a.row) * way, up: Math.sin(way * Math.PI), out: smoothstep(0, 0.28, t) * (1 - smoothstep(0.82, 1, t)) };
  }

  update(dt: number, z: number) {
    if (!this.joined) this.find(z);
    const c = tuning.chess;
    this.clock += dt;
    if (this.carry) {
      this.carry.time += dt;
      if (this.carry.time < this.carry.all) return;
      this.land(this.carry);
    }
    switch (this.phase) {
      case 'show':
        if (this.clock > (this.joined ? c.show : c.think)) this.answer();
        break;
      case 'his': // only alone: he thinks about his next move
        if (this.clock > c.think * (0.5 + hash(this.step + this.number))) {
          if (this.step < this.puzzle.moves.length) this.answer();
          else this.next();
        }
        break;
      case 'wrong': {
        if (this.clock < c.shake || !this.last) break;
        const rook = this.before.rookOf(this.last);
        const moves = [this.last, ...(rook ? [rook] : [])].map(({ from, to }) => ({ from: to, to: from }));
        this.last = null;
        this.carry = { by: 'lars', moves, time: 0, all: c.hisMove };
        break;
      }
      case 'solved':
        if (this.clock > c.solved) this.next();
        break;
    }
  }

  /** He makes the next move of the puzzle. */
  private answer() {
    this.lift('lars', this.puzzle.moves[this.step], tuning.chess.hisMove);
    this.go('his');
  }

  private land({ moves: [move] }: Carry) {
    this.carry = null;
    this.clock = 0;
    this.news.push('put');
    if (this.phase === 'wrong') { // back where it was
      this.position = this.before;
      this.last = this.lastBefore;
      return this.go('you');
    }
    this.before = this.position;
    this.lastBefore = this.last;
    this.position = this.position.after(move);
    this.last = move;
    if (this.phase === 'his') {
      this.step++;
      if (this.joined) this.go('you');
      return;
    }
    if (!sameMove(move, this.puzzle.moves[this.step]) && !this.position.mate) {
      this.mistakes++;
      this.news.push('wrong');
      return this.go('wrong');
    }
    this.step++;
    if (this.step < this.puzzle.moves.length && !this.position.mate) return this.answer();
    this.news.push('solved');
    this.go('solved');
  }
  private before = this.position;
  private lastBefore: Move | null = null;
}
