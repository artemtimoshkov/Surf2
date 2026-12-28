import * as THREE from 'three';
import { FLOW, poseAt, type YogaClass } from '../game/yoga';
import { BeachLife } from '../game/beachLife';
import { tuning } from '../tuning';
import { damp, hash, lerp, smoothstep } from '../utils/math';
import { STUDENTS, TEACHER, YOUR_MAT } from '../wave/beach';
import { Walker } from './beachgoers';
import { bodies, type Bodies, type Person, type Who } from './bodies';
import { HairSpring } from './hair';
import { slopeAt } from './shapes';
import { Pose, Skeleton } from './skeleton';
import { Yogi } from './yogi';

/** The teacher, then the students, mat by mat. All with their hair tied up. */
export const CLASS: Who[] = ['asha', 'maya', 'nora', 'luna', 'rosa', 'lani', 'iris'];
const MATS = ['#8a63c9', '#2f9e8f', '#e2608f', '#3d7fc4', '#e9a13a', '#5aa84f', '#d9574a', '#f0c94a'].map((c) => new THREE.Color(c)); // the last one is yours
const PLACES = [TEACHER, ...STUDENTS, YOUR_MAT];
const TOWARDS_SEA = -Math.PI / 2;
const MAT = 0.02; // metres, how thick

interface Member { person: Person; yogi: Yogi; skeleton: Skeleton; hair: HairSpring; since: number; lag: number; steady: number }

/** What the yoga class looks like: seven people and eight mats. What they do is decided in game/yoga.ts. */
export class YogaView {
  readonly mats = makeMats();
  private members: Member[];
  private walker: Walker; // for the teacher's walk
  private walking = 0; // 0 on her mat .. 1 on her way
  private shown = NaN; // the class for which the mats are laid out
  private strolling = new Pose();
  private upright = new THREE.Matrix4();
  private tmp = new THREE.Vector3();

  /** `join` puts somebody on the beach, with a row of bones of their own. */
  constructor(private yoga: YogaClass, join: (who: Who) => Person) {
    this.members = CLASS.map((who, i) => ({
      person: join(who), yogi: new Yogi(i), skeleton: new Skeleton(bodies[who].joints), hair: new HairSpring(), since: 0,
      lag: i ? lerp(tuning.yoga.lag[0], tuning.yoga.lag[1], hash(i * 5.3)) : 0,
      steady: 0.25 + 0.6 * hash(i * 9.1),
    }));
    this.walker = new Walker(yoga.teacher, bodies[CLASS[0]].joints, this.members[0].person.size);
  }

  /** `shore` is where the waterline is in the scene. */
  update(dt: number, shore: number, camera: THREE.Camera, all: Bodies) {
    const { yoga, members } = this;
    const { middle } = yoga;
    if (middle.z !== this.shown) this.layOut();
    const far = Math.hypot(shore + middle.x - camera.position.x, middle.z - camera.position.z);
    const { near } = tuning.people;
    const every = far < near * 2.5 ? 0 : far < near * 5 ? 1 / 30 : 1 / 10; // from far away nobody can tell
    members.forEach((m, i) => {
      m.since += dt;
      if (m.since < every || dt <= 0) return;
      this.move(m, i, m.since);
      m.skeleton.write(all.bones, all.offset(m.person.row), this.upright);
      m.since = 0;
    });
  }

