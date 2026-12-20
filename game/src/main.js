// Lantern Courier: Dusk Run — an original offline Canvas flight game.
// You fly a little courier plane down a river valley at dusk, threading six
// glowing sky gates, then land on the far strip before the light goes.
// No libraries, no network: everything below is drawn and simulated here.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot'); // start | ring | cockpit | end — frozen scenes for screenshots

let W = 1280, H = 720, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
}
window.addEventListener('resize', resize); resize();

// ---------- course ----------
const COURSE_END = 9200;              // metres from home strip to far strip
const GATES = [                       // z along course, x offset, centre altitude, radius
  { z: 1400, x: 0,    alt: 150, r: 46 },
  { z: 2600, x: -170, alt: 210, r: 44 },
  { z: 3800, x: 190,  alt: 130, r: 42 },
  { z: 5000, x: -120, alt: 250, r: 42 },
  { z: 6200, x: 150,  alt: 170, r: 40 },
  { z: 7400, x: 0,    alt: 140, r: 40 },
];
const STRIP = { z0: 8450, z1: 9050, half: 26 };   // landing strip
const HOME = { z0: -420, z1: 180, half: 26 };

function riverX(z) { return Math.sin(z * 0.00045) * 260 + Math.sin(z * 0.0013) * 70; }
function terrainH(x, z) {
  const d = Math.abs(x - riverX(z));
  const valley = Math.max(0, (d - 190) / 900);
  let h = valley * valley * 340
        + Math.sin(x * 0.004 + z * 0.0016) * 16 * valley
        + Math.cos(z * 0.003 - x * 0.002) * 10 * valley;
  if (z > STRIP.z0 - 500 && z < STRIP.z1 + 300 && Math.abs(x) < 190) h *= 0.04;
  if (z > HOME.z0 - 300 && z < HOME.z1 + 500 && Math.abs(x) < 190) h *= 0.04;
  return Math.max(0, h);
}

// ---------- state ----------
const S = {};
function reset() {
  Object.assign(S, {
    mode: 'title',          // title | fly | done | crash
    t: 0, time: 0,
    x: 0, y: 3, z: -260,    // metres; y is altitude above sea level datum
    heading: 0,             // radians, 0 = down-course (+z)
    speed: 0,               // m/s
    throttle: 0, pitch: 0, roll: 0, vy: 0,
    fuel: 100, hull: 100,
    gatesHit: GATES.map(() => false), gatesMissed: GATES.map(() => false),
    score: 0, message: '', messageT: 0,
    camera: 'chase', muted: false, started: false,
    grade: '', shake: 0, prop: 0,
  });
}
reset();

