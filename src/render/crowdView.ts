import * as THREE from 'three';
import type { Crowd } from '../game/crowd';
import type { Sea } from '../wave/sea';
import { bodies, Bodies, Person, type Who } from './bodies';
import { makeBoards, type Paint } from './boards';
import { Puppet } from './puppet';
import { dropSpot, landingSpot } from './surfer';

const SIGHT = 340; // metres along the coast. Further away is lost in the haze

const SURFERS: Who[] = ['kai', 'maya', 'finn', 'lani', 'ravi', 'rosa', 'sam', 'otto'];
const list = (...colors: string[]) => colors.map((c) => new THREE.Color(c));
const SUITS = list('#e8502e', '#1f8fb0', '#f0b429', '#7a4fd0', '#2f9e6b', '#e2407a', '#f4ead6', '#1c5fb4', '#c8324f', '#59b7a5');
const SHORTS = list('#c9543c', '#2b4a6b', '#e0a52e', '#2f8f6b', '#7d4a8f');
const BOARDS = list('#f7efdc', '#ffcf33', '#ff8fb8', '#8fdccf', '#f4f4f0', '#a9cf57', '#b9a0ee', '#5fb4e8');
const TRIMS = list('#d8432e', '#1d4d6b', '#fff6dc', '#ff8a2e', '#2c2f3a', '#e8348b');

/**
 * Draws the other surfers. Each one is a `Puppet`, with all the same moves as you. Everybody with the same body
 * is drawn in one go (see bodies.ts), and so are all the boards, so two dozen people cost no more than a few.
 */
export class CrowdView {
  readonly group = new THREE.Group();
  private puppets: Puppet[];
  private people: Person[];
  private bodies: Bodies;
  private boards: THREE.InstancedMesh;
  private spots: THREE.InstancedMesh;
  private spot = new THREE.Object3D();
  private place = new THREE.Matrix4();
  private hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(
    private crowd: Crowd,
    private sea: Sea,
  ) {
    const who = crowd.buddies.map((_, i) => bodies[SURFERS[i % SURFERS.length]]);
    this.people = who.map((body, i) => new Person(body, [pick(SUITS, i, 3), pick(SHORTS, i, 2)]));
    this.people.forEach((p, i) => {
      p.row = i;
      p.phase = i * 2.4;
    });
    this.puppets = crowd.buddies.map((b, i) => new Puppet(sea, b, who[i], i));
    this.bodies = new Bodies(this.people, SURFERS.map((name) => bodies[name]));
    this.boards = makeBoards(crowd.buddies.map((_, i): Paint => ({ design: (i * 2 + Math.floor(i / 8)) % 3, first: pick(BOARDS, i, 3), second: pick(TRIMS, i, 1) })));
    const spot = landingSpot();
    this.spots = new THREE.InstancedMesh(spot.geometry, spot.material, this.puppets.length);
    this.spots.renderOrder = spot.renderOrder;
    this.spots.frustumCulled = false;
    this.group.add(this.bodies.group, this.boards, this.spots);
  }

  update(dt: number, playerZ: number, camera: THREE.Camera) {
    // Measured from the player, to keep GPU numbers small.
    this.group.position.z = playerZ;
    let landing = false;
    this.puppets.forEach((puppet, i) => {
      const b = this.crowd.buddies[i];
      const person = this.people[i];
      person.visible = Math.abs(b.z - playerZ) < SIGHT;
      let shadow = this.hidden;
      if (person.visible) {
        b.settle();
        puppet.update(dt);
        this.place.makeTranslation(0, 0, b.z - playerZ);
        puppet.write(this.bodies.bones, this.bodies.offset(i));
        person.place.copy(puppet.spot);
        person.place.z += b.z - playerZ;
        person.wet = puppet.wet;
        this.boards.setMatrixAt(i, this.place.multiply(puppet.boardWorld));
        if (b.airborne) {
          landing = true;
          dropSpot(this.spot, b, this.sea);
          this.spot.position.z -= playerZ;
          this.spot.updateMatrix();
          shadow = this.spot.matrix;
        }
      } else this.boards.setMatrixAt(i, this.hidden);
      this.spots.setMatrixAt(i, shadow);
    });
    this.boards.instanceMatrix.needsUpdate = true;
    this.spots.visible = landing;
    if (landing) this.spots.instanceMatrix.needsUpdate = true;
    this.bodies.moved();
    this.bodies.update(camera, this.group.position);
  }
}

/** Walk through the lists at different paces, so no two neighbours match. */
const pick = (colors: THREE.Color[], i: number, step: number) => colors[(i * step + Math.floor(i / colors.length)) % colors.length];
