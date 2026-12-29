import * as THREE from 'three';
import { hash, lerp, smoothstep } from '../utils/math';
import { props } from './atlas';
import { Kit, put, type Finish } from './kit';

/**
 * Things people put on a beach: umbrellas, what lies next to them, and the lifeguard's
 * tower. All cut from one texture sheet. They look out to sea, which is -X.
 */

const CREAM = '#efe6d2';
export const UMBRELLA_COLORS = ['#d8452c', '#e9ab2b', '#1f8a8c', '#d4497f', '#2c5a9a', '#ec7d3a'].map((c) => new THREE.Color(c));

const PANELS = 8;
const RADIUS = 2.05;
const TOP = 3.6;

/** Eight panels of cloth over eight ribs, with a scalloped edge that hangs down. */
export function makeUmbrella(fine: boolean) {
  const kit = new Kit();
  const slice = (Math.PI * 2) / PANELS;
  const height = (r: number) => TOP - 0.95 * r ** 1.75; // r: 0 at the pole, 1 at the edge
  kit.pole([0, 0, 0], [0, TOP + 0.16, 0], 0.045, { region: props.white, shade: (_, y) => lerp(0.75, 1, Math.min(1, y)) }, 0.04, fine ? 8 : 4);
  for (let i = 0; i < PANELS; i++) {
    const cloth: Finish = { region: props.canvas, thin: 0.6, tint: i % 2 ? 0 : 1, color: i % 2 ? CREAM : '#ffffff' };
    const from = i * slice;
    kit.sheet(fine ? 4 : 2, fine ? 4 : 1, (s, t, p) => {
      const a = from + s * slice;
      const r = 1 - t;
      const slack = Math.sin(s * Math.PI) * r; // between the ribs the cloth sinks in
      const reach = RADIUS * r * (1 - 0.055 * slack);
      p.set(Math.cos(a) * reach, height(r) - 0.09 * slack, Math.sin(a) * reach);
    }, cloth);
    // The edge: longest in the middle of each panel.
    kit.sheet(fine ? 4 : 2, 1, (s, t, p) => {
      const a = from + s * slice;
      const sag = Math.sin(s * Math.PI);
      const reach = RADIUS * (1 - 0.055 * sag) + (1 - t) * 0.03 - t * 0.01;
      p.set(Math.cos(a) * reach, height(1) - 0.09 * sag - (1 - t) * (0.12 + 0.17 * Math.sqrt(sag)), Math.sin(a) * reach);
    }, { ...cloth, shade: () => 0.93, region: { ...props.canvas, h: props.canvas.h * 0.12 } });
    if (!fine) continue;
    const rib = (r: number): THREE.Vector3Tuple => [Math.cos(from) * RADIUS * r, height(r) - 0.025, Math.sin(from) * RADIUS * r];
    kit.small(() => {
      for (const [a, b] of [[0.03, 0.45], [0.45, 0.8], [0.8, 1]]) kit.pole(rib(a), rib(b), 0.013, { region: props.matt, color: '#c9c2b4' }, 0.011, 3);
      kit.pole([0, TOP - 0.85, 0], rib(0.45), 0.012, { region: props.matt, color: '#c9c2b4' }, 0.012, 3); // the stretcher
    });
  }
  if (fine) {
    kit.add(new THREE.SphereGeometry(0.06, 7, 5), { region: props.shiny, color: '#d9c8a0' }, put(0, TOP + 0.18, 0));
    kit.pole([0, TOP - 0.92, 0], [0, TOP - 0.78, 0], 0.07, { region: props.shiny, color: '#d9d4c8' });
  }
  return kit.build();
}

