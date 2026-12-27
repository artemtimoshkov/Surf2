import * as THREE from 'three';
import { hash, lerp, smoothstep } from '../utils/math';
import { palette } from './palette';
import { shape, weld } from './shapes';

/** Mountains, by compass angle from "straight down the line": positive is towards the beach. */
const MOUNTAINS = [
  { angle: 22, distance: 1000, radius: 400, height: 285, ridges: 17, haze: 0.12 },
  { angle: 45, distance: 1050, radius: 420, height: 200, ridges: 15, haze: 0.26 },
  { angle: 68, distance: 950, radius: 420, height: 235, ridges: 19, haze: 0.2 },
  { angle: 4, distance: 1150, radius: 330, height: 105, ridges: 13, haze: 0.4 },
  { angle: -47, distance: 1150, radius: 120, height: 92, ridges: 9, haze: 0.3 }, // a little island out to sea
];

/** Clouds, placed the same way: [angle, height, size]. */
const CLOUDS = [
  [-62, 330, 1.1], [-30, 250, 0.8], [-8, 390, 1.3], [12, 470, 0.9], [38, 400, 1.2], [70, 330, 1], [-95, 300, 1.2], [105, 380, 1.1],
];
const CLOUD_DISTANCE = 1250;

/** The mountains and the clouds: so far away that they simply travel with the camera. */
export class Mountains {
  readonly group = new THREE.Group();

  constructor() {
    for (const m of MOUNTAINS) {
      const mesh = makeMountain(m.radius, m.height, m.ridges, m.haze);
      const a = (m.angle * Math.PI) / 180;
      mesh.position.set(Math.sin(a) * m.distance, -2, Math.cos(a) * m.distance);
      this.group.add(mesh);
    }
    this.group.add(makeClouds());
  }

  /** The camera's place in the un-mirrored world. */
  update(x: number, z: number) {
    this.group.position.set(x, 0, z);
  }
}

/** Steep, green and fluted, like the cliffs of Oahu: a cone with gullies cut down its sides. */
function makeMountain(radius: number, height: number, ridges: number, haze: number) {
  const RINGS = 12;
  const SPOKES = ridges * 4;
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  for (let r = 0; r <= RINGS; r++) {
    const out = r / RINGS; // 0 summit, 1 foot
    for (let s = 0; s <= SPOKES; s++) {
      const id = s % SPOKES; // the last spoke is the first one again
      const a = (id / SPOKES) * Math.PI * 2;
      const ridge = 1 - Math.abs(((id % 4) - 2) / 2); // 0 in the gully, 1 on the ridge line
      const wobble = 0.8 + 0.4 * hash(Math.floor(id / 4) * 9.1 + ridges);
      // A jagged crater rim for a summit, sheer cliffs under it, then a gentle apron.
      const rim = 0.8 + 0.2 * Math.sin(a * 2 + ridges) + 0.12 * (wobble - 1) * 5 * (1 - out);
      const cliff = Math.pow(1 - out, 1.5) * lerp(rim, 1, out);
      const cut = (ridge - 0.5) * 0.24 * wobble * Math.sin(Math.PI * Math.min(1, out * 1.25));
      const y = height * Math.max(0, cliff + cut + (hash(id * 3.3 + r * 17) - 0.5) * 0.035 * (1 - out));
      const reach = radius * lerp(0.16, 1, out) * lerp(0.86, 1.1, wobble - 0.3);
      positions.push(Math.sin(a) * reach * 1.25, y, Math.cos(a) * reach);
      // Lush on the ridges, dark in the gullies, bare rock at the top, haze at the foot.
      c.lerpColors(palette.jungleDark, palette.jungle, 0.25 + ridge * 0.75);
      c.lerp(palette.rock, smoothstep(0.62, 0.95, y / height) * 0.55);
      c.lerp(palette.skyHorizon, haze + 0.35 * (1 - smoothstep(0, 0.35, y / height)));
      colors.push(c.r, c.g, c.b);
    }
  }
  const row = SPOKES + 1;
  for (let r = 0; r < RINGS; r++) {
    for (let s = 0; s < SPOKES; s++) {
      const a = r * row + s;
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  return new THREE.Mesh(
    shape(positions, colors, index),
    // The haze is painted in, so the scene's own fog must leave it alone.
    new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false }),
  );
}

/** Fat, flat-bottomed puffs. All of them are one mesh. */
function makeClouds() {
  const parts: [THREE.BufferGeometry, THREE.ColorRepresentation][] = [];
  CLOUDS.forEach(([angle, height, size], n) => {
    const a = (angle * Math.PI) / 180;
    for (let i = 0; i < 6; i++) {
      const along = (i - 2.5) * 30 * size;
      const r = (44 - Math.abs(i - 2.5) * 11) * size * lerp(0.8, 1.2, hash(n * 7 + i * 3.1));
      const puff = new THREE.IcosahedronGeometry(r, 1).scale(1.1, 1, 1);
      const pos = puff.attributes.position;
      for (let v = 0; v < pos.count; v++) pos.setY(v, Math.max(pos.getY(v), -r * 0.2));
      puff.translate(along, 0, 0).rotateY(a);
      parts.push([puff.translate(Math.sin(a) * CLOUD_DISTANCE, height, Math.cos(a) * CLOUD_DISTANCE), '#ffffff']);
    }
  });
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false, emissive: '#cfeef8', emissiveIntensity: 0.42 });
  return new THREE.Mesh(weld(parts), material);
}