const keys = new Set();
let mouseSteer = null;
window.addEventListener('keydown', (e) => {
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
  keys.add(e.key.toLowerCase());
  if (e.key === 'Enter' && S.mode !== 'fly') startRun();
  if (e.key.toLowerCase() === 'r' && S.mode !== 'title') { reset(); startRun(); }
  if (e.key.toLowerCase() === 'c') S.camera = S.camera === 'chase' ? 'cockpit' : 'chase';
  if (e.key.toLowerCase() === 'm') S.muted = !S.muted;
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointerdown', (e) => { mouseSteer = { x: e.clientX, y: e.clientY }; if (S.mode !== 'fly') startRun(); });
window.addEventListener('pointermove', (e) => { if (mouseSteer) { mouseSteer.x = e.clientX; mouseSteer.y = e.clientY; } });
window.addEventListener('pointerup', () => { mouseSteer = null; });

function startRun() {
  const keepCam = S.camera;
  reset(); S.camera = keepCam;
  S.mode = 'fly'; S.started = true;
  say('Throttle up with W — lift off before the strip ends');
  statusEl.textContent = 'Flight started. W and S for throttle, arrow keys to pitch and roll.';
}
function say(text) { S.message = text; S.messageT = 4.2; }

// ---------- sound (synthesised, no assets) ----------
let audio = null, engineOsc = null, engineGain = null;
function ensureAudio() {
  if (audio || SHOT) return;
  try {
    audio = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = audio.createOscillator(); engineOsc.type = 'sawtooth';
    const filt = audio.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420;
    engineGain = audio.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(filt).connect(engineGain).connect(audio.destination);
    engineOsc.start();
  } catch { audio = null; }
}
function chime(freq, dur = 0.35, vol = 0.12) {
  if (!audio || S.muted) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
  o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
}

// ---------- simulation ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

function step(dt) {
  S.t += dt;
  if (S.messageT > 0) S.messageT -= dt;
  if (S.mode !== 'fly') return;
  S.time += dt;
  ensureAudio();

  // controls
  if (keys.has('w')) S.throttle = clamp(S.throttle + dt * 0.55, 0, 1);
  if (keys.has('s')) S.throttle = clamp(S.throttle - dt * 0.7, 0, 1);
  let pitchIn = 0, rollIn = 0;
  if (keys.has('arrowup')) pitchIn -= 1;    // push nose down
  if (keys.has('arrowdown')) pitchIn += 1;  // pull nose up
  if (keys.has('arrowleft') || keys.has('a')) rollIn -= 1;
  if (keys.has('arrowright') || keys.has('d')) rollIn += 1;
  if (mouseSteer) {
    rollIn += clamp((mouseSteer.x - W / 2) / (W * 0.32), -1, 1);
    pitchIn += clamp((mouseSteer.y - H / 2) / (H * 0.32), -1, 1) * -1;
  }
  const authority = clamp(S.speed / 34, 0.25, 1);
  S.pitch = lerp(S.pitch, clamp(pitchIn, -1, 1) * 0.42 * authority, 1 - Math.exp(-dt * 3.2));
  S.roll = lerp(S.roll, clamp(rollIn, -1, 1) * 0.95 * authority, 1 - Math.exp(-dt * 3.6));
  S.heading += Math.sin(S.roll) * dt * 0.55 * authority;
  S.heading = clamp(S.heading, -1.15, 1.15);

  // propulsion, drag, lift
  const fuelBurn = S.throttle * dt * 0.55;
  if (S.fuel > 0) S.fuel = Math.max(0, S.fuel - fuelBurn);
  const thrust = (S.fuel > 0 ? S.throttle : 0) * 15.5;
  const drag = 0.0038 * S.speed * S.speed + (keys.has(' ') ? 6 : 0);
  S.speed = clamp(S.speed + (thrust - drag - Math.sin(S.pitch) * 9.8) * dt, 0, 92);
  const stallSpeed = 24;
  const lift = clamp((S.speed - stallSpeed) / 16, 0, 1);
  const targetVy = Math.sin(S.pitch) * S.speed * 0.82 * lift - (1 - lift) * 7.5;
  const groundHere = terrainH(S.x, S.z);
  const onGround = S.y <= groundHere + 3.05;
  if (onGround && S.speed < 30 && S.pitch <= 0.05) S.vy = 0;
  else S.vy = lerp(S.vy, targetVy, 1 - Math.exp(-dt * 2.4));

  const prevZ = S.z;
  S.x += Math.sin(S.heading) * S.speed * dt;
  S.z += Math.cos(S.heading) * S.speed * dt;
  S.y += S.vy * dt;
  S.prop += dt * (6 + S.throttle * 46);
  S.shake = Math.max(0, S.shake - dt * 2.2);
  if (S.speed < stallSpeed && S.y > groundHere + 14 && S.throttle > 0.2) S.shake = Math.max(S.shake, 0.35);

  // gates
  GATES.forEach((g, i) => {
    if (S.gatesHit[i] || S.gatesMissed[i]) return;
    if (prevZ < g.z && S.z >= g.z) {
      const dx = S.x - g.x, dy = S.y - g.alt;
      if (dx * dx + dy * dy <= g.r * g.r) {
        S.gatesHit[i] = true; S.score += 400;
        say(`Gate ${i + 1} threaded  +400`); chime(880 + i * 90);
      } else {
        S.gatesMissed[i] = true;
        say(`Gate ${i + 1} missed — keep the lanterns lit`); chime(220, 0.25, 0.07);
      }
    }
  });

  // ground contact
  const gh = terrainH(S.x, S.z);
  if (S.y <= gh + 3) {
    S.y = gh + 3;
    const onStrip = S.z > STRIP.z0 && S.z < STRIP.z1 && Math.abs(S.x) < STRIP.half;
    const onHome = S.z > HOME.z0 && S.z < HOME.z1 && Math.abs(S.x) < HOME.half;
    const gentle = S.vy > -4.5 && Math.abs(S.roll) < 0.35;
    if (!gentle && S.speed > 12) {
      S.hull -= Math.min(70, Math.abs(S.vy) * 7 + Math.abs(S.roll) * 26);
      S.shake = 1; chime(90, 0.5, 0.18);
      if (S.hull <= 0) return crash('The courier plane came apart on the valley floor.');
      say('Hard arrival — hull ' + Math.round(S.hull) + '%');
    }
    S.vy = 0;
    if (onStrip && S.speed < 9 && S.z > STRIP.z0 + 60) return finish();
    if (!onStrip && !onHome && S.speed > 26 && gh > 26) return crash('You clipped the hillside in the fading light.');
    if (S.speed < 2 && !onStrip && S.z > HOME.z1 + 40 && S.fuel <= 0) return crash('Out of fuel, down in the valley. The lanterns stay dark tonight.');
  }
  if (S.z > COURSE_END + 700) return crash('You overshot the valley and the light ran out.');
  if (engineOsc && audio) {
    engineOsc.frequency.value = 52 + S.throttle * 88 + S.speed * 0.35;
    engineGain.gain.value = S.muted ? 0 : 0.016 + S.throttle * 0.03;
  }
}
function finish() {
  S.mode = 'done';
  const hit = S.gatesHit.filter(Boolean).length;
  const timeBonus = Math.max(0, Math.round(900 - S.time * 3));
  const hullBonus = Math.round(S.hull * 4);
  S.score += 600 + timeBonus + hullBonus;
  S.grade = hit === 6 && S.hull > 85 ? 'S — Lantern Master'
    : hit >= 5 ? 'A — Dusk Courier'
    : hit >= 3 ? 'B — Valley Runner'
    : 'C — Safe Arrival';
  say('Touchdown. The far village lights its lanterns.');
  chime(660); setTimeout(() => chime(990), 180);
  statusEl.textContent = 'Landed. Grade ' + S.grade + ', score ' + S.score;
}
function crash(why) {
  S.mode = 'crash'; S.grade = why;
  if (engineGain) engineGain.gain.value = 0;
  statusEl.textContent = why;
}

// ---------- rendering ----------
function project(x, y, z) {
  // camera sits behind/above the plane (chase) or at the pilot's eyes (cockpit)
  const camBack = S.camera === 'cockpit' ? 0 : 46;
  const camUp = S.camera === 'cockpit' ? 4 : 15;
  const cx = S.x - Math.sin(S.heading) * camBack;
  const cz = S.z - Math.cos(S.heading) * camBack;
  const cy = S.y + camUp;
  let dx = x - cx, dz = z - cz;
  const cos = Math.cos(-S.heading), sin = Math.sin(-S.heading);
  const rx = dx * cos - dz * sin;
  const rz = dx * sin + dz * cos;
  if (rz < 4) return null;
  const f = H * 1.05;
  const horizon = H * 0.46 + S.pitch * H * 0.55;
  return {
    x: W / 2 + (rx / rz) * f + S.roll * -26,
    y: horizon - ((y - cy) / rz) * f,
    s: f / rz, z: rz,
  };
}
function poly(points, fill) {
  ctx.beginPath();
  points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}

function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#241b4d'); g.addColorStop(0.42, '#5b2a63');
  g.addColorStop(0.62, '#c94f4e'); g.addColorStop(0.78, '#f2a65a'); g.addColorStop(1, '#3a2b4f');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sun low over the far end of the valley
  const sun = project(riverX(S.z + 5200), 210, S.z + 5200);
  if (sun) {
    const r = Math.max(26, H * 0.055);
    const glow = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, r * 4.4);
    glow.addColorStop(0, 'rgba(255,214,150,0.95)'); glow.addColorStop(0.25, 'rgba(255,160,90,0.45)');
    glow.addColorStop(1, 'rgba(255,140,80,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(sun.x, sun.y, r * 4.4, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffe3ae'; ctx.beginPath(); ctx.arc(sun.x, sun.y, r, 0, 7); ctx.fill();
  }
  // early stars up top
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 90; i++) {
    const sx = ((i * 173.3) % W + W) % W, sy = ((i * 97.7) % (H * 0.34));
    ctx.globalAlpha = 0.25 + ((i * 37) % 10) / 16;
    ctx.fillRect(sx, sy, 1.6, 1.6);
  }
  ctx.globalAlpha = 1;
  // drifting cloud bands
  for (let i = 0; i < 9; i++) {
    const cz = S.z + 900 + i * 620, cx = Math.sin(i * 2.7) * 620;
    const p = project(cx, 330 + (i % 3) * 55, cz);
    if (!p) continue;
    ctx.fillStyle = 'rgba(74,44,96,0.32)';
    const w = 130 * p.s * 0.24 + 44;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, w, w * 0.16, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(242,140,110,0.35)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y + w * 0.1, w * 0.82, w * 0.1, 0, 0, 7); ctx.fill();
  }
}

