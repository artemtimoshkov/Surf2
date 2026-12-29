import * as THREE from 'three';

/**
 * The few files the game brings along: textures and people, all in `src/assets`.
 * `import url from '../assets/sand.webp'` gives you the address of one.
 */
const waiting: Promise<unknown>[] = [];

const AT_ONCE = 10; // more than this at the same time and some servers say no
const TRIES = 8;
const PATIENCE = 6; // failed tries until the game starts without a picture. It still fills in later
const lines = Array.from({ length: AT_ONCE }, () => Promise.resolve() as Promise<unknown>);
let next = 0;

/**
 * Fetch a file, and do not give up at the first hiccup: wait a moment and try again, a little longer every time.
 * Without this, one lost picture leaves whatever wears it black.
 */
async function insist<T>(get: () => Promise<T>, onFail = (_tries: number) => {}): Promise<T> {
  for (let tries = 1; ; tries++) {
    // Join the queue: everybody waits for the one before them in their line.
    const line = next++ % AT_ONCE;
    const mine = lines[line].then(get);
    lines[line] = mine.catch(() => {});
    try {
      return await mine;
    } catch (problem) {
      onFail(tries);
      if (tries === TRIES) throw problem;
      await new Promise((resolve) => setTimeout(resolve, 250 * 1.7 ** tries * (0.7 + 0.6 * Math.random())));
    }
  }
}

/** A file full of numbers. */
export const numbers = <T>(url: string) => insist(async () => {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  return (await answer.json()) as T;
});

const pictures = new THREE.ImageLoader();
/** What you see of a picture that is late: plain sand, or halfway between all measurements. Never black. */
function blank(colour: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const paint = canvas.getContext('2d')!;
  paint.fillStyle = colour ? '#cdb58c' : '#808080';
  paint.fillRect(0, 0, 1, 1);
  return canvas;
}

interface TextureKind {
  /** Colours are stored differently from measurements such as bumps and roughness. */
  colour?: boolean;
  /** Does it carry on past its edges? */
  repeat?: boolean;
}

/** A texture you can use straight away. It fills in as soon as the file is here. */
export function texture(url: string, { colour = false, repeat = true }: TextureKind = {}) {
  const map = new THREE.Texture();
  map.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  waiting.push(new Promise<void>((resolve) => {
    const show = (image: HTMLImageElement | HTMLCanvasElement) => {
      map.dispose(); // what is on the graphics chip has another size
      map.image = image;
      map.needsUpdate = true;
      resolve();
    };
    const late = (tries: number) => { if (tries === PATIENCE) show(blank(colour)); };
    insist(() => pictures.loadAsync(url), late).then(show, () => console.warn(`This picture never came: ${url}`));
  }));
  return map;
}

/** Resolves once every texture asked for so far is here, or is really late. */
export const allLoaded = () => Promise.all(waiting);
