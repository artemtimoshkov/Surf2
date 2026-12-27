import * as THREE from 'three';
import propsUrl from '../assets/beach/props.webp';
import propsBumpsUrl from '../assets/beach/props_bumps.jpg';
import type { Player } from '../player/player';
import { tuning } from '../tuning';
import { hash } from '../utils/math';
import { sunbathers, towers, umbrellas } from '../wave/beach';
import { groundAt } from '../wave/ground';
import { texture } from './assets';
import { beachMaterial, breeze } from './beachMaterial';
import type { Daylight } from './daylight';
import { makeBelongings, makeTower, makeUmbrella, UMBRELLA_COLORS } from './furniture';
import { castShadow } from './kit';
import { Jungle } from './jungle';
import { Palms } from './palms';
import { Sand } from './sand';
import { Shacks } from './shacks';
import { Contacts, Footprints, makeFlotsam } from './shoreBits';
import { propRow, ShoreRow } from './shoreRow';

const NEAR_UMBRELLAS = 12; // round the camera these have ribs and folds

/**
 * The coast: the beach and everything on it that is not a person. Where things stand is
 * decided in wave/beach.ts, how high the sand is in wave/ground.ts, because you can walk
 * about here.
 *
 * You surf for kilometres, so the coast has no ends. The sand simply travels with the
 * camera. Everything on it is pinned to the world, which is what makes the
 * shore slide by (see `ShoreRow`).
 */
export class Scenery {
  readonly group = new THREE.Group();
  private sand = new Sand();
  private jungle = new Jungle();
  private contacts = new Contacts();
  private footprints = new Footprints();
  private rows: ShoreRow[];
  private shacks: Shacks;

  constructor() {
    // One material for all that people built or brought: a single texture sheet, see atlas.ts.
    const props = beachMaterial({ map: texture(propsUrl, { colour: true, repeat: false }), bumps: texture(propsBumpsUrl, { repeat: false }), moves: 'cloth', glows: true });
    this.shacks = new Shacks(props);

    const tilt = (id: number, d: THREE.Object3D) => d.rotation.set((hash(id * 5.1) - 0.5) * 0.14, hash(id * 5.9) * 6.3, (hash(id * 8.3) - 0.5) * 0.2);
    const umbrella = (fine: boolean, count: number, notWithin = 0) =>
      propRow(makeUmbrella(fine), count, umbrellas, tilt, UMBRELLA_COLORS, props, { reach: 30, notWithin });
    const facingSea = (_: number, d: THREE.Object3D) => d.rotation.set(0, 0, 0);
    const near = umbrella(true, NEAR_UMBRELLAS);
    const tower = propRow(makeTower(true), 2, towers, facingSea, undefined, props, { reach: 30 });
    const farTower = propRow(makeTower(false), 4, towers, facingSea, undefined, props, { reach: 30, notWithin: towers.gap });
    const belongings = new ShoreRow(makeBelongings(), 14, umbrellas.gap, (id, d) => {
      // Next to some umbrellas, on the side where nobody lies.
      const { inland, z } = umbrellas.at(id);
      const here = hash(id * 3.9) < (sunbathers.at(id).scale ? 0.55 : 0.3) && inland < 36;
      const at = { x: inland - 0.5, z: z - 1.55 };
      d.position.set(at.x, groundAt(tuning.coast.shore + at.x, at.z) - 0.02, at.z - id * umbrellas.gap);
      d.rotation.set(0, (hash(id * 7.7) - 0.5) * 0.7, 0);
      d.scale.setScalar(here ? 1.25 : 0);
    }, UMBRELLA_COLORS, props, { reach: 30 });
    for (const { mesh } of [near, tower, belongings]) {
      castShadow(mesh);
      mesh.receiveShadow = true;
    }

    this.rows = [...new Palms().rows, near, umbrella(false, 56, (NEAR_UMBRELLAS / 2) * umbrellas.gap), tower, farTower, belongings, makeFlotsam()];
    this.group.add(
      this.sand.mesh, this.contacts.mesh, this.footprints.mesh, this.jungle.backdrop, this.shacks.group,
      ...[...this.rows, ...this.jungle.rows].map((r) => r.mesh),
    );
  }

  /** `eye` is where the camera is, `shore` is where the waterline is. */
  update(eye: THREE.Vector3, shore: number, time: number, sky: Daylight) {
    const { z } = eye;
    breeze.uWindTime.value = time;
    this.sand.update(shore, z);
    this.jungle.update(shore, z);
    this.contacts.update(shore, z);
    for (const row of this.rows) row.update(shore, z);
    this.shacks.update(shore, eye, time, sky);
  }

  /** Somebody walks here, and the sand remembers. */
  walk(dt: number, shore: number, player: Player, walking: boolean) {
    this.footprints.update(dt, shore, player, walking);
  }
}