function drawTerrain() {
  const stepZ = 130, rows = 34, cols = [-1500,-1050,-720,-470,-300,-180,-95,-40,0,40,95,180,300,470,720,1050,1500];
  const baseZ = Math.floor((S.z - 160) / stepZ) * stepZ;
  for (let r = rows - 1; r >= 0; r--) {
    const z0 = baseZ + r * stepZ, z1 = z0 + stepZ;
    for (let c = 0; c < cols.length - 1; c++) {
      const pts = [
        project(cols[c], terrainH(cols[c], z0), z0),
        project(cols[c + 1], terrainH(cols[c + 1], z0), z0),
        project(cols[c + 1], terrainH(cols[c + 1], z1), z1),
        project(cols[c], terrainH(cols[c], z1), z1),
      ];
      if (pts.some(p => !p)) continue;
      const midX = (cols[c] + cols[c + 1]) / 2;
      const h = terrainH(midX, (z0 + z1) / 2);
      const riverD = Math.abs(midX - riverX((z0 + z1) / 2));
      const shade = clamp(1 - r / rows, 0.25, 1);
      let col;
      if (riverD < 95 && h < 8) col = `rgb(${Math.round(52*shade+30)},${Math.round(86*shade+26)},${Math.round(122*shade+40)})`;
      else if (h > 190) col = `rgb(${Math.round(96*shade)},${Math.round(72*shade)},${Math.round(104*shade)})`;
      else if (h > 70) col = `rgb(${Math.round(62*shade)},${Math.round(88*shade)},${Math.round(70*shade)})`;
      else col = `rgb(${Math.round(74*shade)},${Math.round(104*shade)},${Math.round(66*shade)})`;
      if ((c + r) % 2 === 0 && riverD >= 95) col = shadeCol(col, 0.92);
      poly(pts, col);
    }
  }
  // village lantern dots along the river
  for (let i = 0; i < 46; i++) {
    const z = Math.floor(S.z / 210) * 210 + i * 210 - 200;
    const x = riverX(z) + ((i * 137) % 2 ? 150 : -150) + ((i * 61) % 60 - 30);
    const p = project(x, terrainH(x, z) + 6, z);
    if (!p || p.z > 3600) continue;
    const tw = 0.65 + 0.35 * Math.sin(S.t * 3 + i * 1.7);
    ctx.fillStyle = `rgba(255,196,96,${0.85 * tw})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, clamp(2.6 * p.s * 0.12, 1.2, 4.5), 0, 7); ctx.fill();
  }
}
function shadeCol(rgb, f) {
  const m = rgb.match(/\d+/g).map(Number);
  return `rgb(${m.map(v => Math.round(v * f)).join(',')})`;
}

function drawStrip(strip, label) {
  const corners = [
    project(-strip.half, 0.4, strip.z0), project(strip.half, 0.4, strip.z0),
    project(strip.half, 0.4, strip.z1), project(-strip.half, 0.4, strip.z1),
  ];
  if (corners.some(p => !p)) return;
  poly(corners, '#4b4258');
  // centreline dashes + edge lanterns
  for (let z = strip.z0 + 30; z < strip.z1 - 20; z += 64) {
    const a = project(-2.2, 0.7, z), b = project(2.2, 0.7, z), c = project(2.2, 0.7, z + 30), d = project(-2.2, 0.7, z + 30);
    if (a && b && c && d) poly([a, b, c, d], 'rgba(255,236,190,0.9)');
  }
  for (let z = strip.z0; z <= strip.z1; z += 92) {
    for (const sx of [-strip.half - 5, strip.half + 5]) {
      const p = project(sx, 2.5, z);
      if (!p) continue;
      ctx.fillStyle = 'rgba(255,190,90,0.95)';
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(3 * p.s * 0.12, 1.4, 5), 0, 7); ctx.fill();
    }
  }
  const mid = project(0, 16, (strip.z0 + strip.z1) / 2);
  if (mid && mid.z < 2400) {
    ctx.font = `600 ${clamp(15 * mid.s * 0.14, 11, 22)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,240,210,0.92)';
    ctx.fillText(label, mid.x, mid.y);
  }
}

