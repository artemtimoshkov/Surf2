import * as THREE from 'three';
import type { Toy, ToyKind, Toys } from '../game/toys';
import { tuning } from '../tuning';
import { hash } from '../utils/math';
import type { Wave } from '../wave/wave';

const UP = new THREE.Vector3(0, 1, 0);
const UPSIDE_DOWN = new THREE.Quaternion(1, 0, 0, 0);
const MAKERS: Record<ToyKind, () => THREE.Group> = { buoy: makeBuoy, ball: makeBall, ring: makeRing, turtle: makeTurtle, surfer: makeStranger };

/** Draws whatever is in `Toys`. Models are kept and reused, so nothing is built mid-ride for long. */
export class ToyMeshes {
  readonly group = new THREE.Group();
  private inUse = new Map<Toy, THREE.Group>();
  private spare: Record<ToyKind, THREE.Group[]> = { buoy: [], ball: [], ring: [], turtle: [], surfer: [] };
  private slope = { du: 0, dz: 0 };
  private normal = new THREE.Vector3();
  private tilt = new THREE.Quaternion();
  private turn = new THREE.Quaternion();

  constructor(
    private wave: Wave,
    private toys: Toys,
  ) {}

  update(time: number) {
    for (const [toy, mesh] of this.inUse) {
      if (this.toys.list.includes(toy)) continue;
      mesh.visible = false;
      this.spare[toy.kind].push(mesh);
      this.inUse.delete(toy);
    }
    for (const toy of this.toys.list) {
      let mesh = this.inUse.get(toy);
      if (!mesh) {
        mesh = this.spare[toy.kind].pop() ?? this.build(toy.kind);
        mesh.visible = true;
        mesh.scale.setScalar(1);
        this.inUse.set(toy, mesh);
      }
      this.place(toy, mesh, time);
    }
  }

  private build(kind: ToyKind) {
    const mesh = MAKERS[kind]();
    this.group.add(mesh);
    return mesh;
  }

  private place(toy: Toy, mesh: THREE.Group, time: number) {
    const phase = time * 2.2 + toy.order * 2;
    const flying = toy.state === 'hit';

    if (toy.kind === 'ring') {
      mesh.position.set(toy.u, toy.y, toy.z);
      mesh.rotation.z = time * 1.5;
      // Jumped through: it bursts outwards and is gone.
      mesh.scale.setScalar(flying ? Math.max(0.001, (1 + toy.time * 5) * (toy.time < 0.25 ? 1 : 0)) : 1 + 0.05 * Math.sin(time * 6));
      return;
    }

    const bob = flying ? 0 : Math.sin(phase) * 0.12;
    mesh.position.set(toy.u, toy.y + bob, toy.z);
    if (flying) {
      mesh.rotation.set(toy.time * 9, toy.time * 5, toy.time * 7);
      this.wave.gradient(toy.u, toy.z, this.slope);
    } else {
      // Sit flat on the slope, then turn to face the right way.
      this.wave.gradient(toy.u, toy.z, this.slope);
      this.normal.set(-this.slope.du, 1, -this.slope.dz).normalize();
      if (toy.kind === 'buoy' || toy.kind === 'surfer') this.normal.lerp(UP, toy.kind === 'buoy' ? 0.7 : 0.4).normalize(); // buoys like to stand up
      this.tilt.setFromUnitVectors(UP, this.normal);
      const facing = toy.kind === 'turtle' ? Math.PI * 0.75 + Math.sin(time * 0.8) * 0.3 : toy.kind === 'ball' ? time : 0;
      mesh.quaternion.copy(this.tilt).multiply(this.turn.setFromAxisAngle(UP, facing));
      if (toy.kind === 'surfer' || toy.kind === 'buoy') mesh.rotateZ(Math.sin(phase * 1.7) * 0.14);
    }
    this.animate(toy, mesh, time);
  }

  private animate(toy: Toy, mesh: THREE.Group, time: number) {
    const part = (name: string) => mesh.getObjectByName(name);
    const flap = Math.sin(time * (toy.state === 'hit' ? 26 : 5)) * 0.5;
    if (toy.kind === 'turtle') {
      part('finL')!.rotation.z = flap;
      part('finR')!.rotation.z = -flap;
    }
    if (toy.kind === 'surfer') {
      const w = time * 9;
      part('armL')!.rotation.x = w;
      part('armR')!.rotation.x = w + Math.PI;
    }
    const marker = part('marker');
    if (marker) {
      marker.visible = toy.state === 'live' && !toy.passed;
      // Always straight above and pointing straight down, however steep the wave.
      const height = (toy.kind === 'surfer' ? 4.1 : 2.4) + Math.abs(Math.sin(time * 5)) * 0.4;
      this.turn.copy(mesh.quaternion).invert();
      marker.position.copy(UP).multiplyScalar(height).applyQuaternion(this.turn);
      marker.quaternion.copy(this.turn).multiply(UPSIDE_DOWN);
    }
  }
}

// ---------------------------------------------------------------- models

const mat = (color: THREE.ColorRepresentation, glow = 0) =>
  new THREE.MeshLambertMaterial({ color, flatShading: true, emissive: color, emissiveIntensity: glow });

function part(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, name = '') {
  const mesh = new THREE.Mesh(geometry, mat(color, 0.12));
  mesh.position.set(x, y, z);
  mesh.name = name;
  return mesh;
}

