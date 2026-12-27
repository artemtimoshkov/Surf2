import * as THREE from 'three';
import type { SeaLife } from '../game/sealife';
import type { Sea } from '../wave/sea';
import { weld } from './shapes';

const nose = new THREE.Vector3();
const side = new THREE.Vector3();
const back = new THREE.Vector3();
const size = new THREE.Vector3(2, 2, 2);

/** Draws the animals. All of one kind share one instanced mesh, so the lot costs four draw calls. */
export class SeaLifeView {
  readonly group = new THREE.Group();
  private fish: THREE.InstancedMesh;
  private turtles: THREE.InstancedMesh;
  private flippers: THREE.InstancedMesh;
  private dolphins: THREE.InstancedMesh;
  private time = { value: 0 };
  private at = new THREE.Object3D();
  private limb = new THREE.Object3D();
  private aim = new THREE.Matrix4();

  constructor(
    private life: SeaLife,
    private sea: Sea,
  ) {
    this.fish = this.many(makeFish(), life.fish.length, new THREE.Vector3(0.16, 0, 0), 13);
    life.fish.forEach((f, i) => this.fish.setColorAt(i, new THREE.Color(f.shoal.kind.color)));
    this.turtles = this.many(makeTurtle(), life.turtles.length, new THREE.Vector3(), 0);
    this.flippers = this.many(makeFlipper(), life.turtles.length * 4, new THREE.Vector3(), 0);
    this.dolphins = this.many(makeDolphin(), life.pod.length, new THREE.Vector3(0, 0.13, 0), 7);
    this.at.rotation.order = this.limb.rotation.order = 'YXZ';
    this.at.add(this.limb);
  }