/** What somebody brought along: a low chair, a cool box, a straw bag and flip-flops kicked off in the sand. */
export function makeBelongings() {
  const kit = new Kit();
  const frame: Finish = { region: props.wood, color: '#ffe2b8' };
  // The chair stands on its own: seat and back in one long piece of striped canvas.
  const line: [number, number][] = [[-0.5, 0.36], [-0.3, 0.26], [0.0, 0.2], [0.22, 0.24], [0.42, 0.55], [0.62, 0.95], [0.7, 1.1]];
  const at = (t: number): [number, number] => {
    const k = Math.min(line.length - 1.001, t * (line.length - 1));
    const i = Math.floor(k);
    return [lerp(line[i][0], line[i + 1][0], k - i), lerp(line[i][1], line[i + 1][1], k - i)];
  };
  for (let stripe = 0; stripe < 5; stripe++) {
    kit.sheet(1, 8, (s, t, p) => {
      const [x, y] = at(t);
      p.set(x, y, 0.29 - (stripe + s) * 0.116);
    }, { region: props.canvas, tint: stripe % 2 ? 0 : 1, color: stripe % 2 ? CREAM : '#ffffff', thin: 0.3 });
  }
  for (const z of [-0.32, 0.32]) {
    kit.beam([-0.55, 0.4, z], [0.45, 0.0, z], 0.045, 0.03, frame);
    kit.beam([-0.3, 0.02, z], [0.74, 1.14, z], 0.045, 0.03, frame);
    kit.beam([-0.3, 0.52, z * 1.06], [0.42, 0.58, z * 1.06], 0.03, 0.07, frame);
    kit.beam([-0.22, 0.52, z], [-0.22, 0.2, z], 0.04, 0.03, frame);
  }
  for (const [x, y] of [[-0.52, 0.38], [0.72, 1.12], [0.4, 0.02]]) kit.beam([x, y, -0.32], [x, y, 0.32], 0.035, 0.035, frame);
  // Cool box.
  const box = put(0.15, 0, 0.95, 0.35);
  kit.add(new THREE.BoxGeometry(0.42, 0.34, 0.62), { region: props.shiny, tint: 1, shade: (_, y) => lerp(0.6, 1, Math.min(1, y * 4)) }, box.clone().multiply(put(0, 0.17, 0)));
  kit.add(new THREE.BoxGeometry(0.45, 0.08, 0.65), { region: props.shiny, color: '#eee9dc' }, box.clone().multiply(put(0, 0.38, 0)));
  kit.sheet(6, 1, (s, t, p) => p.set((t - 0.5) * 0.05, 0.42 + Math.sin(s * Math.PI) * 0.13, (s - 0.5) * 0.5), { region: props.shiny, color: '#d8d2c4' }, box);
  // Straw bag, leaning over a little.
  const bag = put(0.55, 0, -0.8, 0.5, 0.06, 0.12);
  kit.add(new THREE.CylinderGeometry(0.25, 0.2, 0.4, 12, 2, true).scale(1, 1, 0.6), { region: props.mat, shade: (_, y) => lerp(0.55, 1, Math.min(1, y * 3)) }, bag.clone().multiply(put(0, 0.2, 0)));
  kit.add(new THREE.CircleGeometry(0.24, 12).rotateX(-Math.PI / 2).scale(1, 1, 0.6), { region: props.matt, tint: 1, color: '#c9c2b8' }, bag.clone().multiply(put(0, 0.34, 0)));
  for (const z of [-0.08, 0.08]) kit.sheet(8, 1, (s, t, p) => p.set(Math.cos(s * Math.PI) * 0.15, 0.38 + Math.sin(s * Math.PI) * 0.24, z + (t - 0.5) * 0.025), { region: props.rope }, bag);
  // Flip-flops.
  for (const [x, z, turn] of [[-0.75, 0.42, 0.3], [-0.92, 0.62, -0.5]]) {
    const shoe = put(x, 0.035, z, turn);
    kit.add(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 10).scale(1.9, 1, 1), { region: props.matt, tint: 1 }, shoe);
    for (const side of [-1, 1]) kit.pole([x + 0.05 * Math.cos(turn), 0.055, z - 0.05 * Math.sin(turn)], [x - 0.05 + side * 0.03, 0.06, z + side * 0.06], 0.009, { region: props.matt, color: CREAM }, 0.009, 3);
  }
  return kit.build();
}

/** How high you sit on a sunbed: metres above the sand. */
export const BED_TOP = 0.6;
const BED = { from: -1.0, to: 1.75, bend: 0.72, half: 0.46 }; // its foot, its head and where the back begins, along z

