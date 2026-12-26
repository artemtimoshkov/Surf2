import * as THREE from 'three';

/** A geometry from plain lists of numbers. */
export function shape(positions: number[], colors: number[], index: number[]) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Glue simple shapes together into one geometry, each in its own colour. */
export function weld(parts: [THREE.BufferGeometry, THREE.ColorRepresentation][]) {
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  for (const [geometry, color] of parts) {
    const base = positions.length / 3;
    const c = new THREE.Color(color);
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      colors.push(c.r, c.g, c.b);
    }
    const idx = geometry.index;
    for (let i = 0; i < (idx ? idx.count : pos.count); i++) index.push(base + (idx ? idx.getX(i) : i));
  }
  return shape(positions, colors, index);
}
