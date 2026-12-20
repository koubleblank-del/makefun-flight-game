// Sky Courier: Azure Isles — shared constants and small math helpers.
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const wrapAngle = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
export const headingDeg = (h) => ((h * 180 / Math.PI) % 360 + 360) % 360;
export const fmt3 = (n) => String(Math.round(n)).padStart(3, '0');

// Deterministic hash -> [0,1). Used for terrain patches, trees, sparkle.
export function hash2(x, y) {
  let n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
// Small seeded RNG for world dressing (same island every run).
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
export function mixRgb(a, b, t) {
  return [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];
}
export const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export const RUNWAY = { x: 0, y: 0, length: 760, width: 48, heading: 0 }; // heading 0 = north
export const WORLD = { seaLevel: 0, ceiling: 950, bounds: 5200 };
