/**
 * THE RULES OF CHESS
 * ==================
 * Enough of them to know which moves are allowed, and when it is checkmate.
 *
 * The board is a list of 64 squares: a1 = 0, b1 = 1 ... h1 = 7, a2 = 8 ... h8 = 63. So one step to the right is +1 and
 * one step up is +8. A piece is one letter, like in chess notation: capitals are white, small letters are black.
 *
 *   p pawn   n knight   b bishop   r rook   q queen   k king
 */
export type Side = 'w' | 'b';
export type Kind = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type Letter = Kind | Uppercase<Kind>;

export interface Move { from: number; to: number; promote?: Kind }

export const file = (square: number) => square % 8;
export const rank = (square: number) => square >> 3;
export const other = (side: Side): Side => (side === 'w' ? 'b' : 'w');
export const sideOf = (piece: Letter): Side => (piece === piece.toUpperCase() ? 'w' : 'b');
export const kindOf = (piece: Letter) => piece.toLowerCase() as Kind;

const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const JUMPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const WAYS = { b: DIAGONAL, r: STRAIGHT, q: [...STRAIGHT, ...DIAGONAL], k: [...STRAIGHT, ...DIAGONAL], n: JUMPS };

/** "e2" -> 12 */
const squareOf = (name: string) => name.charCodeAt(0) - 97 + (Number(name[1]) - 1) * 8;

/** "e2e4" or "e7e8q" */
export function readMove(text: string): Move {
  return { from: squareOf(text), to: squareOf(text.slice(2)), promote: (text[4] as Kind) || undefined };
}
export const sameMove = (a: Move, b: Move) => a.from === b.from && a.to === b.to && (a.promote ?? 'q') === (b.promote ?? 'q');

/** Where everything stands and whose turn it is. A move makes a new position, the old one stays as it was. */
export class Position {
  private constructor(
    readonly board: readonly (Letter | null)[],
    readonly turn: Side,
    /** Who may still castle: "KQkq", K = white on the king's side and so on. */
    private readonly castling: string,
    /** The square a pawn has just jumped over. It can be taken there "in passing". */
    private readonly passed: number,
  ) {}

  /** From a line of FEN: ranks from the top down, a number = so many empty squares. */
  static read(fen: string) {
    const [rows, turn, castling, passed] = fen.split(' ');
    const board: (Letter | null)[] = Array(64).fill(null);
    rows.split('/').forEach((row, down) => {
      let at = (7 - down) * 8;
      for (const c of row) {
        if (c >= '1' && c <= '8') at += Number(c);
        else board[at++] = c as Letter;
      }
    });
    return new Position(board, turn as Side, castling, passed === '-' ? -1 : squareOf(passed));
  }

  /** Every allowed move of the piece on `from`. */
  movesFrom(from: number): Move[] {
    const piece = this.board[from];
    if (!piece || sideOf(piece) !== this.turn) return [];
    return this.reach(from).filter((move) => !this.after(move).attacked(this.kingOf(this.turn, move), other(this.turn)));
  }

  get check() {
    return this.attacked(this.board.indexOf(this.turn === 'w' ? 'K' : 'k'), other(this.turn));
  }

  /** Attacked, and nothing helps. */
  get mate() {
    return this.check && this.board.every((_, square) => this.movesFrom(square).length === 0);
  }

  after({ from, to, promote }: Move): Position {
    const board = this.board.slice();
    const piece = board[from]!;
    const kind = kindOf(piece);
    board[from] = null;
    board[to] = piece;
    let passed = -1;
    if (kind === 'p') {
      if (to === this.passed) board[to + (this.turn === 'w' ? -8 : 8)] = null;
      if (Math.abs(to - from) === 16) passed = (from + to) / 2;
      if (rank(to) === 0 || rank(to) === 7) {
        const now = promote ?? 'q';
        board[to] = (this.turn === 'w' ? now.toUpperCase() : now) as Letter;
      }
    }
    const rook = this.rookOf({ from, to });
    if (rook) {
      board[rook.to] = board[rook.from];
      board[rook.from] = null;
    }
    // Once a king or a rook has moved, or a rook was taken, that way of castling is gone.
    const lost = [[4, 'KQ'], [0, 'Q'], [7, 'K'], [60, 'kq'], [56, 'q'], [63, 'k']] as const;
    let { castling } = this;
    for (const [square, ways] of lost) if (from === square || to === square) castling = [...castling].filter((c) => !ways.includes(c)).join('');
    return new Position(board, other(this.turn), castling, passed);
  }

