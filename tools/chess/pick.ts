/**
 * Picks the chess puzzles for the man on the beach out of the big Lichess collection (CC0, millions of them):
 * https://database.lichess.org/#puzzles
 *
 *   npx rolldown tools/chess/pick.ts --platform node -o /tmp/pick.mjs
 *   zstd -dc lichess_db_puzzle.csv.zst | node /tmp/pick.mjs src/assets/chess/puzzles.txt
 *
 * We want what people loved, with something to see in it: sacrifices, traps, surprising quiet moves. They get harder slowly.
 */
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Position, readMove } from '../../src/game/chessRules';

const HOW_MANY = 401;
const RATING = [850, 2150]; // the first and the last one
const STEP = 25; // rating points: puzzles are gathered in drawers this wide
const PRETTY: Record<string, number> = {
  sacrifice: 3, smotheredMate: 4, quietMove: 3, attraction: 2, deflection: 2, clearance: 3, interference: 4, xRayAttack: 3, zugzwang: 3,
  doubleCheck: 3, discoveredAttack: 1, arabianMate: 3, anastasiaMate: 3, bodenMate: 3, hookMate: 2, dovetailMate: 3, enPassant: 3, castling: 4,
  intermezzo: 2, capturingDefender: 1, trappedPiece: 1, promotion: 1, backRankMate: 1, mateIn2: 1, mateIn3: 2, mateIn4: 2, master: 1,
};

interface Found { line: string; rating: number; worth: number; theme: string; side: string; end: string }
const drawers = new Map<number, Found[]>();

/** Play it through with our own rules, the ones the game uses. Everything has to be allowed, and a mate has to be one. */
function sound(fen: string, moves: string[], themes: string[]) {
  let position = Position.read(fen);
  for (const text of moves) {
    const move = readMove(text);
    if (!position.movesFrom(move.from).some((m) => m.to === move.to && (m.promote ?? '') === (move.promote ?? ''))) return false;
    position = position.after(move);
  }
  return themes.includes('mate') === position.mate;
}

let seen = 0;
let broken = 0;
const [, , to] = process.argv;
for await (const row of createInterface({ input: process.stdin })) {
  seen++;
  const [, fen, moveList, ratingText, spread, liked, plays, themeList] = row.split(',');
  const rating = Number(ratingText);
  if (!(rating >= RATING[0] && rating < RATING[1]) || Number(liked) < 94 || Number(plays) < 2500 || Number(spread) > 90) continue;
  const moves = moveList.split(' ');
  if (moves.length < 4 || moves.length > 8) continue; // two to four moves for you
  if (moves.some((m, i) => i % 2 && m.length > 4 && m[4] !== 'q')) continue; // your pawns always become queens
  const themes = themeList.split(' ');
  const pretty = themes.filter((t) => PRETTY[t]).sort((a, b) => PRETTY[b] - PRETTY[a]);
  if (!pretty.length) continue;
  if (!sound(fen, moves, themes)) {
    broken++;
    continue;
  }
  const worth = pretty.reduce((sum, t) => sum + PRETTY[t], 0) + (Number(liked) - 94) * 0.5;
  const drawer = Math.floor(rating / STEP);
  if (!drawers.has(drawer)) drawers.set(drawer, []);
  drawers.get(drawer)!.push({ line: `${fen};${moveList}`, rating, worth, theme: pretty[0], side: fen.split(' ')[1], end: themes.includes('mate') ? 'mate' : 'more' });
}

// From every drawer the best, but never many of the same kind, and not only checkmates.
const picked: Found[] = [];
const wanted = HOW_MANY / drawers.size;
let debt = 0;
for (const [, drawer] of [...drawers].sort((a, b) => a[0] - b[0])) {
  debt += wanted;
  drawer.sort((a, b) => b.worth - a.worth);
  const kinds = new Map<string, number>();
  const sides = new Map<string, number>();
  const ends = new Map<string, number>();
  while (debt >= 1 && drawer.length) {
    const cost = (f: Found) => f.worth - 4 * (kinds.get(f.theme) ?? 0) - 2 * (sides.get(f.side) ?? 0) - 6 * (ends.get(f.end) ?? 0);
    let best = 0;
    drawer.forEach((f, i) => { if (cost(f) > cost(drawer[best])) best = i; });
    const [one] = drawer.splice(best, 1);
    kinds.set(one.theme, (kinds.get(one.theme) ?? 0) + 1);
    sides.set(one.side, (sides.get(one.side) ?? 0) + 1);
    ends.set(one.end, (ends.get(one.end) ?? 0) + 1);
    picked.push(one);
    debt--;
  }
}
picked.sort((a, b) => a.rating - b.rating);
writeFileSync(to, picked.map((f) => f.line).join('\n') + '\n');
const count = (list: string[]) => Object.entries(Object.groupBy(list, (x) => x)).map(([k, v]) => `${k} ${v!.length}`).join(', ');
console.log({ seen, broken, picked: picked.length, ratings: [picked[0].rating, picked.at(-1)!.rating] });
console.log(count(picked.map((f) => f.theme)));
console.log('you play', count(picked.map((f) => f.side === 'w' ? 'black' : 'white')), '| ends in', count(picked.map((f) => f.end)), '| your moves', count(picked.map((f) => String(f.line.split(';')[1].split(' ').length / 2))));
