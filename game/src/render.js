// Pseudo-3D renderer: a perspective heightfield island drawn as shaded quads,
// billboard trees / houses / rings, and a hand-drawn courier plane (chase view)
// or a lit instrument panel (cockpit view). Pure Canvas 2D, no libraries.
import { clamp, lerp, mixRgb, rgb, hash2, RUNWAY, TAU } from './config.js';
import { terrainHeight, terrainColor, TREES, HOUSES, CLOUDS, BIRDS, LIGHTHOUSE, RINGS } from './world.js';

let W = 0, H = 0, ctx = null;
export function resize(canvas) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { W, H };
}
export const viewSize = () => ({ W, H });

// Sky / fog palette, lerped by state.sunset (0 = midday azure, 1 = golden dusk).
function palette(sunset) {
  const L = (a, b) => mixRgb(a, b, sunset);
  return {
    skyTop: L([38, 110, 196], [52, 62, 128]), skyMid: L([110, 178, 232], [232, 128, 92]),
    skyLow: L([206, 236, 248], [252, 196, 128]), fog: L([188, 222, 240], [244, 178, 128]),
    sun: L([255, 250, 220], [255, 176, 92]),
  };
}

// Camera + projection for one frame.
function makeCamera(state) {
  const p = state.plane, cockpit = state.camera === 'cockpit';
  const fx = Math.sin(p.heading), fy = -Math.cos(p.heading);
  const back = cockpit ? -6 : 46;
  const cam = {
    x: p.x - fx * back, y: p.y - fy * back,
    alt: p.alt + (cockpit ? 3.2 : 14 - p.pitch * 16),
    fx, fy, rx: Math.cos(p.heading), ry: Math.sin(p.heading),
    focal: H * 0.98, cx: W / 2, horizon: H * (cockpit ? 0.46 : 0.44) + p.pitch * H * 0.55,
    roll: p.roll * (cockpit ? 0.85 : 0.42),
  };
  cam.project = (x, y, alt) => {
    const dx = x - cam.x, dy = y - cam.y;
    const fd = dx * cam.fx + dy * cam.fy;
    if (fd < 3) return null;
    const lat = dx * cam.rx + dy * cam.ry;
    const s = cam.focal / fd;
    let sx = cam.cx + lat * s, sy = cam.horizon + (cam.alt - alt) * s;
    if (cam.roll) { // bank the whole world a little against the plane
      const ox = sx - cam.cx, oy = sy - cam.horizon, c = Math.cos(-cam.roll), sn = Math.sin(-cam.roll);
      sx = cam.cx + ox * c - oy * sn; sy = cam.horizon + ox * sn + oy * c;
    }
    return { x: sx, y: sy, s, fd };
  };
  return cam;
}

function drawSky(state, pal) {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  g.addColorStop(0, rgb(pal.skyTop)); g.addColorStop(0.55, rgb(pal.skyMid)); g.addColorStop(1, rgb(pal.skyLow));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // Sun, placed by heading so it sweeps as you turn.
  const sunAz = -0.9, rel = Math.atan2(Math.sin(sunAz - state.plane.heading), Math.cos(sunAz - state.plane.heading));
  if (Math.abs(rel) < 1.5) {
    const sx = W / 2 + Math.tan(rel) * H * 0.98, sy = H * (0.30 - state.sunset * 0.10) + state.plane.pitch * H * 0.5;
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, H * 0.34);
    glow.addColorStop(0, rgb(pal.sun, 0.95)); glow.addColorStop(0.12, rgb(pal.sun, 0.55)); glow.addColorStop(1, rgb(pal.sun, 0));
    ctx.fillStyle = glow; ctx.fillRect(sx - H * 0.34, sy - H * 0.34, H * 0.68, H * 0.68);
    ctx.fillStyle = rgb(pal.sun); ctx.beginPath(); ctx.arc(sx, sy, H * 0.032, 0, TAU); ctx.fill();
  }
  // Far sea to the horizon.
  ctx.fillStyle = rgb(mixRgb([30, 110, 160], pal.fog, 0.45 + state.sunset * 0.2));
  ctx.fillRect(0, H * 0.44 + state.plane.pitch * H * 0.55, W, H);
}