function drawGates() {
  GATES.forEach((g, i) => {
    const p = project(g.x, g.alt, g.z);
    if (!p || p.z > 4200) return;
    const r = g.r * p.s;
    const done = S.gatesHit[i], missed = S.gatesMissed[i];
    const next = !done && !missed && GATES.findIndex((_, j) => !S.gatesHit[j] && !S.gatesMissed[j]) === i;
    const pulse = next ? 1 + Math.sin(S.t * 4) * 0.045 : 1;
    ctx.save();
    ctx.translate(p.x, p.y); ctx.scale(1, 0.94);
    ctx.lineWidth = clamp(r * 0.055, 2, 9);
    ctx.strokeStyle = done ? 'rgba(120,255,170,0.9)' : missed ? 'rgba(150,150,165,0.45)'
      : next ? 'rgba(255,205,92,0.98)' : 'rgba(255,170,110,0.75)';
    ctx.shadowColor = next ? 'rgba(255,180,70,0.9)' : 'transparent';
    ctx.shadowBlur = next ? 22 : 0;
    ctx.beginPath(); ctx.arc(0, 0, r * pulse, 0, 7); ctx.stroke();
    ctx.shadowBlur = 0;
    // lantern beads around the ring
    for (let k = 0; k < 12; k++) {
      const a = k / 12 * Math.PI * 2 + S.t * (next ? 0.5 : 0.12);
      ctx.fillStyle = done ? '#8fffc0' : missed ? '#8a8a96' : '#ffd98a';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * pulse, Math.sin(a) * r * pulse, clamp(r * 0.045, 1.6, 6), 0, 7);
      ctx.fill();
    }
    ctx.restore();
    if (next) {
      ctx.font = '600 13px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,240,210,0.95)';
      ctx.fillText(`GATE ${i + 1} · ${Math.max(0, Math.round(g.z - S.z))} m`, p.x, p.y - r - 12);
    }
  });
}

