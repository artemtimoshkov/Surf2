export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 0 below `a`, 1 above `b`, smooth S-curve between. Requires a < b. */
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / Math.max(1e-6, b - a), 0, 1); // never divide by zero
  return t * t * (3 - 2 * t);
};

/**
 * Frame-rate independent "move towards": how much of the gap to close this
 * frame. `rate` is roughly "how many times per second we close most of it".
 * Use as: value = lerp(value, target, damp(rate, dt)).
 */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Cheap repeatable pseudo-random number in 0..1 for an integer seed. */
export const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};