  private move(m: Member, i: number, dt: number) {
    const { yoga } = this;
    const { person, yogi, skeleton } = m;
    const time = yoga.time - m.lag;
    // On one leg even they are not quite steady.
    const wobble = (FLOW.find((s) => s.pose === poseAt(time))?.hard ?? 0) ** 2 * (i ? 0.34 * (1 - m.steady) : 0.03);
    yogi.update(dt, poseAt(time), wobble * (Math.sin(time * 2.3 + i) + 0.6 * Math.sin(time * 5.9 + i * 2)));
    let { pose } = yogi;
    skeleton.blink = Math.max(yogi.dreaming, (time + i * 1.3) % tuning.people.blinkEvery < tuning.people.blinkTime ? 1 : 0);
    if (i === 0) {
      // The teacher gets up from her mat to walk round. Her eyes stay open: she has a class to look after.
      const { teacher } = yoga;
      const away = teacher.there() && !yoga.resting ? 0 : 1;
      this.walking = lerp(this.walking, away, damp(2.6, dt));
      this.walker.update(dt);
      pose = this.strolling.blend(pose, this.walker.pose, smoothstep(0, 1, this.walking));
      skeleton.blink = (time % tuning.people.blinkEvery) < tuning.people.blinkTime ? 1 : 0;
      person.place.set(teacher.x, BeachLife.ground(teacher.x, teacher.z) + MAT * (1 - this.walking), teacher.z);
      person.yaw = teacher.yaw;
      slopeAt(person.slope, tuning.coast.shore + teacher.x, teacher.z);
    }
    skeleton.solve(pose, 0);
    // The ends of the hair hang behind and below the head, so they swing when the head turns.
    m.hair.update(skeleton, this.tmp.set(0, -0.12, -0.16).applyQuaternion(skeleton.headTurn).add(skeleton.headPlace), dt);
  }

  /** Everybody to their mat, at the class that is nearest now. */
  private layOut() {
    const { middle } = this.yoga;
    this.shown = middle.z;
    const { size } = tuning.people;
    const slope = new THREE.Vector2();
    const matrix = new THREE.Matrix4();
    PLACES.forEach(([dx, dz], i) => {
      const x = middle.x + dx;
      const z = middle.z + dz;
      const ground = BeachLife.ground(x, z);
      const person = this.members[i]?.person;
      slopeAt(slope, tuning.coast.shore + x, z);
      if (person) {
        person.place.set(x, ground + MAT, z);
        person.yaw = i === 0 ? -TOWARDS_SEA : TOWARDS_SEA;
        person.slope.copy(slope);
      }
      // A mat lies on the sand however steep that is: every step sideways also goes up a little.
      matrix.makeBasis(this.tmp.set(size, slope.x * size, 0).clone(), THREE.Object3D.DEFAULT_UP, this.tmp.set(0, slope.y * size, size)).setPosition(x, ground + 0.012, z);
      this.mats.setMatrixAt(i, matrix);
      this.mats.setColorAt(i, MATS[i]);
    });
    this.mats.instanceMatrix.needsUpdate = true;
  }
}

/** Eight mats in one go, lying along X. Round corners, and a lighter field inside a darker edge. */
function makeMats() {
  const plate = (long: number, wide: number, y: number) => {
    const [x, z, r] = [long / 2, wide / 2, 0.05];
    const outline = new THREE.Shape();
    outline.absarc(x - r, z - r, r, 0, Math.PI / 2).absarc(r - x, z - r, r, Math.PI / 2, Math.PI);
    outline.absarc(r - x, r - z, r, Math.PI, Math.PI * 1.5).absarc(x - r, r - z, r, Math.PI * 1.5, Math.PI * 2);
    return new THREE.ExtrudeGeometry(outline, { depth: y, bevelEnabled: false, curveSegments: 3 }).rotateX(-Math.PI / 2);
  };
  const mesh = new THREE.InstancedMesh(twoTone(plate(2.1, 0.7, 0.01), plate(1.96, 0.58, 0.0125)), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), PLACES.length);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}

/** Two shapes in one, the first a bit darker. */
function twoTone(dark: THREE.BufferGeometry, light: THREE.BufferGeometry) {
  const shape = new THREE.BufferGeometry();
  for (const name of ['position', 'normal'] as const) {
    shape.setAttribute(name, new THREE.Float32BufferAttribute([...dark.attributes[name].array, ...light.attributes[name].array], 3));
  }
  const { count } = shape.attributes.position;
  const edge = dark.attributes.position.count;
  shape.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count * 3 }, (_, i) => (i < edge * 3 ? 0.62 : 1)), 3));
  return shape;
}
