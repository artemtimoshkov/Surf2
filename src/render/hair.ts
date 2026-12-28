import * as THREE from 'three';
import { tuning } from '../tuning';
import { clamp } from '../utils/math';
import type { Skeleton } from './skeleton';

const REACH = 0.25; // metres the hair can stay behind before it is swung out all the way

/** Loose hair is on a soft spring behind the head: it stays behind when you go, and swings on when you stop. */
export class HairSpring {
  private lag = new THREE.Vector3(); // how far the hair is behind the head, in head metres
  private rate = new THREE.Vector3();
  private was = new THREE.Vector3();
  private moved = new THREE.Vector3();
  private turn = new THREE.Quaternion();

  /** `now` is where the head is, in body metres. */
  update(skeleton: Skeleton, now: THREE.Vector3, dt: number) {
    const { hairSwing, hairSpring, hairDamping } = tuning.people;
    const step = Math.min(dt, 1 / 30);
    if (step <= 0) return;
    const { lag, rate, moved } = this;
    moved.copy(this.was).sub(now);
    this.was.copy(now);
    if (moved.lengthSq() < 4) lag.add(moved); // unless we were put somewhere else
    rate.addScaledVector(lag, -hairSpring * step).multiplyScalar(1 - Math.min(1, hairDamping * step));
    lag.addScaledVector(rate, step);
    const local = moved.copy(lag).applyQuaternion(this.turn.copy(skeleton.headTurn).invert());
    const tiltX = clamp(-local.z / REACH, -1, 1) * hairSwing;
    const tiltZ = clamp(local.x / REACH, -1, 1) * hairSwing;
    skeleton.hairTurn.set(tiltX / 2, 0, tiltZ / 2, 1).normalize();
  }
}
