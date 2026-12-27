/**
 * Where everything sits in the three texture sheets of the beach. The sheets are
 * painted by tools/make_beach_textures.py, so change both together.
 */
export interface Region {
  /** Left and bottom edge, width and height, all 0..1 of the sheet. */
  u: number;
  v: number;
  w: number;
  h: number;
  /** What it covers in real life, in metres. Only for things that are cut from it, like boards. */
  metres: [number, number];
}

/** Pixels from the top left corner, as in a paint program. `inset` keeps the neighbours from showing at the edges. */
const cut = (sheet: [number, number], x: number, y: number, w: number, h: number, metres: [number, number] = [1, 1], inset = 1.5): Region => ({
  u: (x + inset) / sheet[0],
  v: 1 - (y + h - inset) / sheet[1],
  w: (w - inset * 2) / sheet[0],
  h: (h - inset * 2) / sheet[1],
  metres,
});

const PROPS: [number, number] = [2048, 1024];
const prop = (x: number, y: number, w: number, h: number, metres?: [number, number], inset?: number) => cut(PROPS, x, y, w, h, metres, inset);

/** props.webp: wood, paint, straw, cloth and signs. */
export const props = {
  wood: prop(0, 0, 512, 256, [3.2, 1.6], 4),
  white: prop(0, 256, 512, 192, [3.2, 1.2], 4),
  red: prop(0, 448, 512, 192, [3.2, 1.2], 4),
  purple: prop(0, 640, 512, 96, [3.2, 0.6], 4),
  pink: prop(0, 736, 512, 96, [3.2, 0.6], 4),
  teal: prop(0, 832, 512, 96, [3.2, 0.6], 4),
  yellow: prop(0, 928, 512, 96, [3.2, 0.6], 4),
  thatch: prop(512, 0, 512, 432, [2.6, 2.2], 0.5),
  fringe: prop(512, 380, 512, 256, [2.6, 1.3], 0.5),
  bamboo: prop(512, 640, 512, 80, [3.2, 0.5], 4),
  rope: prop(512, 720, 512, 32, [1.6, 0.1], 4),
  canvas: prop(512, 752, 288, 272, [1, 1], 2),
  matt: prop(812, 764, 200, 104),
  shiny: prop(812, 892, 200, 120),
  sign: prop(1024, 0, 1024, 256),
  menu: prop(1024, 256, 384, 512),
  boardA: prop(1408, 256, 128, 512, [1, 1], 4),
  boardB: prop(1536, 256, 128, 512, [1, 1], 4),
  mat: prop(1664, 256, 384, 256, [1.8, 1.2], 4),
  leaves: prop(1664, 514, 384, 126, [2.4, 0.8], 0.5),
  carving: prop(1024, 770, 1024, 124, [6.4, 0.8], 2),
  lifeguard: prop(1024, 896, 512, 128),
  iceCold: prop(1536, 896, 512, 128),
};

const PALM: [number, number] = [1024, 1024];
/** palm.webp. The rib of a frond runs along the middle, stalk on the left. */
export const palmSheet = {
  frond: cut(PALM, 0, 0, 1024, 384),
  dead: cut(PALM, 0, 384, 1024, 256),
  bark: cut(PALM, 0, 640, 512, 384, [1, 1], 0.5),
  husk: cut(PALM, 512, 640, 256, 384, [1, 1], 4),
  nut: cut(PALM, 768, 640, 256, 384, [1, 1], 4),
};

const JUNGLE: [number, number] = [2048, 1024];
/** jungle.webp */
export const jungleSheet = {
  wall: cut(JUNGLE, 0, 0, 1024, 512, [1, 1], 0.5),
  tree: cut(JUNGLE, 1024, 0, 512, 512),
  shrub: cut(JUNGLE, 1536, 0, 512, 508),
  banana: cut(JUNGLE, 0, 512, 640, 192),
  fern: cut(JUNGLE, 0, 704, 640, 192),
  blade: cut(JUNGLE, 0, 896, 640, 64),
  stalk: cut(JUNGLE, 0, 960, 640, 64, [1, 1], 4),
  ear: cut(JUNGLE, 640, 512, 384, 384),
  grassA: cut(JUNGLE, 1024, 512, 320, 384, [1, 1], 2.5),
  grassB: cut(JUNGLE, 1344, 512, 320, 384, [1, 1], 2.5),
  creeper: cut(JUNGLE, 1664, 512, 384, 384),
};