/** The red arrow over anything you must not hit. */
function marker() {
  const m = part(new THREE.ConeGeometry(0.5, 1, 4), '#ff2f4e', 0, 0, 0, 'marker');
  (m.material as THREE.MeshLambertMaterial).emissiveIntensity = 0.6;
  return m;
}

function makeBuoy() {
  const g = new THREE.Group();
  g.add(
    part(new THREE.CylinderGeometry(0.75, 0.9, 0.55, 9), '#ffffff', 0, 0.1),
    part(new THREE.CylinderGeometry(0.42, 0.72, 1.3, 9), '#ff3d2e', 0, 1),
    part(new THREE.CylinderGeometry(0.34, 0.42, 0.45, 9), '#ffffff', 0, 1.85),
    part(new THREE.IcosahedronGeometry(0.3, 0), '#ffd21f', 0, 2.3),
  );
  return g;
}

function makeBall() {
  const g = new THREE.Group();
  const colors = ['#ff5a36', '#ffffff', '#2f7fe0', '#ffffff', '#ffd21f', '#ffffff'];
  colors.forEach((c, i) => {
    const slice = (Math.PI * 2) / colors.length;
    g.add(part(new THREE.SphereGeometry(1.05, 3, 9, i * slice, slice), c, 0, 0.75));
  });
  return g;
}

function makeRing() {
  const g = new THREE.Group();
  const r = tuning.toys.ringRadius;
  g.add(part(new THREE.TorusGeometry(r, 0.24, 6, 20), '#ffd21f'));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.add(part(new THREE.IcosahedronGeometry(0.36, 0), '#e8348b', Math.cos(a) * r, Math.sin(a) * r));
  }
  for (const m of g.children) ((m as THREE.Mesh).material as THREE.MeshLambertMaterial).emissiveIntensity = 0.45;
  return g;
}

/** Faces +Z. */
function makeTurtle() {
  const g = new THREE.Group();
  const shell = part(new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), '#a8622b', 0, 0.12);
  shell.scale.set(0.95, 0.75, 1.15);
  const top = part(new THREE.IcosahedronGeometry(0.5, 0), '#d98e3c', 0, 0.68);
  top.scale.set(1.05, 0.55, 1.3);
  const skin = '#9be04a';
  g.add(
    shell, top,
    part(new THREE.CylinderGeometry(1.05, 1.05, 0.2, 9), '#f3dc9a', 0, 0.08),
    part(new THREE.IcosahedronGeometry(0.42, 1), skin, 0, 0.45, 1.45),
  );
  for (const x of [-0.2, 0.2]) {
    g.add(part(new THREE.IcosahedronGeometry(0.14, 0), '#ffffff', x, 0.68, 1.68), part(new THREE.IcosahedronGeometry(0.07, 0), '#1b1b26', x, 0.7, 1.8));
  }
  for (const side of [-1, 1]) {
    const fin = new THREE.Group();
    fin.name = side < 0 ? 'finL' : 'finR';
    fin.position.set(side * 0.8, 0.12, 0.6);
    const blade = part(new THREE.BoxGeometry(1.1, 0.12, 0.5), skin, side * 0.55, 0, -0.1);
    blade.rotation.y = side * 0.4;
    fin.add(blade);
    g.add(fin, part(new THREE.BoxGeometry(0.5, 0.1, 0.34), skin, side * 0.75, 0.08, -0.95));
  }
  g.add(marker());
  return g;
}

/** A holidaymaker in over their head, complete with rubber ring. Faces +Z. */
function makeStranger() {
  const g = new THREE.Group();
  const look = Math.random();
  const pick = (options: string[], n: number) => options[Math.floor(hash(look * 100 + n) * options.length)];
  const skin = pick(['#e9a873', '#a86a3d', '#f2c9a0', '#7a4a2b'], 1);
  const board = part(new THREE.CylinderGeometry(0.5, 0.5, 0.14, 12), pick(['#7a5cff', '#37c978', '#ff8ac2'], 2), 0, 0.12);
  board.scale.z = 3.4;
  const float = part(new THREE.TorusGeometry(0.52, 0.22, 6, 10), pick(['#ffd21f', '#ff8ac2'], 3), 0, 1.35);
  float.rotation.x = Math.PI / 2;
  g.add(
    board, float,
    part(new THREE.CylinderGeometry(0.14, 0.13, 0.9, 6), skin, 0, 0.6, 0.4),
    part(new THREE.CylinderGeometry(0.14, 0.13, 0.9, 6), skin, 0, 0.6, -0.4),
    part(new THREE.CylinderGeometry(0.38, 0.42, 0.45, 7), '#2f7fe0', 0, 1.1),
    part(new THREE.CylinderGeometry(0.36, 0.38, 0.8, 7), skin, 0, 1.7),
    part(new THREE.IcosahedronGeometry(0.42, 1), skin, 0, 2.45),
    part(new THREE.CylinderGeometry(0.75, 0.78, 0.08, 10), '#fff6dc', 0, 2.72), // sun hat
    part(new THREE.CylinderGeometry(0.36, 0.42, 0.35, 8), '#fff6dc', 0, 2.9),
  );
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'armL' : 'armR';
    arm.position.set(side * 0.45, 2, 0);
    const bone = part(new THREE.CylinderGeometry(0.1, 0.12, 0.9, 6), skin, side * 0.12, 0.45);
    bone.rotation.z = -side * 0.25;
    arm.add(bone);
    g.add(arm);
  }
  g.add(marker());
  return g;
}