  private many(geometry: THREE.BufferGeometry, count: number, sway: THREE.Vector3, rate: number) {
    const mesh = new THREE.InstancedMesh(geometry, swims(sway, rate, this.time), count);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  /** `playing` is false behind the title screen. `submerged`: is the camera under water? From above you cannot see the fish. */
  update(time: number, originZ: number, playing: boolean, submerged: boolean) {
    const { life, sea, at } = this;
    this.time.value = time;
    this.group.position.z = originZ; // measured from the player, to keep GPU numbers small
    const x = sea.wave.x;
    this.fish.visible = playing && submerged;
    this.turtles.visible = this.flippers.visible = playing;
    this.dolphins.visible = playing && life.podWave !== null;

    if (this.fish.visible) {
      life.fish.forEach((f, i) => {
        at.position.set(f.x - x, f.y, f.z - originZ);
        const flat = Math.hypot(f.vx, f.vz);
        // Hanging nearly still, a fish keeps looking the way the shoal goes.
        const calm = Math.max(0, 0.3 - flat);
        at.rotation.set(-Math.atan2(f.vy, flat + 0.5) * 0.8, Math.atan2(f.vx - Math.sin(f.shoal.heading) * calm, f.vz + Math.cos(f.shoal.heading) * calm), 0);
        at.scale.setScalar(f.size);
        at.updateMatrix();
        this.fish.setMatrixAt(i, at.matrix);
      });
      this.fish.instanceMatrix.needsUpdate = true;
    }

    if (playing) {
      life.turtles.forEach((t, i) => {
        const stroke = Math.sin(time * 2.1 + i * 2);
        at.position.set(t.x - x, t.y, t.z - originZ);
        at.rotation.set(-t.up * 0.12 + stroke * 0.05, -t.heading, 0);
        at.scale.setScalar(1.15);
        at.updateMatrix();
        this.turtles.setMatrixAt(i, at.matrix);
        for (let k = 0; k < 4; k++) {
          const side = k % 2 ? 1 : -1;
          const front = k < 2;
          const { limb } = this;
          limb.position.set(side * 0.42, -0.02, front ? 0.42 : -0.5);
          // Front flippers beat like wings, the back ones steer.
          limb.rotation.set(0, side * (front ? 0.45 : 1.0), side * (front ? stroke * 0.65 : stroke * -0.15));
          limb.scale.set(side * (front ? 1 : 0.5), 1, front ? 1 : 0.7);
          limb.updateMatrix();
          this.flippers.setMatrixAt(i * 4 + k, limb.matrix.premultiply(at.matrix));
        }
      });
      this.turtles.instanceMatrix.needsUpdate = this.flippers.instanceMatrix.needsUpdate = true;
    }

    if (this.dolphins.visible) {
      life.pod.forEach((d, i) => {
        // Nose first, then the back as nearly upright as the nose allows.
        nose.copy(d.nose).normalize();
        side.crossVectors(back.copy(d.back), nose).normalize();
        back.crossVectors(nose, side);
        this.aim.makeBasis(side, back, nose).scale(size).setPosition(d.x - x, d.y, d.z - originZ);
        this.dolphins.setMatrixAt(i, this.aim);
      });
      this.dolphins.instanceMatrix.needsUpdate = true;
    }
  }
}

/**
 * A material that makes its animal swim: the further back towards the tail, the more it
 * swings. Fish swing sideways, dolphins up and down: that is `sway`.
 */
function swims(sway: THREE.Vector3, rate: number, time: { value: number }) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uSway: { value: sway }, uRate: { value: rate }, uSwimTime: time });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSway;\nuniform float uRate, uSwimTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float back = max(0.0, 0.4 - position.z);
        transformed += uSway * back * back * sin(uSwimTime * uRate + float(gl_InstanceID) * 1.7 + position.z * 2.5);`,
      );
  };
  return material;
}

// --- The animals. They all look along +Z.

const ball = (rx: number, ry: number, rz: number, x = 0, y = 0, z = 0, detail = 1) =>
  new THREE.IcosahedronGeometry(1, detail).scale(rx, ry, rz).translate(x, y, z);

/** A flat fin between three corners. */
function fin(...corners: [number, number, number][]) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
  return geometry;
}

/** One metre long and white: every shoal paints it in its own colour. */
function makeFish() {
  return weld([
    [ball(0.13, 0.27, 0.42), '#ffffff'],
    [ball(0.135, 0.2, 0.1, 0, 0.01, 0.16), '#8a8a94'], // the band behind its eyes
    [fin([0, 0, -0.32], [0, 0.3, -0.66], [0, -0.3, -0.66]), '#d0d0d8'],
    [fin([0, 0.2, 0.16], [0, 0.42, -0.14], [0, 0.17, -0.24]), '#d0d0d8'],
    [fin([0, -0.2, 0.08], [0, -0.36, -0.16], [0, -0.16, -0.22]), '#d0d0d8'],
    [ball(0.03, 0.05, 0.05, 0.1, 0.06, 0.29, 0), '#14141c'],
    [ball(0.03, 0.05, 0.05, -0.1, 0.06, 0.29, 0), '#14141c'],
  ]);
}

/** The pattern on a turtle's back: a row down the middle and some on either side. [x, z, size] */
const PLATES = [[0, 0.36, 0.13], [0, 0.02, 0.15], [0, -0.33, 0.13], [0.29, 0.2, 0.12], [-0.29, 0.2, 0.12], [0.29, -0.18, 0.12], [-0.29, -0.18, 0.12]];

/** One of them: a flat hexagon lying on the shell. */
function plate(x: number, z: number, r: number) {
  const y = 0.42 * Math.sqrt(Math.max(0, 1 - (x / 0.56) ** 2 - (z / 0.72) ** 2));
  const up = new THREE.Vector3(x / 0.56 ** 2, y / 0.42 ** 2, z / 0.72 ** 2).normalize();
  return new THREE.CylinderGeometry(r * 0.8, r, 0.06, 6)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up))
    .translate(x, y, z);
}

function makeTurtle() {
  const shell = new THREE.IcosahedronGeometry(1, 1).scale(0.56, 0.42, 0.72);
  const pos = shell.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, Math.max(-0.04, pos.getY(i))); // flat below
  return weld([
    [shell, '#8a6a2c'],
    ...PLATES.map(([x, z, r]): [THREE.BufferGeometry, string] => [plate(x, z, r), '#c09a45']),
    [new THREE.CylinderGeometry(0.62, 0.55, 0.1, 10).scale(1, 1, 1.28).translate(0, -0.04, 0), '#5f7f3a'],
    [ball(0.45, 0.12, 0.62, 0, -0.1, 0), '#f1e2a8'],
    [ball(0.19, 0.17, 0.25, 0, 0.06, 1.0), '#7fae52'],
    [ball(0.13, 0.12, 0.2, 0, 0.02, 0.78, 0), '#7fae52'],
    [ball(0.035, 0.05, 0.05, 0.15, 0.12, 1.08, 0), '#14141c'],
    [ball(0.035, 0.05, 0.05, -0.15, 0.12, 1.08, 0), '#14141c'],
  ]);
}

/** Sticks out along +X and sweeps back. */
function makeFlipper() {
  return weld([[ball(0.52, 0.055, 0.19, 0.46, 0, -0.06), '#7fae52']]);
}

function makeDolphin() {
  return weld([
    [ball(0.3, 0.33, 0.95, 0, 0, 0.1), '#86b4da'],
    [ball(0.24, 0.24, 0.8, 0, -0.12, 0.2), '#eef6fa'], // belly
    [ball(0.15, 0.17, 0.6, 0, 0.02, -0.85), '#86b4da'],
    [ball(0.22, 0.22, 0.3, 0, 0.03, 0.95), '#86b4da'],
    [ball(0.09, 0.07, 0.24, 0, -0.06, 1.28), '#9cc4e4'], // beak
    [fin([0, 0.28, 0.25], [0, 0.72, -0.25], [0, 0.25, -0.35]), '#5f90ba'],
    [fin([0, 0.02, -1.2], [0.52, 0.02, -1.66], [0, 0.02, -1.5]), '#5f90ba'],
    [fin([0, 0.02, -1.2], [-0.52, 0.02, -1.66], [0, 0.02, -1.5]), '#5f90ba'],
    [fin([0.22, -0.12, 0.55], [0.7, -0.35, 0.1], [0.24, -0.15, 0.2]), '#5f90ba'],
    [fin([-0.22, -0.12, 0.55], [-0.7, -0.35, 0.1], [-0.24, -0.15, 0.2]), '#5f90ba'],
    [ball(0.03, 0.045, 0.045, 0.2, 0.05, 1.02, 0), '#14141c'],
    [ball(0.03, 0.045, 0.045, -0.2, 0.05, 1.02, 0), '#14141c'],
  ]);
}