/** A wooden sunbed with a striped mattress, its back half up. It lies along the coast; people sit on its side at z = 0. */
export function makeSunbed() {
  const kit = new Kit();
  const { from, to, bend, half } = BED;
  const frame: Finish = { region: props.wood, color: '#ffe2b8' };
  const under = BED_TOP - 0.13; // the top of the wood
  const slope = 0.62; // the back: up per metre along
  const wood = (z: number) => under + Math.max(0, z - bend) * slope;
  for (const x of [-half + 0.03, half - 0.03]) {
    kit.beam([x, under - 0.05, from], [x, under - 0.05, to], 0.1, 0.06, frame);
    kit.beam([x * 0.9, wood(bend) - 0.01, bend], [x * 0.9, wood(to) - 0.01, to], 0.05, 0.05, frame);
    kit.beam([x * 0.9, wood(to - 0.35) - 0.02, to - 0.35], [x * 0.9, under - 0.05, to - 0.12], 0.04, 0.04, frame); // what holds the back up
    for (const z of [from + 0.12, to - 0.2]) kit.beam([x, -0.25, z], [x, under, z], 0.09, 0.07, { ...frame, shade: (_, y) => lerp(0.6, 1, smoothstep(-0.05, 0.3, y)) });
  }
  for (const z of [from, to]) kit.beam([-half, under - 0.05, z], [half, under - 0.05, z], 0.1, 0.06, frame);
  for (let i = 0; i < 9; i++) {
    const z = lerp(from + 0.1, to - 0.08, i / 8);
    kit.beam([-half + 0.04, wood(z) - 0.01, z], [half - 0.04, wood(z) - 0.01, z], 0.025, 0.12, frame);
  }
  // The mattress: seven stripes all the way along, thick, and round at the edges.
  const stripes = 7;
  const thick = 0.13;
  const long = (t: number) => lerp(from + 0.04, to - 0.02, t);
  const edge = (v: number) => Math.sqrt(Math.max(0, 1 - Math.abs(v) ** 6)); // 1 in the middle, 0 at the very edge
  for (let i = 0; i < stripes; i++) {
    const finish: Finish = { region: props.canvas, tint: i % 2 ? 0 : 1, color: i % 2 ? CREAM : '#ffffff' };
    kit.sheet(3, 30, (s, t, p) => {
      const across = ((i + s) / stripes) * 2 - 1;
      const z = long(t);
      const dent = 0.012 * Math.cos(t * Math.PI * 14) ** 8; // sewn through every so often
      p.set(across * (half - 0.01), wood(z) + thick * (0.35 + 0.65 * edge(across) * edge(t * 2 - 1)) - dent, z);
    }, finish);
  }
  for (const x of [-1, 1]) kit.sheet(12, 1, (s, t, p) => p.set(x * (half - 0.01), wood(long(s)) + t * thick * 0.36, long(s)), { region: props.canvas, tint: 1, shade: () => 0.8 });
  for (const [z, t] of [[from + 0.04, 0], [to - 0.02, 1]]) kit.sheet(1, 1, (s, u, p) => p.set((s * 2 - 1) * (half - 0.01), wood(long(t)) + u * thick * 0.36, z), { region: props.canvas, tint: 1, shade: () => 0.8 });
  return kit.build();
}

const DECK = 4.1; // metres above the sand

