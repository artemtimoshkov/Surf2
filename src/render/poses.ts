import { Pose, type PoseName } from './skeleton';

/** How people sit, lie and stand on the beach. In body metres, facing +Z, left is +X, feet on y = 0. */

/** A pose as plain numbers: only the parts that differ from standing at ease. */
export type Places = Partial<Record<PoseName, [number, number, number]>>;

/** Standing at ease, facing +Z. The other poses say only what is different. */
export const AT_EASE: Required<Places> = {
  hip: [0.02, 0.925, 0], chest: [0, 1.40, -0.01], belly: [0.05, 0, 1], breast: [0, 0, 1], gaze: [0, 0, 1], crown: [0, 1, 0],
  handL: [0.33, 0.92, 0.06], handR: [-0.32, 0.91, 0.08], elbowL: [0.5, 0, -1], elbowR: [-0.5, 0, -1],
  footL: [0.16, 0, 0.06], footR: [-0.12, 0, -0.04], kneeL: [0.25, 0, 1], kneeR: [-0.15, 0, 1],
  toeL: [0.35, 0, 1], toeR: [-0.2, 0, 1], soleL: [0, 1, 0], soleR: [0, 1, 0], pointL: [0, 0, 0], pointR: [0, 0, 0], palmL: [0, 0, 0], palmR: [0, 0, 0], loose: [0.15, 0.15, 0.03],
};

const LYING: Places = {
  hip: [0, 0.15, 0], chest: [0, 0.19, -0.47], belly: [0, 1, 0], breast: [0, 1, 0.1], gaze: [0.05, 1, 0.45], crown: [0, 0.35, -1],
  footL: [0.08, 0.09, 0.86], footR: [-0.07, 0.035, 0.44], toeL: [0.25, 0.9, 0.35], toeR: [0, 0, 1], soleL: [0, 0.3, -1], soleR: [0, 1, 0],
  kneeL: [0.1, 1, 0], kneeR: [0.12, 1, 0.2],
};

export const POSES = {
  /** On your back, hands behind the head, one knee up. */
  sunning: {
    ...LYING, handL: [0.13, 0.19, -0.74], handR: [-0.13, 0.19, -0.74], elbowL: [1, 0.25, -0.2], elbowR: [-1, 0.25, -0.2], pointL: [-1, -0.2, -0.3], pointR: [1, -0.2, -0.3], loose: [0.2, 0.2, 0.05],
  },
  /** On your back, arms wide. */
  dozing: {
    ...LYING, handL: [0.42, 0.07, -0.08], handR: [-0.38, 0.09, 0.0], elbowL: [1, 0.3, 0], elbowR: [-1, 0.3, 0], gaze: [-0.35, 1, 0.3],
    footR: [-0.09, 0.09, 0.86], toeR: [-0.3, 0.9, 0.35], soleR: [0, 0.3, -1], loose: [0.25, 0.25, 0],
  },
  /** Leaning back on both hands, looking at the waves. */
  leaning: {
    hip: [0, 0.12, 0], chest: [0.01, 0.55, -0.17], belly: [0, 0.2, 1], breast: [0.05, 0.3, 1], gaze: [0.1, -0.02, 1], crown: [0, 1, -0.05],
    handL: [0.30, 0.045, -0.40], handR: [-0.29, 0.045, -0.42], elbowL: [0.4, 0, -1], elbowR: [-0.4, 0, -1], pointL: [0.5, -0.25, -0.8], pointR: [-0.5, -0.25, -0.8],
    footL: [0.09, 0, 0.66], footR: [-0.08, 0, 0.52], kneeL: [0, 1, 0.2], kneeR: [0.05, 1, 0.2], toeL: [0.2, 0.15, 1], toeR: [-0.15, 0, 1], soleL: [0, 1, -0.15], loose: [0, 0, 0.12],
  },
  /** Legs stretched out, ankles crossed, face to the sun. */
  basking: {
    hip: [0, 0.12, 0], chest: [0.01, 0.53, -0.22], belly: [0, 0.3, 1], breast: [0.04, 0.45, 1], gaze: [0.12, 0.5, 1], crown: [-0.05, 1, -0.45],
    handL: [0.29, 0.045, -0.47], handR: [-0.30, 0.045, -0.45], elbowL: [0.4, 0, -1], elbowR: [-0.4, 0, -1], pointL: [0.5, -0.25, -0.8], pointR: [-0.5, -0.25, -0.8],
    footL: [0.0, 0.14, 0.84], footR: [0.02, 0.05, 0.83], kneeL: [0.1, 1, 0], kneeR: [-0.1, 1, 0], toeL: [0.12, 0.95, 0.3], toeR: [-0.12, 0.95, 0.3], soleL: [0, 0.25, -1], soleR: [0, 0.25, -1], loose: [0, 0, 0.02],
  },
  /** Arms round the knees. */
  watching: {
    hip: [0, 0.12, 0], chest: [0, 0.575, 0.06], belly: [0, 0, 1], breast: [0, -0.1, 1], gaze: [-0.15, 0, 1], crown: [0, 1, 0.1],
    handL: [-0.02, 0.37, 0.52], handR: [0.05, 0.33, 0.50], elbowL: [1, -0.4, 0], elbowR: [-1, -0.4, 0], pointL: [-1, -0.1, -0.1], pointR: [1, 0, -0.1],
    footL: [0.12, 0, 0.47], footR: [-0.12, 0, 0.51], kneeL: [0.1, 1, 0], kneeR: [-0.1, 1, 0], loose: [0.4, 0.4, 0.3],
  },
  /** Behind the counter: what will it be? */
  serving: {
    hip: [0, 0.92, -0.02], chest: [0, 1.38, 0.05], gaze: [0.05, -0.03, 1], crown: [0.07, 1, 0.02],
    handL: [0.34, 1.0, 0.36], handR: [-0.24, 1.27, 0.36], elbowL: [1, -0.4, -0.5], elbowR: [-0.7, -1, -0.4], pointL: [0, -0.3, 1], pointR: [-0.2, 0.8, 0.3], loose: [0.1, 0.05, 0.05],
  },
} satisfies Record<string, Places>;
export type PoseKind = keyof typeof POSES;
export const KINDS = Object.keys(POSES) as PoseKind[];

/** Copy a pose into `out`. */
export function strikePose(out: Pose, places: Places) {
  const all: Required<Places> = { ...AT_EASE, ...places };
  for (const part of Object.keys(out.at) as PoseName[]) out.at[part].set(...all[part]);
  return out;
}