const ROWS = 66, COLS = 74;
function drawTerrain(state, cam, pal) {
  const dists = [];
  for (let i = 0; i <= ROWS; i++) dists.push(9 * Math.pow(3400 / 9, i / ROWS));
  // Grid of world points, one row per distance band.
  const grid = [];
  for (let i = 0; i <= ROWS; i++) {
    const d = dists[i], half = d * 1.35 + 30, row = [];
    for (let j = 0; j <= COLS; j++) {
      const lat = -half + (2 * half * j) / COLS;
      const x = cam.x + cam.fx * d + cam.rx * lat;
      const y = cam.y + cam.fy * d + cam.ry * lat;
      const h = terrainHeight(x, y);
      row.push({ x, y, h, p: cam.project(x, y, h) });
    }
    grid.push(row);
  }
  for (let i = ROWS - 1; i >= 0; i--) { // far to near
    const fogT = clamp(Math.pow(dists[i] / 3400, 0.62), 0, 0.92);
    for (let j = 0; j < COLS; j++) {
      const a = grid[i][j], b = grid[i][j + 1], c = grid[i + 1][j + 1], d = grid[i + 1][j];
      if (!a.p || !b.p || !c.p || !d.p) continue;
      if (Math.max(a.p.x, b.p.x, c.p.x, d.p.x) < -60 || Math.min(a.p.x, b.p.x, c.p.x, d.p.x) > W + 60) continue;
      const hAvg = (a.h + b.h + c.h + d.h) / 4;
      const slope = Math.abs(c.h - a.h) / Math.max(1, dists[i + 1] - dists[i]) +
                    Math.abs(b.h - a.h) / Math.max(1, (dists[i] * 2.7) / COLS);
      let col = terrainColor((a.x + c.x) / 2, (a.y + c.y) / 2, hAvg, slope);
      if (hAvg < 1.5 && hash2(Math.floor(a.x / 60), Math.floor(a.y / 60) + Math.floor(state.t * 1.5)) > 0.93)
        col = mixRgb(col, [255, 255, 255], 0.35); // sea sparkle
      ctx.fillStyle = rgb(mixRgb(col, pal.fog, fogT));
      ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(a.p.x, a.p.y); ctx.lineTo(b.p.x, b.p.y); ctx.lineTo(c.p.x, c.p.y); ctx.lineTo(d.p.x, d.p.y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
}

function quad(cam, pts, fill) {
  const ps = pts.map(([x, y, a]) => cam.project(x, y, a));
  if (ps.some((p) => !p)) return;
  ctx.fillStyle = fill; ctx.beginPath();
  ps.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath(); ctx.fill();
}

function drawRunway(state, cam, pal) {
  const { x, y, length: L, width: Wd } = RUNWAY, h = terrainHeight(x, y) + 0.4;
  const fog = (d) => clamp(Math.pow(d / 3400, 0.62), 0, 0.9);
  const near = cam.project(x, y, h);
  const fogT = near ? fog(near.fd) : 0.8;
  for (let yy = -L / 2 - 30; yy < L / 2 + 30; yy += 38) { // segmented: near end may be behind camera
    quad(cam, [[x - Wd / 2 - 26, y + yy, h - 0.2], [x + Wd / 2 + 26, y + yy, h - 0.2],
               [x + Wd / 2 + 26, y + yy + 38, h - 0.2], [x - Wd / 2 - 26, y + yy + 38, h - 0.2]],
         rgb(mixRgb([104, 150, 84], pal.fog, fogT))); // mown apron
    if (yy >= -L / 2 && yy < L / 2)
      quad(cam, [[x - Wd / 2, y + yy, h], [x + Wd / 2, y + yy, h], [x + Wd / 2, y + yy + 38, h], [x - Wd / 2, y + yy + 38, h]],
         rgb(mixRgb([52, 56, 62], pal.fog, fogT))); // asphalt
  }
  // Edge lines, centreline dashes, threshold piano keys, touchdown marks.
  const line = (x1, y1, x2, y2, w, col) => {
    const a = cam.project(x1, y1, h + 0.3), b = cam.project(x2, y2, h + 0.3);
    if (!a || !b) return;
    ctx.strokeStyle = col; ctx.lineWidth = Math.max(1, w * a.s); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  };
  const white = rgb(mixRgb([245, 248, 250], pal.fog, fogT), 0.95);
  for (let yy = -L / 2; yy < L / 2; yy += 38) {
    line(x - Wd / 2 + 2, y + yy, x - Wd / 2 + 2, y + yy + 38, 0.9, white);
    line(x + Wd / 2 - 2, y + yy, x + Wd / 2 - 2, y + yy + 38, 0.9, white);
  }
  for (let yy = -L / 2 + 60; yy < L / 2 - 40; yy += 64) line(x, y + yy, x, y + yy + 34, 1.1, white);
  for (const end of [-1, 1]) for (let i = -3; i <= 3; i++)
    line(x + i * 6, y + end * (L / 2 - 8), x + i * 6, y + end * (L / 2 - 52), 2.6, white);
  // Approach lights + PAPI boxes either side of the south threshold.
  for (let i = 1; i <= 5; i++) {
    const p = cam.project(x, y + L / 2 + i * 46, h + 1.5);
    if (p && p.fd < 2400) { ctx.fillStyle = `rgba(255,240,190,${0.95 - i * 0.1})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(2.6 * p.s, 1.4, 7), 0, TAU); ctx.fill(); }
  }
  // Windsock and a small tower beside the apron.
  const ws = cam.project(x + 74, y + 190, terrainHeight(x + 74, y + 190));
  if (ws && ws.fd < 1600) {
    const s = ws.s; ctx.strokeStyle = '#e8ecef'; ctx.lineWidth = Math.max(1, 0.5 * s);
    ctx.beginPath(); ctx.moveTo(ws.x, ws.y); ctx.lineTo(ws.x, ws.y - 13 * s); ctx.stroke();
    ctx.fillStyle = '#ff7a2f'; ctx.beginPath();
    ctx.moveTo(ws.x, ws.y - 13 * s); ctx.lineTo(ws.x + 11 * s, ws.y - 11.4 * s); ctx.lineTo(ws.x, ws.y - 10.2 * s);
    ctx.closePath(); ctx.fill();
  }
}

function drawObjects(state, cam, pal) {
  const items = [];
  const add = (x, y, alt, draw) => {
    const p = cam.project(x, y, alt);
    if (p && p.fd < 2600 && p.x > -W * 0.3 && p.x < W * 1.3) items.push({ p, draw });
  };
  for (const t of TREES) add(t.x, t.y, t.h, (p) => {
    if (p.fd > 1900) return;
    const s = p.s * t.s, fogT = clamp(p.fd / 2600, 0, 0.85);
    ctx.fillStyle = rgb(mixRgb([92, 64, 40], pal.fog, fogT));
    ctx.fillRect(p.x - 0.5 * s, p.y - 4 * s, s, 4 * s);
    const greens = [[34, 92, 50], [44, 116, 60], [28, 80, 54]];
    ctx.fillStyle = rgb(mixRgb(greens[(t.tone * 3) | 0], pal.fog, fogT));
    for (let k = 0; k < 3; k++) {
      const w = (7.5 - k * 1.9) * s, yy = p.y - (3 + k * 4.6) * s;
      ctx.beginPath(); ctx.moveTo(p.x - w / 2, yy); ctx.lineTo(p.x + w / 2, yy); ctx.lineTo(p.x, yy - 7 * s);
      ctx.closePath(); ctx.fill();
    }
  });
  for (const hs of HOUSES) add(hs.x, hs.y, hs.h, (p) => {
    const s = p.s, fogT = clamp(p.fd / 2600, 0, 0.85);
    const walls = [[246, 238, 222], [238, 214, 188], [222, 232, 240], [250, 226, 200]];
    const roofs = [[178, 74, 52], [140, 62, 58], [96, 104, 118], [196, 104, 60]];
    ctx.fillStyle = rgb(mixRgb(walls[(hs.wall * 4) | 0], pal.fog, fogT));
    ctx.fillRect(p.x - hs.w / 2 * s, p.y - hs.ht * s, hs.w * s, hs.ht * s);
    ctx.fillStyle = rgb(mixRgb(roofs[(hs.roof * 4) | 0], pal.fog, fogT));
    ctx.beginPath();
    ctx.moveTo(p.x - (hs.w / 2 + 2) * s, p.y - hs.ht * s);
    ctx.lineTo(p.x + (hs.w / 2 + 2) * s, p.y - hs.ht * s);
    ctx.lineTo(p.x, p.y - (hs.ht + hs.w * 0.34) * s);
    ctx.closePath(); ctx.fill();
    if (p.fd < 700) { ctx.fillStyle = 'rgba(255,214,120,0.9)';
      ctx.fillRect(p.x - hs.w * 0.28 * s, p.y - hs.ht * 0.62 * s, hs.w * 0.18 * s, hs.ht * 0.3 * s);
      ctx.fillRect(p.x + hs.w * 0.12 * s, p.y - hs.ht * 0.62 * s, hs.w * 0.18 * s, hs.ht * 0.3 * s); }
  });
  add(LIGHTHOUSE.x, LIGHTHOUSE.y, LIGHTHOUSE.h, (p) => {
    const s = p.s, fogT = clamp(p.fd / 2600, 0, 0.8);
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = rgb(mixRgb(i % 2 ? [214, 64, 52] : [248, 246, 240], pal.fog, fogT));
      const w0 = (7 - i * 0.55) * s, yy = p.y - i * 8.4 * s;
      ctx.fillRect(p.x - w0 / 2, yy - 8.4 * s, w0, 8.4 * s);
    }
    ctx.fillStyle = '#2c3440'; ctx.fillRect(p.x - 3.4 * s, p.y - 46 * s, 6.8 * s, 4.6 * s);
    const blink = (state.t % 3) < 0.35 || state.sunset > 0.4;
    if (blink) { ctx.fillStyle = 'rgba(255,236,160,0.95)';
      ctx.beginPath(); ctx.arc(p.x, p.y - 43.6 * s, Math.max(2, 2.4 * s), 0, TAU); ctx.fill(); }
  });
  items.sort((a, b) => b.p.fd - a.p.fd).forEach((it) => it.draw(it.p));
}

function drawRings(state, cam) {
  RINGS.forEach((r, i) => {
    const stage = i + 1, isNext = state.stage === stage, done = state.stage > stage;
    const p = cam.project(r.x, r.y, r.alt);
    if (!p || p.fd > 4200 || (done && p.fd < 420)) return;
    const diff = Math.atan2(Math.sin(r.heading - state.plane.heading), Math.cos(r.heading - state.plane.heading));
    const squash = clamp(Math.abs(Math.cos(diff)), 0.22, 1);
    const rad = r.r * p.s;
    if (rad < 2) return;
    if (isNext) { // beacon pillar so the target reads from far away
      const gnd = cam.project(r.x, r.y, terrainHeight(r.x, r.y));
      if (gnd) { const g = ctx.createLinearGradient(0, p.y, 0, gnd.y);
        g.addColorStop(0, 'rgba(255,196,64,0.34)'); g.addColorStop(1, 'rgba(255,196,64,0)');
        ctx.fillStyle = g; ctx.fillRect(p.x - rad * 0.16, p.y, rad * 0.32, gnd.y - p.y); }
    }
    const pulse = isNext ? 1 + Math.sin(state.t * 4) * 0.045 : 1;
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(squash * pulse, pulse);
    ctx.lineWidth = Math.max(2, rad * 0.085);
    ctx.strokeStyle = done ? 'rgba(120,230,160,0.35)' : isNext ? '#ffc440' : 'rgba(160,220,255,0.55)';
    ctx.shadowColor = isNext ? 'rgba(255,180,40,0.9)' : 'transparent';
    ctx.shadowBlur = isNext ? 26 : 0;
    ctx.beginPath(); ctx.arc(0, 0, rad, 0, TAU); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(1, rad * 0.03); ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(0, 0, rad * 0.93, 0, TAU); ctx.stroke();
    // Chevron studs around the rim
    ctx.fillStyle = isNext ? '#fff3cf' : 'rgba(255,255,255,0.6)';
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * TAU + state.t * (isNext ? 0.5 : 0);
      ctx.beginPath(); ctx.arc(Math.cos(a) * rad, Math.sin(a) * rad, Math.max(1.6, rad * 0.045), 0, TAU); ctx.fill();
    }
    ctx.restore();
  });
}

function drawClouds(state, cam, pal) {
  const list = [];
  for (const c of CLOUDS) {
    const x = c.x + Math.sin(state.t * 0.01 + c.seed) * 60;
    const p = cam.project(x, c.y, c.alt);
    if (p && p.fd > 120 && p.fd < 5200) list.push({ c, p });
  }
  list.sort((a, b) => b.p.fd - a.p.fd);
  for (const { c, p } of list) {
    const s = c.s * p.s, alpha = clamp(1.15 - p.fd / 5200, 0.25, 0.92);
    ctx.fillStyle = rgb(mixRgb([255, 255, 255], pal.skyLow, state.sunset * 0.55), alpha);
    for (let i = 0; i < c.puffs; i++) {
      const ox = (hash2(c.seed, i) - 0.5) * s * 1.7, oy = (hash2(i, c.seed) - 0.5) * s * 0.34;
      ctx.beginPath(); ctx.ellipse(p.x + ox, p.y + oy, s * (0.34 + hash2(i, c.seed + 9) * 0.3), s * 0.17, 0, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = rgb(mixRgb([196, 214, 232], pal.skyMid, state.sunset * 0.4), alpha * 0.55);
    ctx.beginPath(); ctx.ellipse(p.x, p.y + s * 0.13, s * 0.72, s * 0.13, 0, 0, TAU); ctx.fill();
  }
}

function drawBirds(state, cam) {
  ctx.strokeStyle = 'rgba(30,44,60,0.8)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  for (const b of BIRDS) {
    for (let i = 0; i < 5; i++) {
      const a = state.t * b.sp + b.ph + i * 0.16;
      const p = cam.project(b.cx + Math.cos(a) * b.r + i * 14, b.cy + Math.sin(a) * b.r, b.alt + Math.sin(state.t * 2 + i) * 3);
      if (!p || p.fd > 1600) continue;
      const w = clamp(3.2 * p.s, 3, 16), flap = Math.sin(state.t * 9 + i * 1.7) * w * 0.45;
      ctx.beginPath();
      ctx.moveTo(p.x - w, p.y - flap); ctx.quadraticCurveTo(p.x, p.y + w * 0.22, p.x + w, p.y - flap);
      ctx.stroke();
    }
  }
}

// --- The courier plane, drawn from behind / above ---------------------------
export function drawPlane(state) {
  const p = state.plane, t = state.t;
  const bob = Math.sin(t * 2.1) * 3;
  const cx = W / 2, cy = H * 0.635 + bob - p.pitch * H * 0.05;
  const S = Math.min(W, H) / 720; // plane scale
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(p.roll * 0.92); ctx.scale(S, S);
  // Propeller blur disc (nose is away from us, disc peeks around the fuselage)
  const propA = 0.10 + p.throttle * 0.16;
  ctx.fillStyle = `rgba(220,232,242,${propA})`;
  ctx.beginPath(); ctx.ellipse(0, -64, 88, 30, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = `rgba(240,248,255,${propA + 0.14})`; ctx.lineWidth = 3;
  for (let i = 0; i < 3; i++) {
    const a = t * (6 + p.throttle * 46) + i * TAU / 3;
    ctx.beginPath(); ctx.moveTo(0, -64);
    ctx.lineTo(Math.cos(a) * 86, -64 + Math.sin(a) * 29); ctx.stroke();
  }
  const body = ctx.createLinearGradient(-40, 0, 40, 0);
  body.addColorStop(0, '#c94f30'); body.addColorStop(0.38, '#f2762e');
  body.addColorStop(0.55, '#ffb03a'); body.addColorStop(1, '#c94f30');
  const wingGrad = ctx.createLinearGradient(-265, 0, 265, 0);
  wingGrad.addColorStop(0, '#e8eef2'); wingGrad.addColorStop(0.5, '#ffffff'); wingGrad.addColorStop(1, '#d7e2ea');
  const flex = Math.sin(t * 3.2) * 2 + p.roll * 7;
  // Main wing (slight dihedral, flexes with roll)
  for (const side of [-1, 1]) {
    ctx.fillStyle = wingGrad;
    ctx.beginPath();
    ctx.moveTo(side * 16, -26);
    ctx.quadraticCurveTo(side * 150, -38 - flex, side * 262, -52 - flex * 1.6);
    ctx.lineTo(side * 268, -34 - flex * 1.6);
    ctx.quadraticCurveTo(side * 150, -6, side * 20, 8);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f2762e'; // tip band
    ctx.beginPath();
    ctx.moveTo(side * 228, -49 - flex * 1.45); ctx.lineTo(side * 262, -52 - flex * 1.6);
    ctx.lineTo(side * 268, -34 - flex * 1.6); ctx.lineTo(side * 232, -30 - flex * 1.45);
    ctx.closePath(); ctx.fill();
    // Aileron hinge line
    ctx.strokeStyle = 'rgba(90,110,130,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(side * 120, -22 - flex); ctx.quadraticCurveTo(side * 200, -30 - flex * 1.3, side * 256, -38 - flex * 1.55); ctx.stroke();
    // Nav light: red left, green right, strobing
    const strobe = (t % 1.1) < 0.09;
    ctx.fillStyle = side < 0 ? '#ff3b30' : '#2ee66b';
    ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = strobe ? 26 : 9;
    ctx.beginPath(); ctx.arc(side * 264, -42 - flex * 1.6, strobe ? 6 : 4.4, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
  }
  // Tailplane + fin
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.moveTo(-96, 96); ctx.quadraticCurveTo(0, 82, 96, 96); ctx.lineTo(100, 112);
  ctx.quadraticCurveTo(0, 102, -100, 112); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f2762e';
  ctx.beginPath(); ctx.moveTo(-7, 108); ctx.lineTo(0, 44); ctx.lineTo(9, 108); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 17px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('SC', 0.5, 92);
  // Fuselage
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -88);
  ctx.bezierCurveTo(30, -80, 38, -34, 34, 22);
  ctx.bezierCurveTo(30, 74, 16, 112, 0, 118);
  ctx.bezierCurveTo(-16, 112, -30, 74, -34, 22);
  ctx.bezierCurveTo(-38, -34, -30, -80, 0, -88);
  ctx.fill();
  // Courier stripe + parcel hatch
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath(); ctx.ellipse(0, 52, 27, 9, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#17557f'; ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('AZURE POST', 0, 57);
  // Canopy with sky reflection
  const canopy = ctx.createLinearGradient(-18, -70, 18, -6);
  canopy.addColorStop(0, '#bfe6ff'); canopy.addColorStop(0.45, '#2e6ea8'); canopy.addColorStop(1, '#123a5e');
  ctx.fillStyle = canopy;
  ctx.beginPath();
  ctx.moveTo(0, -74); ctx.bezierCurveTo(19, -68, 23, -30, 17, 2);
  ctx.bezierCurveTo(10, 18, -10, 18, -17, 2); ctx.bezierCurveTo(-23, -30, -19, -68, 0, -74);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(-7, -44, 5, 17, 0.28, 0, TAU); ctx.fill();
  // Exhaust + landing gear (drops when slow / low)
  if (state.gear > 0.05) {
    ctx.strokeStyle = '#39424e'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(side * 24, 34); ctx.lineTo(side * 44, 34 + 40 * state.gear); ctx.stroke();
      ctx.fillStyle = '#1c2129';
      ctx.beginPath(); ctx.ellipse(side * 46, 40 + 40 * state.gear, 9, 13, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#cfd8e0'; ctx.beginPath(); ctx.arc(side * 46, 40 + 40 * state.gear, 4, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
  // Contrail / exhaust particles handled by main via state.particles (screen space anchors)
}

function drawShadow(state, cam) {
  const p = state.plane, gh = terrainHeight(p.x, p.y);
  const sp = cam.project(p.x + 26, p.y + 18, gh + 0.5);
  if (!sp) return;
  const agl = Math.max(0, p.alt - gh);
  const a = clamp(0.42 - agl / 900, 0, 0.42);
  if (a <= 0.01) return;
  ctx.fillStyle = `rgba(10,26,34,${a})`;
  ctx.beginPath(); ctx.ellipse(sp.x, sp.y, Math.min(15 * sp.s, 105), Math.min(4.2 * sp.s, 30), -p.roll * 0.4, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(sp.x, sp.y, Math.min(4 * sp.s, 30), Math.min(7 * sp.s, 48), 0, 0, TAU); ctx.fill();
}

// --- Cockpit: lit panel, yoke, nose and prop --------------------------------
export function drawCockpit(state) {
  const p = state.plane, t = state.t;
  // Nose + spinner + prop arc
  ctx.fillStyle = '#e8641f';
  ctx.beginPath();
  ctx.moveTo(W / 2 - W * 0.055, H * 0.80); ctx.quadraticCurveTo(W / 2, H * 0.60, W / 2 + W * 0.055, H * 0.80);
  ctx.lineTo(W / 2 + W * 0.075, H); ctx.lineTo(W / 2 - W * 0.075, H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillRect(W / 2 - W * 0.010, H * 0.70, W * 0.020, H * 0.13);
  ctx.strokeStyle = `rgba(235,244,250,${0.05 + p.throttle * 0.09})`; ctx.lineWidth = 4;
  for (let i = 0; i < 2; i++) {
    const a = t * (8 + p.throttle * 52) + i * Math.PI;
    ctx.beginPath(); ctx.moveTo(W / 2, H * 0.685);
    ctx.lineTo(W / 2 + Math.cos(a) * W * 0.21, H * 0.685 + Math.sin(a) * H * 0.115); ctx.stroke();
  }
  // Windshield pillars + glareshield
  ctx.fillStyle = '#232a33';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(W / 2 + side * W * 0.50, H); ctx.lineTo(W / 2 + side * W * 0.50, 0);
    ctx.lineTo(W / 2 + side * W * 0.435, 0); ctx.lineTo(W / 2 + side * W * 0.335, H * 0.78);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillRect(0, 0, W, H * 0.045);
  const panelY = H * 0.775;
  const pg = ctx.createLinearGradient(0, panelY, 0, H);
  pg.addColorStop(0, '#39424e'); pg.addColorStop(0.12, '#272f39'); pg.addColorStop(1, '#141a21');
  ctx.fillStyle = pg;
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, panelY + H * 0.05);
  ctx.quadraticCurveTo(W / 2, panelY - H * 0.035, W, panelY + H * 0.05);
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,196,90,0.16)'; ctx.fillRect(0, panelY + H * 0.028, W, 3);
  // Round gauges with lit needles
  const gauge = (gx, label, frac, text, col = '#ffd98a') => {
    const r = Math.min(W, H) * 0.052, gy = panelY + H * 0.115;
    ctx.fillStyle = '#0d1218'; ctx.beginPath(); ctx.arc(gx, gy, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#8fa3b5'; ctx.lineWidth = 2.5; ctx.stroke();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
      ctx.strokeStyle = i > 8 ? '#ff6a55' : '#cfe0ee'; ctx.lineWidth = i % 5 ? 1.4 : 2.6;
      ctx.beginPath();
      ctx.moveTo(gx + Math.cos(a) * r * 0.78, gy + Math.sin(a) * r * 0.78);
      ctx.lineTo(gx + Math.cos(a) * r * 0.92, gy + Math.sin(a) * r * 0.92); ctx.stroke();
    }
    const na = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
    ctx.strokeStyle = col; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.shadowColor = col; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + Math.cos(na) * r * 0.8, gy + Math.sin(na) * r * 0.8); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#e8f2fa'; ctx.beginPath(); ctx.arc(gx, gy, 4, 0, TAU); ctx.fill();
    ctx.fillStyle = '#a9bfd2'; ctx.font = `600 ${Math.max(10, r * 0.3)}px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(label, gx, gy + r * 0.52);
    ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.max(11, r * 0.36)}px system-ui, sans-serif`;
    ctx.fillText(text, gx, gy - r * 0.34);
  };
  gauge(W * 0.155, 'KNOTS', p.speed / 180, String(Math.round(p.speed)));
  gauge(W * 0.285, 'ALT m', p.alt / 900, String(Math.round(p.alt)));
  gauge(W * 0.715, 'FUEL', state.fuel / 100, Math.round(state.fuel) + '%', state.fuel < 22 ? '#ff7a5c' : '#9fe8a8');
  gauge(W * 0.845, 'HULL', state.hull / 100, Math.round(state.hull) + '%', state.hull < 40 ? '#ff7a5c' : '#9fe8a8');
  // Yoke, tilting with roll
  ctx.save(); ctx.translate(W / 2, panelY + H * 0.13); ctx.rotate(p.roll * 0.75);
  ctx.strokeStyle = '#10151c'; ctx.lineWidth = Math.min(W, H) * 0.016; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-W * 0.075, -H * 0.028); ctx.quadraticCurveTo(0, H * 0.035, W * 0.075, -H * 0.028); ctx.stroke();
  ctx.fillStyle = '#f2762e'; ctx.beginPath(); ctx.arc(0, H * 0.012, Math.min(W, H) * 0.02, 0, TAU); ctx.fill();
  ctx.restore();
  // Throttle quadrant
  const tx = W * 0.615, ty = panelY + H * 0.045, th = H * 0.13;
  ctx.fillStyle = '#0d1218'; ctx.fillRect(tx - 9, ty, 18, th);
  ctx.fillStyle = '#ffc440'; ctx.fillRect(tx - 9, ty + th * (1 - p.throttle), 18, th * p.throttle);
  ctx.fillStyle = '#e8f2fa'; ctx.beginPath(); ctx.arc(tx, ty + th * (1 - p.throttle), 11, 0, TAU); ctx.fill();
  ctx.fillStyle = '#a9bfd2'; ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('THR', tx, ty + th + 16);
}

export function drawScene(state) {
  const pal = palette(state.sunset);
  const cam = makeCamera(state);
  drawSky(state, pal);
  drawTerrain(state, cam, pal);
  drawRunway(state, cam, pal);
  drawObjects(state, cam, pal);
  drawRings(state, cam);
  drawBirds(state, cam);
  drawClouds(state, cam, pal);
  drawShadow(state, cam);
  // Particles (exhaust puffs / ring burst), world-space
  for (const pt of state.particles) {
    const p = cam.project(pt.x, pt.y, pt.alt);
    if (!p) continue;
    ctx.fillStyle = pt.col.replace('A', String(clamp(pt.life, 0, 1) * pt.alpha));
    ctx.beginPath(); ctx.arc(p.x, p.y, clamp(pt.size * p.s * (1.6 - pt.life), 1, 15), 0, TAU); ctx.fill();
  }
  if (state.camera === 'cockpit') drawCockpit(state); else drawPlane(state);
  // Gentle vignette + speed streaks at high speed
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(6,18,30,0.30)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  return cam;
}
