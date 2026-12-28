import * as THREE from 'three';
import type { Rider } from '../player/rider';
import { tuning } from '../tuning';
import type { Sea } from '../wave/sea';
import { bodies, Bodies, Person } from './bodies';
import { makeBoards } from './boards';
import { palette } from './palette';
import { Puppet } from './puppet';
import { makeCup } from './shacks';

const STRAW = new THREE.Vector3(0.238, 1.22, 0.03); // where the straw of a cup one metre tall ends, see makeCup
const FACE = new THREE.Vector3(0, 0, 1); // the way a flat circle faces

/** You, on your orange board with the cream stripe. How you move is in puppet.ts. */
export class Surfer {
  readonly group = new THREE.Group();
  /** Dark spot under an airborne surfer, showing where you will land. */
  readonly shadow = landingSpot();
  private puppet: Puppet;
  private person = new Person(bodies.you);
  private body = new Bodies([this.person], [bodies.you], 1, true);
  private board = makeBoards([{ design: 0, first: palette.board, second: palette.boardStripe }]);
  private cup = new THREE.Mesh(makeCup(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  private mouth = new THREE.Vector3();
  private palm = new THREE.Vector3();
  private straw = new THREE.Vector3();

  constructor(
    private sea: Sea,
    private player: Rider,
  ) {
    this.puppet = new Puppet(sea, player, bodies.you);
    this.cup.castShadow = true;
    this.group.add(this.body.group, this.board, this.cup);
  }

  update(dt: number, camera: THREE.Camera) {
    const p = this.player;
    this.puppet.update(dt);
    // Everything is measured from you, to keep GPU numbers small.
    this.group.position.z = p.z;
    this.puppet.write(this.body.bones, 0);
    this.body.moved();
    this.body.bodiless.value = p.chess && p.chess.on > 0.5 ? 1 : 0; // at the chess board you look through your own eyes
    this.person.place.copy(this.puppet.spot);
    this.person.wet = this.puppet.wet;
    this.body.update(camera, this.group.position);
    this.board.setMatrixAt(0, this.puppet.boardWorld);
    this.board.instanceMatrix.needsUpdate = true;
    this.shadow.visible = p.airborne;
    if (this.shadow.visible) dropSpot(this.shadow, p, this.sea);
    this.cup.visible = !!p.drinking;
    if (this.cup.visible) this.holdCup();
  }

  /** The middle of your right hand, in the scene. */
  rightPalm(out: THREE.Vector3) {
    this.puppet.skeleton.palm(out, 1).applyMatrix4(this.puppet.world);
    out.z += this.player.z;
    return out;
  }

  /** In your hand, and once it is up, with the tip of the straw between your lips. */
  private holdCup() {
    const { skeleton, world } = this.puppet;
    const { cup, player: p, straw } = this;
    const size = 0.25 * tuning.people.size;
    // The straw leans towards +X, so that side goes to the face. The top leans in as well, to keep the cream off your nose.
    cup.rotation.set(0, Math.PI / 2 - p.heading, -0.24, 'YXZ');
    cup.scale.setScalar(size);
    skeleton.palm(this.palm, 0);
    this.palm.applyMatrix4(world);
    this.palm.y -= 0.3 * size;
    skeleton.mouth(this.mouth);
    this.mouth.applyMatrix4(world).sub(straw.copy(STRAW).multiplyScalar(size).applyQuaternion(cup.quaternion));
    cup.position.lerpVectors(this.palm, this.mouth, p.drinking ?? 0);
  }
}

const spotShape = new THREE.CircleGeometry(1.5, 24);

/** A soft dark spot. Real shadows fall where the sun wants, this one is always right below you. */
export function landingSpot() {
  const material = new THREE.MeshBasicMaterial({
    map: softCircle(), color: '#04384a', transparent: true, opacity: tuning.people.landingShadow, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
  });
  const spot = new THREE.Mesh(spotShape, material);
  spot.renderOrder = 2; // on top of the water
  return spot;
}

/** Lay it flat on the wave directly below. */
export function dropSpot(spot: THREE.Object3D, p: Rider, sea: Sea) {
  const { du, dz } = p.slope;
  spot.position.set(p.u, sea.surface(p.u, p.z) + 0.12, p.z);
  spot.quaternion.setFromUnitVectors(FACE, up.set(-du, 1, -dz).normalize());
}
const up = new THREE.Vector3();

function softCircle() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  const fade = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(0.55, 'rgba(255,255,255,0.75)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = fade;
  c.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}
