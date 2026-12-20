// HUD: compass tape, speed / altitude tapes, mission card, minimap, bars,
// target marker, warnings and the title / pause / end overlays.
import { clamp, lerp, headingDeg, fmt3, wrapAngle, TAU } from './config.js';
import { terrainHeight, RINGS } from './world.js';
import { STAGE_TEXT, objective, grade } from './missions.js';

let minimapBase = null;
function buildMinimap() {
  const S = 150, c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d'), cell = S / 60;
  for (let j = 0; j < 60; j++) for (let i = 0; i < 60; i++) {
    const x = (i / 60 - 0.5) * 7200, y = (j / 60 - 0.5) * 7200 - 700;
    const h = terrainHeight(x, y);
    g.fillStyle = h < 1.5 ? '#175d86' : h < 7 ? '#dcc78e' : h > 262 ? '#eef2f6' : h > 165 ? '#7d7a72' : h > 90 ? '#4d8a52' : '#69a85e';
    g.fillRect(i * cell, j * cell, cell + 1, cell + 1);
  }
  return c;
}
const mapXY = (x, y, S) => [((x / 7200) + 0.5) * S, (((y + 700) / 7200) + 0.5) * S];

function panel(ctx, x, y, w, h, r = 12) {
  ctx.fillStyle = 'rgba(8,20,32,0.58)';
  ctx.strokeStyle = 'rgba(160,210,240,0.35)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); ctx.stroke();
}