function drawPlane() {
  if (S.camera === 'cockpit') return drawCockpit();
  const cx = W / 2 + S.roll * -34 + (Math.random() - 0.5) * S.shake * 7;
  const cy = H * 0.62 + (Math.random() - 0.5) * S.shake * 7;
  const u = Math.min(W, H) / 460; // unit
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(S.roll * 0.82);
  // tail fin + stabiliser
  poly([{x:-8*u,y:-6*u},{x:8*u,y:-6*u},{x:5*u,y:-34*u},{x:-5*u,y:-34*u}], '#8c3b54');
  poly([{x:-46*u,y:2*u},{x:46*u,y:2*u},{x:38*u,y:12*u},{x:-38*u,y:12*u}], '#a34a5e');
  // main wing
  const wingGrad = ctx.createLinearGradient(-150*u, 0, 150*u, 0);
  wingGrad.addColorStop(0, '#5d2c46'); wingGrad.addColorStop(0.5, '#c65d4e'); wingGrad.addColorStop(1, '#5d2c46');
  poly([{x:-152*u,y:16*u},{x:-30*u,y:-2*u},{x:30*u,y:-2*u},{x:152*u,y:16*u},{x:140*u,y:30*u},{x:-140*u,y:30*u}], wingGrad);
  // wingtip lanterns
  for (const sx of [-146, 146]) {
    const tw = 0.7 + 0.3 * Math.sin(S.t * 6 + sx);
    ctx.fillStyle = `rgba(255,205,100,${tw})`;
    ctx.beginPath(); ctx.arc(sx*u, 22*u, 6*u, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,170,80,0.28)';
    ctx.beginPath(); ctx.arc(sx*u, 22*u, 15*u, 0, 7); ctx.fill();
  }
  // fuselage (seen from behind-above)
  const body = ctx.createLinearGradient(0, -46*u, 0, 42*u);
  body.addColorStop(0, '#e08a5a'); body.addColorStop(0.55, '#c65d4e'); body.addColorStop(1, '#7c3550');
  ctx.beginPath(); ctx.ellipse(0, 0, 27*u, 48*u, 0, 0, 7); ctx.fillStyle = body; ctx.fill();
  // canopy
  ctx.beginPath(); ctx.ellipse(0, -18*u, 16*u, 24*u, 0, 0, 7);
  ctx.fillStyle = 'rgba(190,225,255,0.88)'; ctx.fill();
  ctx.beginPath(); ctx.ellipse(-5*u, -26*u, 6*u, 11*u, -0.4, 0, 7);
  ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fill();
  // cargo lanterns slung under the belly
  for (let i = -1; i <= 1; i++) {
    const lx = i * 17*u, ly = 40*u + Math.abs(i) * 4*u;
    ctx.strokeStyle = 'rgba(60,30,40,0.8)'; ctx.lineWidth = 2*u;
    ctx.beginPath(); ctx.moveTo(i * 8*u, 26*u); ctx.lineTo(lx, ly - 8*u); ctx.stroke();
    ctx.fillStyle = '#ffb84d';
    ctx.beginPath(); ctx.ellipse(lx, ly, 8*u, 10*u, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,190,90,0.3)';
    ctx.beginPath(); ctx.arc(lx, ly, 17*u, 0, 7); ctx.fill();
  }
  // propeller blur at the nose (top of frame side)
  ctx.save(); ctx.translate(0, -50*u); ctx.rotate(S.prop);
  ctx.fillStyle = 'rgba(40,26,40,0.5)';
  ctx.beginPath(); ctx.ellipse(0, 0, 44*u, 5*u, 0, 0, 7); ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawCockpit() {
  const u = Math.min(W, H) / 460;
  // nose + prop arc
  ctx.save(); ctx.translate(W / 2, H * 0.86); ctx.rotate(S.roll * 0.25);
  ctx.beginPath(); ctx.ellipse(0, 30*u, 90*u, 70*u, 0, Math.PI, 0);
  ctx.fillStyle = '#7c3550'; ctx.fill();
  ctx.save(); ctx.translate(0, -34*u); ctx.rotate(S.prop);
  ctx.fillStyle = 'rgba(40,26,40,0.4)';
  ctx.beginPath(); ctx.ellipse(0, 0, 150*u, 7*u, 0, 0, 7); ctx.fill(); ctx.restore();
  ctx.restore();
  // dashboard
  ctx.fillStyle = 'rgba(26,20,38,0.92)';
  ctx.beginPath();
  ctx.moveTo(W * 0.16, H); ctx.lineTo(W * 0.2, H * 0.8);
  ctx.quadraticCurveTo(W / 2, H * 0.72, W * 0.8, H * 0.8);
  ctx.lineTo(W * 0.84, H); ctx.closePath(); ctx.fill();
  const gauges = [
    { x: 0.36, label: 'KT', v: S.speed * 1.94 / 180 },
    { x: 0.5, label: 'ALT', v: clamp(S.y / 400, 0, 1) },
    { x: 0.64, label: 'RPM', v: S.throttle },
  ];
  for (const g of gauges) {
    const gx = W * g.x, gy = H * 0.9, r = Math.min(W, H) * 0.052;
    ctx.beginPath(); ctx.arc(gx, gy, r, 0, 7); ctx.fillStyle = '#171226'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#c9a86a'; ctx.stroke();
    const a = Math.PI * 0.75 + clamp(g.v, 0, 1) * Math.PI * 1.5;
    ctx.beginPath(); ctx.moveTo(gx, gy);
    ctx.lineTo(gx + Math.cos(a) * r * 0.78, gy + Math.sin(a) * r * 0.78);
    ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 3; ctx.stroke();
    ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = '#e8dcc0'; ctx.fillText(g.label, gx, gy + r * 0.62);
  }
  // window frame pillars
  ctx.fillStyle = 'rgba(26,20,38,0.85)';
  poly([{x:0,y:0},{x:W*0.07,y:0},{x:W*0.16,y:H},{x:0,y:H}], 'rgba(26,20,38,0.85)');
  poly([{x:W,y:0},{x:W*0.93,y:0},{x:W*0.84,y:H},{x:W,y:H}], 'rgba(26,20,38,0.85)');
}

function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(22,16,38,0.62)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,150,0.35)'; ctx.lineWidth = 1; ctx.stroke();
}
function drawHUD() {
  if (S.mode === 'title') return;
  const altFt = Math.max(0, Math.round((S.y - terrainH(S.x, S.z)) * 3.28));
  const kt = Math.round(S.speed * 1.94);
  const hdg = ((Math.round(S.heading * 180 / Math.PI) + 360) % 360);
  ctx.textAlign = 'left';
  panel(16, 16, 196, 96);
  ctx.fillStyle = '#ffe9c4'; ctx.font = '700 21px system-ui, sans-serif';
  ctx.fillText(`${kt} kt`, 30, 46);
  ctx.fillText(`${altFt} ft`, 118, 46);
  ctx.font = '500 12px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,233,196,0.75)';
  ctx.fillText('AIRSPEED', 30, 62); ctx.fillText('AGL', 118, 62);
  ctx.fillStyle = '#ffe9c4'; ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText(`HDG ${String(hdg).padStart(3, '0')}°`, 30, 88);
  ctx.fillText(`VS ${S.vy >= 0 ? '+' : ''}${Math.round(S.vy * 197)}`, 118, 88);
  if (S.speed < 26 && S.y > terrainH(S.x, S.z) + 16) {
    ctx.fillStyle = Math.sin(S.t * 8) > 0 ? '#ff7a6b' : '#ffd98a';
    ctx.font = '800 17px system-ui, sans-serif'; ctx.fillText('STALL', 30, 132);
  }
  // compass tape
  const cw = Math.min(420, W * 0.42), cx = W / 2 - cw / 2;
  panel(cx, 14, cw, 34);
  ctx.save(); ctx.beginPath(); ctx.rect(cx + 4, 16, cw - 8, 30); ctx.clip();
  ctx.font = '600 13px system-ui, sans-serif'; ctx.textAlign = 'center';
  for (let d = -60; d <= 60; d += 15) {
    const deg = ((hdg + d) % 360 + 360) % 360;
    const x = W / 2 + d * (cw / 130);
    ctx.fillStyle = deg % 90 === 0 ? '#ffd98a' : 'rgba(255,233,196,0.8)';
    ctx.fillText(deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W' : String(Math.round(deg / 10)), x, 36);
  }
  ctx.restore();
  ctx.fillStyle = '#ffb84d';
  poly([{x:W/2-6,y:48},{x:W/2+6,y:48},{x:W/2,y:56}], '#ffb84d');
  // throttle + fuel + hull bars
  panel(W - 212, 16, 196, 96);
  const bars = [['THR', S.throttle, '#ffb84d'], ['FUEL', S.fuel / 100, '#8fd0ff'], ['HULL', S.hull / 100, '#8fffc0']];
  bars.forEach(([label, v, col], i) => {
    const y = 34 + i * 27;
    ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,233,196,0.85)'; ctx.fillText(label, W - 196, y + 4);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.roundRect(W - 152, y - 6, 118, 11, 5); ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.roundRect(W - 152, y - 6, 118 * clamp(v, 0, 1), 11, 5); ctx.fill();
  });
  // score + gates + timer
  panel(W / 2 - 150, H - 58, 300, 42);
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffe9c4';
  ctx.font = '700 16px system-ui, sans-serif';
  const hit = S.gatesHit.filter(Boolean).length;
  ctx.fillText(`SCORE ${S.score}   GATES ${hit}/6   ${Math.floor(S.time / 60)}:${String(Math.floor(S.time % 60)).padStart(2, '0')}`, W / 2, H - 31);
  // next-gate arrow
  const ni = GATES.findIndex((_, j) => !S.gatesHit[j] && !S.gatesMissed[j]);
  if (ni >= 0 && S.mode === 'fly') {
    const g = GATES[ni];
    const p = project(g.x, g.alt, g.z);
    if (!p || p.x < 40 || p.x > W - 40 || p.y < 70 || p.y > H - 90) {
      const ang = Math.atan2((g.alt - S.y), (g.x - S.x));
      const ax = W / 2 + Math.cos(ang) * Math.min(W, H) * 0.3;
      const ay = H * 0.44 - Math.sin(ang) * Math.min(W, H) * 0.2;
      ctx.save(); ctx.translate(clamp(ax, 50, W - 50), clamp(ay, 80, H - 110));
      ctx.rotate(-ang);
      poly([{x:16,y:0},{x:-10,y:-9},{x:-4,y:0},{x:-10,y:9}], 'rgba(255,205,92,0.95)');
      ctx.restore();
    }
  }
  if (S.messageT > 0) {
    ctx.globalAlpha = clamp(S.messageT, 0, 1);
    ctx.font = '600 19px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = '#fff3da';
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 8;
    ctx.fillText(S.message, W / 2, H * 0.2);
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }
  drawMinimap();
}
function drawMinimap() {
  const mw = 118, mh = 210, mx = W - mw - 16, my = H - mh - 70;
  panel(mx, my, mw, mh);
  const px = (x) => mx + mw / 2 + x * (mw / 1150);
  const pz = (z) => my + mh - 14 - (z / COURSE_END) * (mh - 30);
  ctx.strokeStyle = 'rgba(120,180,230,0.8)'; ctx.lineWidth = 5; ctx.beginPath();
  for (let z = 0; z <= COURSE_END; z += 300) {
    const x = px(riverX(z)), y = pz(z);
    z === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = '#e8dcc0';
  ctx.fillRect(px(-26), pz(HOME.z1), 52 * mw / 1150 + 4, 3);
  ctx.fillRect(px(-26), pz(STRIP.z1), 52 * mw / 1150 + 4, 3);
  GATES.forEach((g, i) => {
    ctx.beginPath(); ctx.arc(px(g.x), pz(g.z), 5, 0, 7);
    ctx.fillStyle = S.gatesHit[i] ? '#8fffc0' : S.gatesMissed[i] ? '#777' : '#ffd98a';
    ctx.fill();
  });
  ctx.save(); ctx.translate(px(S.x), pz(S.z)); ctx.rotate(S.heading);
  poly([{x:0,y:-8},{x:5,y:6},{x:0,y:3},{x:-5,y:6}], '#ffffff');
  ctx.restore();
  ctx.font = '600 10px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,233,196,0.8)'; ctx.fillText('VALLEY', mx + mw / 2, my + 14);
}

function drawTitle() {
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(18,12,34,0.42)'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#ffd98a';
  ctx.font = `800 ${clamp(W * 0.052, 34, 72)}px Georgia, serif`;
  ctx.shadowColor = 'rgba(255,150,70,0.65)'; ctx.shadowBlur = 26;
  ctx.fillText('LANTERN COURIER', W / 2, H * 0.3);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff3da';
  ctx.font = `italic 600 ${clamp(W * 0.024, 17, 30)}px Georgia, serif`;
  ctx.fillText('— Dusk Run —', W / 2, H * 0.3 + clamp(W * 0.04, 30, 52));
  ctx.font = '500 17px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,243,218,0.92)';
  const lines = [
    'Thread six sky gates down the river valley,',
    'then land on the far strip before dark.',
    '',
    'W / S throttle · Arrows pitch & roll · Space brake',
    'C camera · M mute · drag mouse to steer',
  ];
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H * 0.52 + i * 27));
  const pulse = 0.75 + 0.25 * Math.sin(S.t * 3.4);
  ctx.globalAlpha = pulse;
  ctx.font = '800 22px system-ui, sans-serif'; ctx.fillStyle = '#ffb84d';
  ctx.fillText('Press ENTER to take off', W / 2, H * 0.82);
  ctx.globalAlpha = 1;
}
function drawEnd() {
  ctx.fillStyle = 'rgba(18,12,34,0.55)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  if (S.mode === 'done') {
    ctx.fillStyle = '#ffd98a';
    ctx.font = `800 ${clamp(W * 0.045, 30, 60)}px Georgia, serif`;
    ctx.fillText('LANTERNS DELIVERED', W / 2, H * 0.32);
    ctx.fillStyle = '#fff3da'; ctx.font = '600 24px system-ui, sans-serif';
    ctx.fillText(S.grade, W / 2, H * 0.42);
    ctx.font = '500 19px system-ui, sans-serif';
    const hit = S.gatesHit.filter(Boolean).length;
    ctx.fillText(`Gates ${hit}/6 · Time ${Math.floor(S.time / 60)}:${String(Math.floor(S.time % 60)).padStart(2, '0')} · Hull ${Math.round(S.hull)}% · Fuel ${Math.round(S.fuel)}%`, W / 2, H * 0.5);
    ctx.font = '800 30px system-ui, sans-serif'; ctx.fillStyle = '#ffb84d';
    ctx.fillText(`SCORE ${S.score}`, W / 2, H * 0.6);
  } else {
    ctx.fillStyle = '#ff9a8a';
    ctx.font = `800 ${clamp(W * 0.04, 28, 54)}px Georgia, serif`;
    ctx.fillText('DOWN IN THE VALLEY', W / 2, H * 0.34);
    ctx.fillStyle = '#fff3da'; ctx.font = '500 19px system-ui, sans-serif';
    ctx.fillText(S.grade, W / 2, H * 0.45);
    ctx.font = '700 22px system-ui, sans-serif'; ctx.fillStyle = '#ffb84d';
    ctx.fillText(`SCORE ${S.score}`, W / 2, H * 0.55);
  }
  ctx.font = '700 19px system-ui, sans-serif'; ctx.fillStyle = '#fff3da';
  ctx.fillText('Press R to fly again', W / 2, H * 0.72);
}

