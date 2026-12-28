import type { YogaPose } from '../game/yoga';
import type { Places } from './poses';

/**
 * What every pose of the yoga class looks like. In body metres: facing +Z, left is +X, the mat is flat on y = 0
 * and runs along Z. Only what differs from standing at ease is written down.
 */

/** On both feet, legs nearly straight. If a leg is too short for that, the skeleton lets the hips down. */
const TALL: Places = { hip: [0, 0.95, 0], chest: [0, 1.43, 0], footL: [0.09, 0, 0], footR: [-0.09, 0, 0], toeL: [0.08, 0, 1], toeR: [-0.08, 0, 1], kneeL: [0.05, 0, 1], kneeR: [-0.05, 0, 1], loose: [0.05, 0.05, 0] };

/** Both palms on the mat, or level with it. */
const PALMS_DOWN: Places = { palmL: [0, -1, 0], palmR: [0, -1, 0] };
/** The palms look at each other. */
const PALMS_IN: Places = { palmL: [-1, 0, 0], palmR: [1, 0, 0] };

export const YOGA: Record<YogaPose, Places> = {
  /** Standing tall, hands together in front of the heart. Everything starts and ends here. */
  mountain: {
    ...TALL, ...PALMS_IN, handL: [0.03, 1.17, 0.2], handR: [-0.03, 1.17, 0.2], elbowL: [1, -0.35, -0.1], elbowR: [-1, -0.35, -0.1], pointL: [-0.03, 1, 0.12], pointR: [0.03, 1, 0.12],
  },

  /** Both arms up, a long line from the heels to the fingertips. */
  reach: {
    ...TALL, ...PALMS_IN, chest: [0, 1.43, -0.03], breast: [0, 0.12, 1], gaze: [0, 0.45, 1], crown: [0, 1, -0.3],
    handL: [0.15, 1.93, -0.02], handR: [-0.15, 1.93, -0.02], elbowL: [1, 0, 0.2], elbowR: [-1, 0, 0.2], pointL: [-0.05, 1, 0], pointR: [0.05, 1, 0],
  },

  /** Bent double, fingertips on the mat next to the feet. */
  fold: {
    ...TALL, hip: [0, 0.93, -0.11], chest: [0, 0.60, 0.20], belly: [0, -0.8, 0.5], breast: [0, -0.55, -0.85], gaze: [0, -0.35, -1], crown: [0, -1, 0.1],
    handL: [0.2, 0.185, 0.22], handR: [-0.2, 0.185, 0.22], elbowL: [0.8, 0.3, 0.4], elbowR: [-0.8, 0.3, 0.4], pointL: [0.05, -1, 0.15], pointR: [-0.05, -1, 0.15], palmL: [-0.5, 0, -1], palmR: [0.5, 0, -1],
    kneeL: [0.1, 0, 1], kneeR: [-0.1, 0, 1], loose: [0.05, 0.05, 0.55],
  },

  /** Warrior two: feet far apart along the mat, front knee bent, arms wide, eyes over the front hand. You face the side, so your left is behind you. */
  warrior: {
    ...PALMS_DOWN, hip: [0, 0.64, -0.04], chest: [0, 1.13, -0.04], belly: [1, 0, 0.12], breast: [1, 0, 0.05], gaze: [0.12, 0.03, 1], crown: [0, 1, 0],
    footL: [-0.03, 0, -0.72], footR: [0, 0, 0.46], toeL: [1, 0, 0.25], toeR: [0, 0, 1], kneeL: [1, 0.2, 0.1], kneeR: [0.06, 0.2, 1],
    handL: [0, 1.13, -0.74], handR: [0, 1.13, 0.66], elbowL: [-0.4, -1, 0], elbowR: [-0.4, -1, 0], pointL: [0, 0, -1], pointR: [0, 0, 1], loose: [0.03, 0.03, 0],
  },

  /** Downward dog: a mountain with the hips on top. */
  dog: {
    ...PALMS_DOWN, hip: [0, 0.815, -0.07], chest: [0, 0.43, 0.20], belly: [0, -0.75, -0.75], breast: [0, -0.75, -0.75], gaze: [0, -0.55, -0.9], crown: [0, -0.9, 0.5],
    handL: [0.2, 0.055, 0.585], handR: [-0.2, 0.055, 0.585], elbowL: [0.8, 0.1, -0.6], elbowR: [-0.8, 0.1, -0.6], pointL: [0.05, 0, 1], pointR: [-0.05, 0, 1],
    footL: [0.11, 0, -0.56], footR: [-0.11, 0, -0.56], toeL: [0.03, 0, 1], toeR: [-0.03, 0, 1], kneeL: [0.05, 0, 1], kneeR: [-0.05, 0, 1], loose: [0, 0, -0.06],
  },

  /** Tree: one foot against the other thigh, hands together over the head. */
  tree: {
    ...TALL, ...PALMS_IN, hip: [0.055, 0.95, 0], chest: [0.05, 1.43, 0], footL: [0.05, 0, 0], kneeL: [0.02, 0, 1],
    footR: [-0.05, 0.76, 0.04], toeR: [0.05, -1, 0.12], soleR: [-1, -0.05, 0], kneeR: [-1, 0.1, 0.28],
    handL: [0.075, 1.86, 0.02], handR: [0.015, 1.86, 0.02], elbowL: [1, 0, 0.05], elbowR: [-1, 0, 0.05], pointL: [-0.03, 1, 0], pointR: [0.03, 1, 0],
  },

  /** Cobra: on the belly, legs long, chest up. */
  cobra: {
    ...PALMS_DOWN, hip: [0, 0.172, -0.12], chest: [0, 0.49, 0.22], belly: [0, -1, 0.25], breast: [0, -0.35, 1], gaze: [0, 0.35, 1], crown: [0, 1, -0.35],
    handL: [0.23, 0.055, 0.27], handR: [-0.23, 0.055, 0.27], elbowL: [0.35, 0.1, -1], elbowR: [-0.35, 0.1, -1], pointL: [0.05, 0, 1], pointR: [-0.05, 0, 1],
    footL: [0.1, 0.125, -1.02], footR: [-0.1, 0.125, -1.02], toeL: [0, -0.12, -1], toeR: [0, -0.12, -1], soleL: [0, -1, 0.12], soleR: [0, -1, 0.12], kneeL: [0.2, -1, 0], kneeR: [-0.2, -1, 0], loose: [0, 0, -0.35],
  },

  /** Dancer: on one leg, the other foot held high behind, the free arm reaching out. */
  dancer: {
    hip: [0.05, 0.94, 0.0], chest: [0.04, 1.34, 0.26], belly: [0, -0.45, 1], breast: [0.08, -0.1, 1], gaze: [0, 0.12, 1], crown: [0, 1, 0.05],
    footL: [0.06, 0, 0.02], toeL: [0.06, 0, 1], kneeL: [0.03, 0, 1],
    footR: [-0.15, 1.28, -0.38], toeR: [0, 0.75, -0.65], soleR: [0, -0.65, -0.75], kneeR: [-0.15, -1, -0.25],
    handL: [0.13, 1.58, 0.72], elbowL: [0.6, -1, 0], pointL: [0, 0.35, 1], palmL: [0, -1, 0.35], handR: [-0.2, 1.22, -0.22], elbowR: [-0.7, 0.2, 0.3], pointR: [0.15, -0.1, -1], palmR: [1, 0, 0], loose: [0.03, 0.45, -0.18],
  },

  /** Legs crossed, hands on the knees, eyes shut. */
  lotus: {
    hip: [0, 0.1, -0.05], chest: [0, 0.585, -0.03], belly: [0, 0, 1], breast: [0, 0.03, 1], gaze: [0, 0, 1], crown: [0, 1, 0],
    footL: [-0.13, 0.055, 0.30], footR: [0.13, 0.055, 0.21], toeL: [-1, -0.05, 0.25], toeR: [1, -0.05, 0.25], soleL: [0.15, 0.75, -0.6], soleR: [-0.15, 0.75, -0.6], kneeL: [1, 0.15, 0.45], kneeR: [-1, 0.15, 0.45],
    handL: [0.33, 0.27, 0.24], handR: [-0.33, 0.27, 0.24], elbowL: [0.6, -0.2, -0.8], elbowR: [-0.6, -0.2, -0.8], pointL: [0.15, -0.05, 1], pointR: [-0.15, -0.05, 1], palmL: [0, 1, 0], palmR: [0, 1, 0], loose: [0.25, 0.25, 0.04],
  },

  /** Oops. On your bottom, both hands behind you. */
  fallen: {
    ...PALMS_DOWN, hip: [0.06, 0.13, -0.12], chest: [0.04, 0.54, -0.29], belly: [0, 0.2, 1], breast: [-0.08, 0.3, 1], gaze: [-0.1, 0.1, 1], crown: [0.12, 1, -0.05],
    handL: [0.28, 0.065, -0.40], handR: [-0.24, 0.065, -0.42], elbowL: [0.4, 0, -1], elbowR: [-0.4, 0, -1], pointL: [0.8, 0, -0.6], pointR: [-0.8, 0, -0.6],
    footL: [0.26, 0, 0.42], footR: [-0.2, 0.06, 0.62], kneeL: [0.35, 1, 0.2], kneeR: [-0.3, 1, 0.2], toeL: [0.4, 0.1, 1], toeR: [-0.35, 0.5, 1], soleR: [0, 1, -0.5], loose: [0, 0, 0.2],
  },
};