export function drawHud(ctx, W, H, state, cam) {
  const p = state.plane, u = Math.min(W, H) / 720;
  ctx.textBaseline = 'middle';
  // --- Compass tape (top centre) ---
  const cw = Math.min(460, W * 0.44), cx = W / 2 - cw / 2;
  panel(ctx, cx, 14, cw, 46 * u + 8);
  const hdg = headingDeg(p.heading);
  ctx.save(); ctx.beginPath(); ctx.roundRect(cx + 4, 16, cw - 8, 46 * u + 4, 9); ctx.clip();
  ctx.textAlign = 'center';
  for (let d = -60; d <= 60; d += 5) {
    const deg = ((Math.round(hdg / 5) * 5 + d) % 360 + 360) % 360;
    const x = W / 2 + (d - (hdg - Math.round(hdg / 5) * 5)) * (cw / 130);
    const major = deg % 30 === 0;
    ctx.strokeStyle = major ? '#eaf6ff' : 'rgba(200,228,248,0.55)'; ctx.lineWidth = major ? 2.2 : 1.2;
    ctx.beginPath(); ctx.moveTo(x, 22); ctx.lineTo(x, 22 + (major ? 13 : 8) * u); ctx.stroke();
    if (major) {
      ctx.fillStyle = deg === 0 ? '#ffc440' : '#eaf6ff';
      ctx.font = `700 ${15 * u + 3}px system-ui, sans-serif`;
      ctx.fillText(deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W' : String(deg / 10), x, 48 * u + 6);
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ffc440';
  ctx.beginPath(); ctx.moveTo(W / 2 - 8, 14); ctx.lineTo(W / 2 + 8, 14); ctx.lineTo(W / 2, 26); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = `800 ${17 * u + 4}px system-ui, sans-serif`; ctx.textAlign = 'center';
  ctx.fillText(fmt3(hdg) + '°', W / 2, 78 * u + 12);

  // --- Speed tape (left) and altitude tape (right) ---
  const tape = (x, value, step, label, unit, col) => {
    const th = H * 0.365, ty = H * 0.365;
    panel(ctx, x, ty, 76 * u + 14, th);
    ctx.save(); ctx.beginPath(); ctx.roundRect(x + 2, ty + 2, 76 * u + 10, th - 4, 10); ctx.clip();
    ctx.textAlign = 'center';
    const base = Math.round(value / step) * step;
    for (let k = -6; k <= 6; k++) {
      const v = base + k * step; if (v < 0) continue;
      const y = ty + th / 2 - (v - value) * (th / (step * 7));
      ctx.strokeStyle = 'rgba(210,235,250,0.7)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x + 8, y); ctx.lineTo(x + 22, y); ctx.stroke();
      ctx.fillStyle = '#dceefb'; ctx.font = `600 ${13 * u + 3}px system-ui, sans-serif`;
      ctx.fillText(String(v), x + 52 * u + 12, y);
    }
    ctx.restore();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.roundRect(x + 4, ty + th / 2 - 17 * u - 4, 68 * u + 6, 34 * u + 8, 8); ctx.fill();
    ctx.fillStyle = '#0a1a28'; ctx.font = `800 ${19 * u + 5}px system-ui, sans-serif`;
    ctx.fillText(String(Math.round(value)), x + 38 * u + 7, ty + th / 2 + 1);
    ctx.fillStyle = '#bfe0f4'; ctx.font = `700 ${11 * u + 3}px system-ui, sans-serif`;
    ctx.fillText(label, x + 38 * u + 7, ty - 14);
    ctx.fillStyle = 'rgba(191,224,244,0.75)'; ctx.font = `600 ${10 * u + 3}px system-ui, sans-serif`;
    ctx.fillText(unit, x + 38 * u + 7, ty + th + 15);
  };
  tape(18, p.speed, 20, 'SPEED', 'knots', p.speed < 55 && !p.onGround ? '#ff8a70' : '#ffd98a');
  tape(W - 94 * u - 32, p.alt, 50, 'ALTITUDE', 'metres', '#a8e6ff');
  // Vertical speed readout under altitude
  ctx.fillStyle = p.vspeed < -7 ? '#ff9a80' : '#cfe9f8';
  ctx.font = `700 ${13 * u + 3}px system-ui, sans-serif`; ctx.textAlign = 'center';
  ctx.fillText((p.vspeed >= 0 ? '▲ ' : '▼ ') + Math.abs(p.vspeed).toFixed(1) + ' m/s', W - 56 * u - 25, H * 0.365 + H * 0.365 + 38);

  // --- Mission card (top left) ---
  if (state.stage >= 0 && state.stage <= 7) {
    const info = STAGE_TEXT[state.stage], obj = objective(state);
    const dist = Math.hypot(p.x - obj.x, p.y - obj.y);
    const mw = Math.min(330, W * 0.34);
    panel(ctx, 18, 92 * u + 16, mw, 92 * u + 18);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffc440'; ctx.font = `800 ${15 * u + 4}px system-ui, sans-serif`;
    ctx.fillText(info.title, 34, 116 * u + 18);
    ctx.fillStyle = '#e6f3fc'; ctx.font = `500 ${12.5 * u + 3}px system-ui, sans-serif`;
    wrapText(ctx, info.body, 34, 140 * u + 20, mw - 32, 17 * u + 4);
    ctx.fillStyle = '#9fd8ff'; ctx.font = `700 ${13 * u + 3}px system-ui, sans-serif`;
    ctx.fillText(`${obj.label}  ${dist >= 1000 ? (dist / 1000).toFixed(2) + ' km' : Math.round(dist) + ' m'}`, 34, 184 * u + 20);
    // Ring pips
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = state.stage > i + 1 ? '#57e389' : state.stage === i + 1 ? '#ffc440' : 'rgba(190,220,240,0.35)';
      ctx.beginPath(); ctx.arc(mw - 18 - (5 - i) * 19, 184 * u + 20, 6.5, 0, TAU); ctx.fill();
    }
  }

  // --- Minimap (top right) ---
  if (!minimapBase) minimapBase = buildMinimap();
  const ms = 126 * u + 22, mx = W - ms - 18, my = 92 * u + 16;
  ctx.save();
  ctx.beginPath(); ctx.arc(mx + ms / 2, my + ms / 2, ms / 2, 0, TAU); ctx.clip();
  ctx.drawImage(minimapBase, mx, my, ms, ms);
  ctx.fillStyle = 'rgba(10,30,48,0.18)'; ctx.fillRect(mx, my, ms, ms);
  const [rx, ry] = mapXY(0, 0, ms);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(mx + rx, my + ry - ms * 0.055); ctx.lineTo(mx + rx, my + ry + ms * 0.055); ctx.stroke();
  RINGS.forEach((r, i) => {
    const [x, y] = mapXY(r.x, r.y, ms);
    ctx.fillStyle = state.stage > i + 1 ? '#57e389' : state.stage === i + 1 ? '#ffc440' : 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(mx + x, my + y, state.stage === i + 1 ? 5.5 : 3.6, 0, TAU); ctx.fill();
  });
  const [px, py] = mapXY(p.x, p.y, ms);
  ctx.save(); ctx.translate(mx + px, my + py); ctx.rotate(p.heading);
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#e8641f'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3.4); ctx.lineTo(-6, 7); ctx.closePath();
  ctx.fill(); ctx.stroke(); ctx.restore();
  ctx.restore();
  ctx.strokeStyle = 'rgba(170,216,245,0.6)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(mx + ms / 2, my + ms / 2, ms / 2, 0, TAU); ctx.stroke();
  ctx.fillStyle = '#ffc440'; ctx.font = `800 ${12 * u + 3}px system-ui, sans-serif`; ctx.textAlign = 'center';
  ctx.fillText('N', mx + ms / 2, my - 9);

  // --- Score / time (under compass) ---
  ctx.fillStyle = 'rgba(8,20,32,0.5)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 118, 92 * u + 14, 236, 34 * u + 8, 10); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = `800 ${16 * u + 4}px system-ui, sans-serif`;
  const mm = String(Math.floor(state.time / 60)).padStart(2, '0'), ss = String(Math.floor(state.time % 60)).padStart(2, '0');
  ctx.fillText(`SCORE ${state.score}    ${mm}:${ss}`, W / 2, 110 * u + 17);

  // --- Bottom-left bars: throttle, fuel, hull ---
  const bw = 196 * u + 40, bx = 18, by = H - 118 * u - 26;
  if (state.camera !== 'cockpit') {
  panel(ctx, bx, by, bw + 26, 104 * u + 16);
  const bar = (i, label, frac, col, text) => {
    const y = by + 24 * u + 6 + i * (30 * u + 6);
    ctx.textAlign = 'left'; ctx.fillStyle = '#bfe0f4';
    ctx.font = `700 ${11.5 * u + 3}px system-ui, sans-serif`;
    ctx.fillText(label, bx + 14, y);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath(); ctx.roundRect(bx + 62 * u + 14, y - 7, bw - 62 * u - 14, 14, 7); ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.roundRect(bx + 62 * u + 14, y - 7, Math.max(4, (bw - 62 * u - 14) * clamp(frac, 0, 1)), 14, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'right';
    ctx.fillText(text, bx + bw + 12, y);
  };
  bar(0, 'THR', p.throttle, '#ffc440', Math.round(p.throttle * 100) + '%');
  bar(1, 'FUEL', state.fuel / 100, state.fuel < 22 ? '#ff7a5c' : '#57d9a3', Math.round(state.fuel) + '%');
  bar(2, 'HULL', state.hull / 100, state.hull < 40 ? '#ff7a5c' : '#6ec6ff', Math.round(state.hull) + '%');
  }

  // --- Flight-path marker + target arrow ---
  if (state.mode === 'play') {
    const fpmY = H * 0.46 - p.pitch * H * 0.3;
    ctx.strokeStyle = 'rgba(140,255,190,0.95)'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(W / 2, fpmY, 13, 0, TAU); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W / 2 - 30, fpmY); ctx.lineTo(W / 2 - 14, fpmY);
    ctx.moveTo(W / 2 + 14, fpmY); ctx.lineTo(W / 2 + 30, fpmY);
    ctx.moveTo(W / 2, fpmY - 14); ctx.lineTo(W / 2, fpmY - 24); ctx.stroke();
    const obj = objective(state);
    const tp = cam.project(obj.x, obj.y, obj.alt);
    const bearing = Math.atan2(obj.x - p.x, -(obj.y - p.y));
    const rel = wrapAngle(bearing - p.heading);
    if (tp && Math.abs(rel) < 1.1 && tp.x > 60 && tp.x < W - 60 && tp.y > 90 && tp.y < H - 90) {
      ctx.strokeStyle = '#ffc440'; ctx.lineWidth = 2.4;
      const s = 17 + Math.sin(state.t * 5) * 3;
      ctx.beginPath();
      ctx.moveTo(tp.x, tp.y - s); ctx.lineTo(tp.x + s, tp.y); ctx.lineTo(tp.x, tp.y + s); ctx.lineTo(tp.x - s, tp.y);
      ctx.closePath(); ctx.stroke();
      ctx.fillStyle = '#ffe2a0'; ctx.font = `700 ${12 * u + 3}px system-ui, sans-serif`; ctx.textAlign = 'center';
      const d = Math.hypot(p.x - obj.x, p.y - obj.y);
      ctx.fillText(d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m', tp.x, tp.y + s + 15);
    } else { // edge arrow toward the objective
      const ax = W / 2 + Math.sin(rel) * W * 0.36, ay = H * 0.40 - Math.cos(rel) * H * 0.05;
      ctx.save(); ctx.translate(clamp(ax, 70, W - 70), ay); ctx.rotate(rel);
      ctx.fillStyle = '#ffc440';
      ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(13, 12); ctx.lineTo(0, 4); ctx.lineTo(-13, 12); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  // --- Warnings + centre message ---
  const warnings = [];
  if (state.mode === 'play' && !p.onGround && p.speed < 55) warnings.push(['STALL — NOSE DOWN, ADD POWER', '#ff6a55']);
  if (state.fuel < 22 && state.fuel > 0) warnings.push(['LOW FUEL', '#ffb03a']);
  if (state.fuel <= 0) warnings.push(['ENGINE STARVED — GLIDE TO THE FIELD', '#ff6a55']);
  const agl = p.alt - terrainHeight(p.x, p.y);
  if (state.mode === 'play' && !p.onGround && agl < 55 && p.vspeed < -4) warnings.push(['TERRAIN — PULL UP', '#ff6a55']);
  warnings.slice(0, 2).forEach(([text, col], i) => {
    if ((state.t * 2 + i) % 2 > 1.55) return; // blink
    ctx.fillStyle = 'rgba(40,8,6,0.62)';
    const w = ctx.measureText(text).width + 190;
    ctx.beginPath(); ctx.roundRect(W / 2 - w / 2, H * 0.60 + i * 42, w, 34, 9); ctx.fill();
    ctx.fillStyle = col; ctx.font = `800 ${16 * u + 4}px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(text, W / 2, H * 0.60 + i * 42 + 18);
  });
  if (state.messageT > 0) {
    ctx.globalAlpha = clamp(state.messageT, 0, 1);
    ctx.fillStyle = '#ffe9b0'; ctx.font = `800 ${26 * u + 8}px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 12;
    ctx.fillText(state.message, W / 2, H * 0.235);
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }
  if (state.ringFlash > 0) {
    ctx.strokeStyle = `rgba(255,210,90,${state.ringFlash * 0.8})`; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(W / 2, H * 0.46, (1 - state.ringFlash) * Math.min(W, H) * 0.42 + 40, 0, TAU); ctx.stroke();
  }
  // Controls hint (fades after the first half minute)
  if (state.mode === 'play' && state.time < 34 && !state.demo) {
    ctx.fillStyle = `rgba(230,245,255,${clamp(1 - state.time / 34, 0, 0.92)})`;
    ctx.font = `600 ${13 * u + 3}px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('W/S pitch · A/D bank · R/F throttle · wheel throttle · hold mouse to steer · C camera · P pause · H help',
      W / 2, H - 24);
  }
}

function wrapText(ctx, text, x, y, maxW, lh) {
  const words = text.split(' '); let line = '', yy = y;
  for (const word of words) {
    if (ctx.measureText(line + word).width > maxW && line) { ctx.fillText(line, x, yy); line = ''; yy += lh; }
    line += word + ' ';
  }
  if (line) ctx.fillText(line, x, yy);
  return yy;
}

const CONTROLS = [
  ['W / ↑  ·  S / ↓', 'pitch up / down'],
  ['A / ←  ·  D / →', 'bank left / right (turn)'],
  ['R / F  ·  mouse wheel', 'throttle up / down'],
  ['Shift / Space', 'full power / air brake'],
  ['Hold mouse + move', 'fly the stick'],
  ['C', 'chase ⇄ cockpit camera'],
  ['P  ·  H  ·  M', 'pause · help · mute'],
  ['Enter', 'start / fly again'],
];

export function drawOverlay(ctx, W, H, state) {
  const u = Math.min(W, H) / 720;
  ctx.textBaseline = 'middle';
  if (state.mode === 'title' || state.mode === 'help') {
    ctx.fillStyle = 'rgba(6,18,32,0.42)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffc440'; ctx.font = `800 ${17 * u + 5}px system-ui, sans-serif`;
    ctx.fillText('A Z U R E   P O S T   ·   M O R N I N G   R U N', W / 2, H * 0.13);
    ctx.fillStyle = '#fff'; ctx.font = `900 ${64 * u + 18}px system-ui, sans-serif`;
    ctx.shadowColor = 'rgba(0,40,80,0.6)'; ctx.shadowBlur = 18;
    ctx.fillText('SKY COURIER', W / 2, H * 0.215);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#cfe9f8'; ctx.font = `600 ${17 * u + 5}px system-ui, sans-serif`;
    ctx.fillText('Take off from Azure Field, thread six courier rings around the isles,', W / 2, H * 0.285);
    ctx.fillText('and bring the mail home before the fuel runs dry.', W / 2, H * 0.285 + 30 * u + 8);
    const bw = Math.min(560, W * 0.62), bx = W / 2 - bw / 2, by = H * 0.40;
    panel(ctx, bx, by, bw, CONTROLS.length * (27 * u + 7) + 26);
    CONTROLS.forEach(([k, v], i) => {
      const y = by + 30 * u + 10 + i * (27 * u + 7);
      ctx.textAlign = 'right'; ctx.fillStyle = '#ffd98a'; ctx.font = `700 ${14.5 * u + 4}px system-ui, sans-serif`;
      ctx.fillText(k, W / 2 - 16, y);
      ctx.textAlign = 'left'; ctx.fillStyle = '#e6f3fc'; ctx.font = `500 ${14.5 * u + 4}px system-ui, sans-serif`;
      ctx.fillText(v, W / 2 + 16, y);
    });
    const pulse = 0.75 + Math.sin(state.t * 3.4) * 0.25;
    ctx.textAlign = 'center'; ctx.fillStyle = `rgba(255,220,130,${pulse})`;
    ctx.font = `800 ${21 * u + 6}px system-ui, sans-serif`;
    ctx.fillText(state.mode === 'help' ? 'Press H or Enter to keep flying' : 'Press ENTER or click to take off', W / 2, H * 0.905);
    if (state.best > 0) {
      ctx.fillStyle = '#bfe0f4'; ctx.font = `600 ${14 * u + 4}px system-ui, sans-serif`;
      ctx.fillText('Best delivery score: ' + state.best, W / 2, H * 0.905 + 36 * u + 10);
    }
  }
  if (state.mode === 'pause') {
    ctx.fillStyle = 'rgba(6,18,32,0.5)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
    ctx.font = `900 ${46 * u + 14}px system-ui, sans-serif`;
    ctx.fillText('PAUSED', W / 2, H * 0.44);
    ctx.fillStyle = '#cfe9f8'; ctx.font = `600 ${16 * u + 5}px system-ui, sans-serif`;
    ctx.fillText('P or Enter to resume · H for controls', W / 2, H * 0.44 + 54 * u + 14);
  }
  if (state.mode === 'won' || state.mode === 'crashed') {
    ctx.fillStyle = state.mode === 'won' ? 'rgba(8,34,26,0.45)' : 'rgba(40,10,8,0.5)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = state.mode === 'won' ? '#8ff0b3' : '#ff9a80';
    ctx.font = `900 ${52 * u + 16}px system-ui, sans-serif`;
    ctx.fillText(state.mode === 'won' ? 'MAIL DELIVERED!' : 'ROUGH LANDING', W / 2, H * 0.30);
    ctx.fillStyle = '#eaf6ff'; ctx.font = `600 ${17 * u + 5}px system-ui, sans-serif`;
    ctx.fillText(state.endText, W / 2, H * 0.30 + 48 * u + 14);
    if (state.mode === 'won') {
      const g = grade(state);
      const bw = Math.min(480, W * 0.6), bx = W / 2 - bw / 2, by = H * 0.44;
      panel(ctx, bx, by, bw, 168 * u + 30);
      const mm = String(Math.floor(state.time / 60)).padStart(2, '0'), ss = String(Math.floor(state.time % 60)).padStart(2, '0');
      const rows = [['Flight time', `${mm}:${ss}`], ['Ring & flying score', String(state.score)],
        ['Fuel remaining', Math.round(state.fuel) + '%'], ['Hull', Math.round(state.hull) + '%'],
        ['FINAL SCORE', String(g.total)]];
      rows.forEach(([k, v], i) => {
        const y = by + 34 * u + 10 + i * (29 * u + 7);
        ctx.textAlign = 'left'; ctx.fillStyle = i === 4 ? '#ffd98a' : '#bfe0f4';
        ctx.font = `${i === 4 ? '800' : '600'} ${15.5 * u + 4}px system-ui, sans-serif`;
        ctx.fillText(k, bx + 30, y);
        ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.fillText(v, bx + bw - 30, y);
      });
      ctx.textAlign = 'center'; ctx.fillStyle = '#ffc440';
      ctx.font = `900 ${54 * u + 16}px system-ui, sans-serif`;
      ctx.fillText(g.letter, W / 2 + bw / 2 + 66 * u + 18, by + 84 * u + 16);
      ctx.fillStyle = '#ffe2a0'; ctx.font = `700 ${12 * u + 3}px system-ui, sans-serif`;
      ctx.fillText('GRADE', W / 2 + bw / 2 + 66 * u + 18, by + 122 * u + 20);
    }
    ctx.textAlign = 'center'; ctx.fillStyle = '#ffe2a0';
    ctx.font = `800 ${20 * u + 6}px system-ui, sans-serif`;
    ctx.fillText('Press ENTER or click to fly again', W / 2, H * 0.86);
  }
}
