import * as THREE from 'three';

/**
 * The few files the game brings along: textures and people, all in `src/assets`.
 * `import url from '../assets/sand.webp'` gives you the address of one.
 */
const waiting: Promise<unknown>[] = [];
const loader = new THREE.TextureLoader();

interface TextureKind {
  /** Colours are stored differently from measurements such as bumps and roughness. */
  colour?: boolean;
  /** Does it carry on past its edges? */
  repeat?: boolean;
}

/** A texture you can use straight away. It fills in as soon as the file is here. */
export function texture(url: string, { colour = false, repeat = true }: TextureKind = {}) {
  let done: (value?: unknown) => void;
  waiting.push(new Promise((resolve) => (done = resolve)));
  const map = loader.load(url, () => done(), undefined, () => done()); // a missing file must not stop the game
  map.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}

/** Resolves once every texture asked for so far is here. */
export const allLoaded = () => Promise.all(waiting);