/** The lifeguard's hut, on four legs with a steep ladder down to the sea. Red and white paint that has seen a few summers. */
export function makeTower(fine: boolean) {
  const kit = new Kit();
  const bare: Finish = { region: props.wood };
  const white: Finish = { region: props.white };
  const red: Finish = { region: props.red };

  // 1. Legs and braces. The legs stand where you can bump into them.
  for (const z of [-2.2, 2.2]) {
    for (const x of [-2.2, 2.2]) kit.beam([x, -0.4, z], [x, DECK, z], 0.26, 0.26, { ...bare, shade: (_, y) => lerp(0.5, 0.95, Math.min(1, y / 0.8)) * lerp(1, 0.6, smoothstep(3, DECK, y)) });
    if (fine) kit.beam([-2.2, 0.7, z * 1.05], [2.2, 3.4, z * 1.05], 0.16, 0.06, { ...bare, shade: () => 0.8 });
    kit.beam([2.2, 0.7, z * 1.02], [-2.2, 3.4, z * 1.02], 0.16, 0.06, { ...bare, shade: () => 0.72 });
    kit.beam([-2.95, DECK - 0.14, z], [2.75, DECK - 0.14, z], 0.26, 0.14, { ...bare, shade: () => 0.55 });
  }
  for (const x of [-2.2, 2.2]) kit.beam([x, 3.0, -2.2], [x, 3.0, 2.2], 0.2, 0.08, { ...bare, shade: () => 0.7 });
  // 2. The deck.
  const BOARDS = fine ? 14 : 1;
  for (let i = 0; i < BOARDS; i++) {
    const x = lerp(-3.15, 2.95, (i + 0.5) / BOARDS);
    kit.beam([x, DECK, -2.75], [x, DECK, 2.75], 0.07, 5.9 / BOARDS, { ...bare, shade: (px) => (px > -1.4 ? 0.75 : 1) });
  }

  // 3. The cabin: overlapping boards, red below and white above, open towards the sea.
  const [front, back, half, wall] = [-1.35, 2.35, 1.95, 2.65];
  const ROWS = 9;
  for (let r = 0; r < ROWS; r++) {
    const y = DECK + 0.1 + (r + 0.5) * (wall / ROWS);
    const paint = r < 4 ? red : white;
    const fresh = () => lerp(0.85, 1.05, hash(r * 3.3)) * lerp(0.72, 1, Math.min(1, r / 2));
    const lean = 0.045;
    const board = (a: THREE.Vector3Tuple, b: THREE.Vector3Tuple) => kit.beam(a, b, wall / ROWS + 0.03, 0.045, { ...paint, shade: fresh });
    board([front, y, -half - lean], [back, y, -half - lean]);
    board([front, y, half + lean], [back, y, half + lean]);
    board([back, y, -half], [back, y, half]);
    const window_ = r >= 3 && r <= 6;
    if (window_) {
      board([front, y, -half], [front, y, -half + 0.45]);
      board([front, y, half - 0.45], [front, y, half]);
    } else board([front, y, -half], [front, y, half]);
  }
  for (const x of [front, back]) for (const z of [-half, half]) kit.beam([x, DECK, z], [x, DECK + wall + 0.1, z], 0.13, 0.13, white);
  // Dark inside, with a glimpse of the back wall.
  kit.add(new THREE.PlaneGeometry(3.6, 2.4).rotateY(-Math.PI / 2), { region: props.wood, shade: () => 0.16 }, put(back - 0.6, DECK + 1.5, 0));
  kit.add(new THREE.PlaneGeometry(3.6, 3.6).rotateX(Math.PI / 2), { region: props.wood, shade: () => 0.2 }, put(0.4, DECK + wall, 0));
  const sill = DECK + 0.1 + 3 * (wall / ROWS);
  kit.beam([front - 0.08, sill, -half + 0.35], [front - 0.08, sill, half - 0.35], 0.06, 0.26, white);
  // The shutter, propped open like an awning.
  const lid = DECK + 0.1 + 7 * (wall / ROWS);
  for (let i = 0; i < 5; i++) {
    const [x, y] = [front - 0.12 - i * 0.235, lid - i * 0.115];
    kit.beam([x, y, -half + 0.4], [x, y, half - 0.4], 0.04, 0.27, { ...red, shade: () => lerp(0.85, 1, hash(i * 7)) });
  }
  for (const z of [-half + 0.55, half - 0.55]) kit.pole([front - 0.05, sill + 0.3, z], [front - 1.0, lid - 0.48, z], 0.02, { region: props.matt, color: '#8d8a84' }, 0.02, 4);
  kit.add(new THREE.PlaneGeometry(2.5, 0.62).rotateY(-Math.PI / 2), { region: props.lifeguard }, put(front - 0.075, DECK + 0.62, 0));

  // 4. A roof that slopes gently back, white boards with a red edge.
  const roofY = (x: number) => DECK + wall + 0.42 - (x + 0.6) * 0.115;
  const ROOF = fine ? 12 : 4;
  for (let i = 0; i < ROOF; i++) {
    const x = lerp(-2.44, 3.19, (i + 0.5) / ROOF);
    kit.beam([x, roofY(x), -2.5], [x, roofY(x), 2.5], 0.05, 5.76 / ROOF, { ...white, shade: () => lerp(0.86, 1.04, hash(i * 5.1)) });
  }
  for (const z of [-2.53, 2.53]) kit.beam([-2.42, roofY(-2.42) - 0.06, z], [3.17, roofY(3.17) - 0.06, z], 0.24, 0.06, red);
  for (const x of [-2.44, 3.19]) kit.beam([x, roofY(x) - 0.06, -2.55], [x, roofY(x) - 0.06, 2.55], 0.24, 0.06, red);

  // 5. The railing.
  const rail = (a: THREE.Vector3Tuple, b: THREE.Vector3Tuple) => {
    for (const up of [0.52, 1.02]) kit.beam([a[0], a[1] + up, a[2]], [b[0], b[1] + up, b[2]], up > 1 ? 0.06 : 0.09, up > 1 ? 0.13 : 0.05, white);
  };
  const y = DECK;
  rail([-2.95, y, -2.68], [2.3, y, -2.68]);
  rail([-2.95, y, 2.68], [2.3, y, 2.68]);
  rail([-2.95, y, -2.68], [-2.95, y, -0.55]);
  rail([-2.95, y, 0.55], [-2.95, y, 2.68]);
  for (const z of [-2.68, 2.68]) for (const x of [-2.95, -1.2, 0.55, 2.3]) kit.beam([x, y, z], [x, y + 1.04, z], 0.1, 0.1, white);
  for (const z of [-0.55, 0.55]) kit.beam([-2.95, y, z], [-2.95, y + 1.04, z], 0.1, 0.1, white);

  // 6. The ladder, down to where the ramp stops you.
  const foot = -6.6;
  const step = (t: number): [number, number] => [lerp(-3.0, foot, t), lerp(DECK, 0, t)];
  for (const z of [-0.5, 0.5]) {
    kit.beam([-2.95, DECK, z], [foot, -0.1, z], 0.24, 0.07, { ...white, shade: (_, h) => lerp(0.7, 1, Math.min(1, h)) });
    kit.beam([-2.95, DECK + 1.0, z], [foot + 0.3, 1.15, z], 0.09, 0.06, white);
    kit.beam([foot + 0.3, 0.1, z], [foot + 0.3, 1.17, z], 0.08, 0.08, white);
    kit.beam([(foot - 2.95) / 2, DECK / 2, z], [(foot - 2.95) / 2, DECK / 2 + 1.05, z], 0.08, 0.08, white);
  }
  for (let i = 1; fine && i < 12; i++) {
    const [x, h] = step(i / 12);
    kit.beam([x, h, -0.47], [x, h, 0.47], 0.05, 0.27, { ...bare, shade: () => 0.95 });
  }

  // 7. Flag, life ring, rescue can and board.
  kit.pole([2.1, DECK, 2.35], [2.1, DECK + 5.6, 2.35], 0.045, white, 0.03, 6);
  kit.add(new THREE.SphereGeometry(0.075, 7, 5), { region: props.shiny, color: '#d9a640' }, put(2.1, DECK + 5.65, 2.35));
  for (const [half_, color] of [[0, '#c8281c'], [1, '#e8b021']] as const) {
    kit.sheet(12, 2, (s, t, p) => p.set(2.1, DECK + 5.45 - (half_ + 1 - t) * 0.5, 2.4 + s * 1.65), { region: props.canvas, color, thin: 0.6, wind: (_x, _y, z) => (z - 2.4) / 1.65 });
  }
  if (!fine) return kit.build();
  const ring = put(-1.2, DECK + 0.62, -2.76);
  kit.small(() => {
    for (let i = 0; i < 8; i++) kit.add(new THREE.TorusGeometry(0.3, 0.085, 6, 2, Math.PI / 4).rotateZ((i * Math.PI) / 4), { region: props.shiny, color: i % 2 ? '#c22b1e' : '#ece6d8' }, ring);
    for (const [z, turn] of [[1.1, 0.12], [1.55, -0.1]]) {
      const can = put(-3.07, DECK + 0.62, z, Math.PI / 2, 0, turn);
      kit.add(new THREE.CapsuleGeometry(0.11, 0.5, 2, 8), { region: props.shiny, color: '#d2341f' }, can);
      kit.add(new THREE.TorusGeometry(0.115, 0.018, 4, 12).rotateX(Math.PI / 2), { region: props.matt, color: '#f0eadb' }, can);
    }
  });
  surfboard(kit, props.boardB, put(0.4, 1.25, -2.72, Math.PI / 2, 0, -0.12, 0.95));
  return kit.build();
}

