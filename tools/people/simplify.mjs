// Fewer triangles, same shape. Reads one job from a binary file, writes the new list of corners.
// node simplify.mjs job.bin out.bin
// Job: [corners, floats per corner, numbers in the list, wanted numbers, 1 = keep the rim, 2 = may cross seams] as uint32, one float for
// the largest error, then the corners (x, y, z, attributes...) as float32, attribute weights as float32, a uint8 "never move" per corner
// (padded to 4), and the list as uint32.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

const file = readFileSync(process.argv[2]);
const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
const [corners, stride, count, wanted, rules] = new Uint32Array(bytes, 0, 5);
const [error] = new Float32Array(bytes, 20, 1);
let at = 24;
const take = (Type, length) => {
  const list = new Type(bytes, at, length);
  at += Math.ceil(list.byteLength / 4) * 4;
  return list;
};
const all = take(Float32Array, corners * stride);
const weights = take(Float32Array, stride - 3);
const locked = take(Uint8Array, corners);
const list = take(Uint32Array, count);
const attributes = new Float32Array(corners * (stride - 3));
for (let i = 0; i < corners; i++) attributes.set(all.subarray(i * stride + 3, (i + 1) * stride), i * (stride - 3));

await MeshoptSimplifier.ready;
const flags = ['Prune', ...(rules & 1 ? ['LockBorder'] : []), ...(rules & 2 ? ['Permissive'] : [])];
const [result] = MeshoptSimplifier.simplifyWithAttributes(list, all, stride, attributes, stride - 3, [...weights], locked, wanted, error, flags);
writeFileSync(process.argv[3], result);