function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawSky();
  drawTerrain();
  drawStrip(HOME, 'HOME STRIP');
  drawStrip(STRIP, 'FAR VILLAGE STRIP');
  drawGates();
  drawPlane();
  drawHUD();
  if (S.mode === 'title') drawTitle();
  if (S.mode === 'done' || S.mode === 'crash') drawEnd();
  // vignette
  const v = ctx.createRadialGradient(W/2, H/2, Math.min(W,H)*0.42, W/2, H/2, Math.max(W,H)*0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(10,6,24,0.42)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}

// ---------- screenshot scenes (frozen, deterministic) ----------
if (SHOT) {
  if (SHOT === 'start') { reset(); S.mode = 'title'; S.x = 0; S.y = 90; S.z = 500; S.speed = 46; S.throttle = 0.8; S.t = 2; }
  if (SHOT === 'ring') {
    reset(); S.mode = 'fly'; S.x = -40; S.y = 196; S.z = 2280; S.speed = 58; S.throttle = 0.85;
    S.roll = 0.28; S.pitch = 0.06; S.gatesHit[0] = true; S.score = 400; S.t = 3; S.time = 74;
    say('Gate 2 ahead — line up the lanterns');
  }
  if (SHOT === 'cockpit') {
    reset(); S.mode = 'fly'; S.camera = 'cockpit'; S.x = 60; S.y = 150; S.z = 5980; S.speed = 64;
    S.throttle = 0.9; S.roll = -0.14; S.gatesHit = [true,true,true,true,false,false]; S.score = 1600; S.t = 4; S.time = 132;
  }
  if (SHOT === 'end') {
    reset(); S.mode = 'done'; S.x = 0; S.y = 26; S.z = 8380; S.speed = 30; S.throttle = 0.3;
    S.gatesHit = [true,true,true,true,true,false]; S.score = 3120; S.hull = 92; S.fuel = 41; S.time = 168;
    S.grade = 'A — Dusk Courier'; S.t = 5;
  }
  render();
} else {
  let last = performance.now();
  function frame(now) {
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    step(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