  /** If this is castling: what the rook does. */
  rookOf({ from, to }: Move): Move | null {
    const piece = this.board[from];
    if (!piece || kindOf(piece) !== 'k' || Math.abs(to - from) !== 2) return null;
    return to > from ? { from: to + 1, to: to - 1 } : { from: to - 2, to: to + 1 };
  }

  /** Which piece this move takes, as its square, or -1. A pawn that is taken in passing stands next to where the other one goes. */
  taken({ from, to }: Move) {
    if (this.board[to]) return to;
    return to === this.passed && kindOf(this.board[from]!) === 'p' ? to + (this.turn === 'w' ? -8 : 8) : -1;
  }

  private kingOf(side: Side, { from, to }: Move) {
    const king = side === 'w' ? 'K' : 'k';
    return this.board[from] === king ? to : this.board.indexOf(king);
  }

  /** Where a piece could go if the king did not matter. */
  private reach(from: number): Move[] {
    const piece = this.board[from]!;
    const kind = kindOf(piece);
    const out: Move[] = [];
    const free = (to: number) => !this.board[to];
    const foe = (to: number) => !!this.board[to] && sideOf(this.board[to]!) !== this.turn;
    if (kind === 'p') {
      const up = this.turn === 'w' ? 1 : -1;
      const one = step(from, 0, up);
      if (one >= 0 && free(one)) {
        out.push({ from, to: one });
        const two = step(from, 0, up * 2);
        if (rank(from) === (up === 1 ? 1 : 6) && free(two)) out.push({ from, to: two });
      }
      for (const side of [-1, 1]) {
        const to = step(from, side, up);
        if (to >= 0 && (foe(to) || to === this.passed)) out.push({ from, to });
      }
      return out.flatMap((move) => (rank(move.to) % 7 === 0 ? (['q', 'r', 'b', 'n'] as Kind[]).map((promote) => ({ ...move, promote })) : [move]));
    }
    for (const [dx, dy] of WAYS[kind]) {
      for (let to = step(from, dx, dy); to >= 0; to = step(to, dx, dy)) {
        if (free(to) || foe(to)) out.push({ from, to });
        if (!free(to) || kind === 'n' || kind === 'k') break;
      }
    }
    if (kind === 'k') this.castle(from, out);
    return out;
  }

  /** The king goes two steps towards a rook, if nothing is in between and no square on his way is attacked. */
  private castle(from: number, out: Move[]) {
    const foe = other(this.turn);
    for (const [way, side, empty] of [['k', 1, [1, 2]], ['q', -1, [-1, -2, -3]]] as const) {
      const right = this.turn === 'w' ? way.toUpperCase() : way;
      if (!this.castling.includes(right) || empty.some((d) => this.board[from + d])) continue;
      if ([0, side, side * 2].some((d) => this.attacked(from + d, foe))) continue;
      out.push({ from, to: from + side * 2 });
    }
  }

  /** Could `by` take something on this square? We look from the square outwards, as if every kind of piece stood there. */
  private attacked(square: number, by: Side) {
    const is = (at: number, kinds: string) => {
      const piece = at >= 0 && this.board[at];
      return !!piece && sideOf(piece) === by && kinds.includes(kindOf(piece));
    };
    const down = by === 'w' ? -1 : 1; // where a pawn that attacks us stands
    if (is(step(square, -1, down), 'p') || is(step(square, 1, down), 'p')) return true;
    if (JUMPS.some(([dx, dy]) => is(step(square, dx, dy), 'n'))) return true;
    for (const [ways, kinds] of [[STRAIGHT, 'rq'], [DIAGONAL, 'bq']] as const) {
      for (const [dx, dy] of ways) {
        let at = step(square, dx, dy);
        if (is(at, 'k')) return true;
        while (at >= 0 && !this.board[at]) at = step(at, dx, dy);
        if (is(at, kinds)) return true;
      }
    }
    return false;
  }
}

/** The square so many files to the right and ranks up, or -1 if that is off the board. */
function step(from: number, dx: number, dy: number) {
  const [x, y] = [file(from) + dx, rank(from) + dy];
  return x < 0 || x > 7 || y < 0 || y > 7 ? -1 : y * 8 + x;
}
