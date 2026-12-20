// The Azure Isles: a deterministic heightfield island, runway, rings and dressing.
// Coordinates: x = east (m), y = south (m), altitude in metres. Heading 0 = north.
import { clamp, lerp, hash2, rng, RUNWAY } from './config.js';

const PEAKS = [
  // x, y, radiusX, radiusY, height
  [0, -1100, 2600, 3300, 128],      // main island body
  [-1950, -2450, 1150, 1300, 405],  // west snow peak
  [-950, -1800, 950, 1050, 205],    // west foothills
  [2050, -1750, 1250, 1450, 248],   // east hills
  [1500, -450, 850, 950, 118],      // lighthouse headland
  [-1650, -250, 900, 1000, 128],    // west bay hills
  [650, 2550, 1300, 1100, 138],     // south isle
  [-2100, 1500, 800, 800, 92],      // south-west islet
  [2600, 900, 750, 850, 86],        // east islet
  [-400, -3900, 1100, 800, 122],    // north isle
  [2300, -3400, 900, 800, 158],     // north-east isle
];

function rawHeight(x, y) {
  let h = -14;
  for (const [px, py, rx, ry, ph] of PEAKS) {
    const dx = (x - px) / rx, dy = (y - py) / ry;
    const d2 = dx * dx + dy * dy;
    if (d2 < 4) h += ph * Math.exp(-d2 * 1.65);
  }
  if (h > 2) { // ridged detail only above the shoreline
    const n = Math.sin(x * 0.0042 + Math.sin(y * 0.0031) * 2.1) *
              Math.cos(y * 0.0037 + Math.sin(x * 0.0026) * 1.7);
    const n2 = Math.sin(x * 0.016 + y * 0.011) * Math.cos(y * 0.013 - x * 0.007);
    h += n * Math.min(46, h * 0.22) + n2 * Math.min(9, h * 0.05);
  }
  return h;
}

// Flat apron around the runway and the little harbour village.
function flatten(x, y, h) {
  const rw = Math.max(Math.abs(x - RUNWAY.x) / 330, Math.abs(y - RUNWAY.y) / 860);
  if (rw < 1.6) h = lerp(14, h, clamp((rw - 0.55) / 1.05, 0, 1) ** 1.5);
  const vd = Math.hypot(x - 430, y - 560) / 330;
  if (vd < 1.4) h = lerp(16, h, clamp((vd - 0.45) / 0.95, 0, 1));
  return h;
}

export function terrainHeight(x, y) { return flatten(x, y, rawHeight(x, y)); }

export function onRunway(x, y, margin = 0) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.width / 2 + margin &&
         Math.abs(y - RUNWAY.y) <= RUNWAY.length / 2 + margin;
}

// Mission rings: position, altitude, radius, and the heading you fly through on.
export const RINGS = [
  { x: 0,    y: -1450, alt: 228, r: 62, heading: 0 },
  { x: 760,  y: -2350, alt: 275, r: 62, heading: 0.9 },
  { x: 1620, y: -1950, alt: 335, r: 66, heading: 1.9 },
  { x: 1980, y: -760,  alt: 245, r: 62, heading: 2.9 },
  { x: 1180, y: 330,   alt: 205, r: 62, heading: -2.5 },
  { x: 120,  y: 1080,  alt: 165, r: 66, heading: -1.4 },
];

// --- World dressing, generated once from a fixed seed -----------------------
const rand = rng(20261220);
export const TREES = [];
for (let i = 0; i < 2600 && TREES.length < 850; i++) {
  const x = (rand() - 0.5) * 7600, y = (rand() - 0.5) * 8200 - 600;
  const h = terrainHeight(x, y);
  if (h < 9 || h > 175 || onRunway(x, y, 90)) continue;
  if (Math.hypot(x - 430, y - 560) < 260) continue;
  TREES.push({ x, y, h, s: 0.75 + rand() * 0.9, tone: rand() });
}
export const HOUSES = [];
for (let i = 0; i < 46; i++) { // harbour village east of the runway
  const x = 300 + rand() * 330, y = 380 + rand() * 380;
  HOUSES.push({ x, y, h: terrainHeight(x, y), w: 16 + rand() * 14, d: 14 + rand() * 10,
                ht: 9 + rand() * 8, roof: rand(), wall: rand() });
}
for (let i = 0; i < 12; i++) { // farmsteads scattered inland
  const x = (rand() - 0.5) * 3400, y = -600 - rand() * 2200;
  const h = terrainHeight(x, y);
  if (h > 8 && h < 150 && !onRunway(x, y, 160))
    HOUSES.push({ x, y, h, w: 18 + rand() * 12, d: 14 + rand() * 8, ht: 8 + rand() * 6, roof: rand(), wall: rand() });
}
export const LIGHTHOUSE = { x: 1520, y: -520 };
LIGHTHOUSE.h = terrainHeight(LIGHTHOUSE.x, LIGHTHOUSE.y);

export const CLOUDS = [];
for (let i = 0; i < 60; i++) {
  CLOUDS.push({ x: (rand() - 0.5) * 9000, y: (rand() - 0.5) * 9000 - 600,
                alt: 540 + rand() * 280, s: 90 + rand() * 190, puffs: 4 + (rand() * 4 | 0), seed: rand() * 10 });
}
export const BIRDS = [];
for (let i = 0; i < 7; i++)
  BIRDS.push({ cx: -600 + rand() * 1800, cy: -900 - rand() * 1600, alt: 150 + rand() * 130,
               r: 120 + rand() * 220, sp: 0.05 + rand() * 0.05, ph: rand() * 6.28 });

// Colour of a terrain cell, before fog. `patch` gives fields / forest blocks.
export function terrainColor(x, y, h, slope) {
  if (h < 1.5) { // sea, with a pale shoal rim
    const t = clamp((h + 14) / 15.5, 0, 1);
    return [Math.round(lerp(10, 64, t)), Math.round(lerp(74, 168, t)), Math.round(lerp(122, 186, t))];
  }
  if (h < 7) return [226, 205, 150];                       // sand
  const patch = hash2(Math.floor(x / 210), Math.floor(y / 210));
  let c;
  if (h > 288) c = [238, 242, 246];                        // snow
  else if (h > 188 || slope > 1.18) c = [128, 122, 116];   // rock
  else if (patch < 0.30) c = [46, 104, 58];                // pine forest
  else if (patch < 0.52) c = [96, 158, 74];                // meadow
  else if (patch < 0.68) c = [172, 176, 92];               // wheat field
  else if (patch < 0.82) c = [70, 138, 66];                // pasture
  else c = [120, 168, 88];                                 // scrub
  const shade = clamp(1 - slope * 0.34 + (h - 60) * 0.0006, 0.62, 1.12);
  return [Math.min(255, c[0] * shade), Math.min(255, c[1] * shade), Math.min(255, c[2] * shade)];
}