/** A surfboard standing on its tail, 2.7 m tall, its deck towards +Z. The middle is at the origin. */
export function surfboard(kit: Kit, region: Finish['region'], place: THREE.Matrix4) {
  const HALF = 1.35;
  const width = (t: number) => 0.285 * Math.max(0.02, 1 - Math.abs(t * 2 - 0.94) ** 2.6) ** 0.62; // t: 0 tail, 1 nose
  const rocker = (t: number) => 0.16 * Math.max(0, t - 0.55) ** 1.6 * 2 + 0.05 * Math.max(0, 0.2 - t);
  for (const side of [1, -1]) {
    kit.sheet(4, 10, (s, t, p) => {
      const a = (s - 0.5) * Math.PI;
      const w = width(t);
      p.set(Math.sin(a) * w * side, (t - 0.5) * 2 * HALF, rocker(t) + side * 0.036 * Math.cos(a) ** 0.6 * Math.min(1, w / 0.12));
    }, { region, shade: (_, y) => lerp(0.6, 1, Math.min(1, Math.max(0, y) * 2)) }, place);
  }
  for (const x of [-0.13, 0, 0.13]) {
    kit.sheet(1, 1, (s, t, p) => p.set(x, -HALF + 0.12 + t * 0.2, -0.03 - s * 0.13 * (1 - t * 0.55)), { region: props.shiny, color: '#26282c' }, place);
  }
}