/** Half way: a lunge with both hands down, which leads from anywhere standing to anywhere on the mat. */
const LUNGE: Places = {
  ...YOGA.fold, ...PALMS_DOWN, hip: [0, 0.56, -0.12], chest: [0, 0.60, 0.36], belly: [0, -0.8, 0.6], breast: [0, -1, 0.15], gaze: [0, -0.6, 1], crown: [0, 0.35, 1],
  handL: [0.22, 0.055, 0.42], handR: [-0.22, 0.055, 0.42], pointL: [0.05, 0, 1], pointR: [-0.05, 0, 1],
  footL: [0.1, 0, 0.1], footR: [-0.1, 0.04, -0.45], toeR: [0, -0.35, 1], soleR: [0, 1, 0.35], loose: [0.05, 0.05, 0.2],
};
/** Half way: hips low, both hands reaching for the mat. */
const SQUAT: Places = {
  ...TALL, ...PALMS_DOWN, hip: [0, 0.42, -0.22], chest: [0, 0.80, 0.10], belly: [0, -0.35, 1], breast: [0, -0.3, 1], gaze: [0, -0.15, 1],
  handL: [0.25, 0.55, 0.42], handR: [-0.25, 0.55, 0.42], pointL: [0.05, -0.2, 1], pointR: [-0.05, -0.2, 1], kneeL: [0.35, 0.3, 1], kneeR: [-0.35, 0.3, 1], footL: [0.14, 0, 0.1], footR: [-0.14, 0, 0.1], loose: [0.1, 0.1, 0.15],
};

const STANDING = new Set<YogaPose>(['mountain', 'reach', 'warrior', 'tree', 'dancer']);
const ON_HANDS = new Set<YogaPose>(['dog', 'cobra']);
const SITTING = new Set<YogaPose>(['lotus', 'fallen']);

/** What to pass through on the way, if going straight there would look as if you had no bones. */
export function between(from: YogaPose, to: YogaPose): Places | null {
  const either = (set: Set<YogaPose>) => set.has(from) || set.has(to);
  if (either(ON_HANDS)) return either(STANDING) || either(SITTING) ? LUNGE : null;
  if (either(SITTING) && !(SITTING.has(from) && SITTING.has(to))) return SQUAT;
  return null;
}
