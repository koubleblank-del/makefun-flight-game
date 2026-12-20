// Sky Courier: Azure Isles — game state, flight model and main loop.
// Static and offline: no network requests, no external libraries.
import { clamp, lerp, wrapAngle, WORLD } from './config.js';
import { terrainHeight, onRunway } from './world.js';
import { input, attachInput, down, consumePressed, endFrame } from './input.js';
import { resize, viewSize, drawScene } from './render.js';
import { drawHud, drawOverlay } from './hud.js';
import { updateMission, grade } from './missions.js';
import { initAudio, updateAudio, chime, thud, fanfare, toggleMute } from './audio.js';

const canvas = document.getElementById('game');
const status = document.getElementById('status');
resize(canvas);
addEventListener('resize', () => resize(canvas));

const params = new URLSearchParams(location.search);
const demo = params.get('demo') || params.get('shot');

function freshState() {
  return {
    mode: 'title', demo: false, t: 0, time: 0, stage: 0, score: 0,
    fuel: 100, hull: 100, camera: 'chase', sunset: 0.12, gear: 1,
    message: '', messageT: 0, ringFlash: 0, endText: '', particles: [],
    best: loadBest(), shake: 0,
    plane: {
      x: 0, y: 300, alt: terrainHeight(0, 300) + 3, heading: 0,
      speed: 0, throttle: 0, pitch: 0, roll: 0, vspeed: 0, onGround: true,
    },
  };
}
function loadBest() { try { return Number(localStorage.getItem('sky-courier-best')) || 0; } catch { return 0; } }
function saveBest(v) { try { localStorage.setItem('sky-courier-best', String(v)); } catch { /* offline file mode */ } }

let state = freshState();

function startRun() {
  const best = state.best;
  state = freshState(); state.best = best; state.mode = 'play';
  status.textContent = 'Take off: throttle up with R, lift off past 60 knots.';
}

// Posed scenes for screenshots (?demo=1..4). Physics is frozen, the world
// still animates (prop, rings, sea sparkle) so captures look alive.
function setupDemo(which) {
  state = freshState(); state.mode = 'play'; state.demo = true;
  const p = state.plane;
  if (which === '2') { // lifting off the runway, village and hills ahead
    Object.assign(p, { x: 0, y: 120, alt: terrainHeight(0, 120) + 9, heading: 0.02,
      speed: 74, throttle: 0.92, pitch: 0.14, roll: -0.05, vspeed: 4.5, onGround: false });
    state.stage = 0; state.time = 18; state.score = 0; state.fuel = 97; state.sunset = 0.1; state.gear = 1;
  } else if (which === '3') { // cockpit, golden-hour final approach
    Object.assign(p, { x: 26, y: 1330, alt: 128, heading: -0.025,
      speed: 89, throttle: 0.34, pitch: -0.055, roll: 0.04, vspeed: -3.4, onGround: false });
    state.stage = 7; state.time = 246; state.score = 4380; state.fuel = 41; state.hull = 92;
    state.camera = 'cockpit'; state.sunset = 0.88; state.gear = 1;
  } else if (which === '4') { // banking through the east valley toward ring 3
    Object.assign(p, { x: 880, y: -2180, alt: 352, heading: 1.70,
      speed: 136, throttle: 0.78, pitch: 0.05, roll: 0.52, vspeed: 2.8, onGround: false });
    state.stage = 3; state.time = 121; state.score = 1760; state.fuel = 68; state.sunset = 0.42; state.gear = 0;
  } else { // 1: chase view, ring 1 ahead over the north shore (cover shot)
    Object.assign(p, { x: -95, y: -1010, alt: 232, heading: 0.10,
      speed: 121, throttle: 0.72, pitch: 0.055, roll: -0.20, vspeed: 3.1, onGround: false });
    state.stage = 1; state.time = 64; state.score = 250; state.fuel = 84; state.sunset = 0.16; state.gear = 0;
  }
}
if (demo) setupDemo(demo === 'title' ? '1' : demo);
if (demo === 'title' || !demo) { if (!demo) setupDemo('1'); state.mode = 'title'; state.demo = false; }

attachInput(canvas, initAudio);

function burst(x, y, alt, col, n = 26, spread = 26) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.random() * spread;
    state.particles.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, alt: alt + (Math.random() - 0.5) * spread,
      vx: Math.cos(a) * 14, vy: Math.sin(a) * 14, vz: (Math.random() - 0.3) * 9,
      life: 1, size: 2.6 + Math.random() * 3, col, alpha: 0.85 });
  }
}

function endRun(won, text) {
  state.mode = won ? 'won' : 'crashed';
  state.endText = text;
  status.textContent = text;
  if (won) {
    fanfare();
    const total = grade(state).total;
    if (total > state.best) { state.best = total; saveBest(total); }
  } else thud();
}

function step(dt) {
  const p = state.plane;
  state.t += dt;
  state.messageT = Math.max(0, state.messageT - dt);
  state.ringFlash = Math.max(0, state.ringFlash - dt * 1.6);
  state.shake = Math.max(0, state.shake - dt * 2.2);
  // Particles always drift, even on overlays.
  for (const pt of state.particles) {
    pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.alt += pt.vz * dt; pt.life -= dt * 0.85;
  }
  state.particles = state.particles.filter((pt) => pt.life > 0);

  // Global keys
  if (consumePressed('KeyM')) { toggleMute(); }
  if (consumePressed('KeyC') && state.mode === 'play')
    state.camera = state.camera === 'chase' ? 'cockpit' : 'chase';
  if (consumePressed('KeyH')) {
    if (state.mode === 'play') state.mode = 'help';
    else if (state.mode === 'help') state.mode = 'play';
  }
  if (consumePressed('KeyP')) {
    if (state.mode === 'play') state.mode = 'pause';
    else if (state.mode === 'pause') state.mode = 'play';
  }
  const confirm = consumePressed('Enter') || consumePressed('Mouse');
  if (confirm && (state.mode === 'title' || state.mode === 'won' || state.mode === 'crashed')) startRun();
  else if (confirm && state.mode === 'pause') state.mode = 'play';
  else if (confirm && state.mode === 'help') state.mode = 'play';

  if (state.mode !== 'play' || state.demo) {
    if (state.demo) { // gentle exhaust puffs behind the posed plane
      if (Math.random() < 0.5) state.particles.push({
        x: p.x - Math.sin(p.heading) * 16, y: p.y + Math.cos(p.heading) * 16, alt: p.alt - 1,
        vx: -Math.sin(p.heading) * 22, vy: Math.cos(p.heading) * 22, vz: -1,
        life: 0.8, size: 1.5, col: 'rgba(240,248,255,A)', alpha: 0.4 });
    }
    updateAudio(p.throttle, p.speed, state.mode === 'play');
    return;
  }

  state.time += dt;
  state.sunset = clamp(0.12 + state.time / 620, 0.12, 0.85); // afternoon drifts to golden hour

  // --- Controls -> attitude targets ---
  let pitchIn = (down('KeyW', 'ArrowUp') ? 1 : 0) - (down('KeyS', 'ArrowDown') ? 1 : 0);
  let rollIn = (down('KeyD', 'ArrowRight') ? 1 : 0) - (down('KeyA', 'ArrowLeft') ? 1 : 0);
  if (input.mouseDown) { // hold mouse: offset from centre is the stick
    rollIn = clamp((input.mouseX - 0.5) * 3.2, -1, 1);
    pitchIn = clamp((0.5 - input.mouseY) * 3.0, -1, 1);
  }
  if (down('KeyR', 'Equal')) p.throttle += dt * 0.55;
  if (down('KeyF', 'Minus')) p.throttle -= dt * 0.55;
  if (down('ShiftLeft', 'ShiftRight')) p.throttle += dt * 1.4;
  if (input.wheel) p.throttle -= input.wheel * 0.09;
  p.throttle = clamp(p.throttle, 0, 1);
  const braking = down('Space');

  const stalled = !p.onGround && p.speed < 54;
  const pitchTarget = p.onGround ? (p.speed > 56 ? pitchIn * 0.30 : 0)
    : clamp(pitchIn * 0.42, -0.5, 0.46) + (stalled ? -0.34 : 0);
  const rollTarget = p.onGround ? 0 : rollIn * 0.92;
  p.pitch = lerp(p.pitch, pitchTarget, 1 - Math.exp(-dt * 3.2));
  p.roll = lerp(p.roll, rollTarget, 1 - Math.exp(-dt * 3.6));
  if (stalled) state.shake = Math.max(state.shake, 0.35);

  // --- Speed, heading, altitude ---
  const engine = state.fuel > 0 ? p.throttle : 0;
  const targetSpeed = engine * 168 - Math.sin(p.pitch) * 46 - Math.abs(p.roll) * 9 - (braking ? 55 : 0);
  const accel = p.onGround ? 0.32 : 0.20;
  p.speed = Math.max(0, lerp(p.speed, Math.max(0, targetSpeed), 1 - Math.exp(-dt * accel * 3)));
  if (braking && p.onGround) p.speed = Math.max(0, p.speed - dt * 26);
  const vMs = p.speed * 0.514;
  if (!p.onGround) {
    const turn = Math.tan(clamp(p.roll, -1.05, 1.05)) * 9.81 / Math.max(26, vMs);
    p.heading = wrapAngle(p.heading + turn * dt * clamp(p.speed / 80, 0.35, 1.25));
    p.vspeed = Math.sin(p.pitch) * vMs - (stalled ? 7.5 : 0) - Math.abs(p.roll) * 1.6;
  } else {
    p.vspeed = 0;
    if (p.speed > 58 && pitchIn > 0.1) { p.onGround = false; p.vspeed = 3.2; }
  }
  p.x += Math.sin(p.heading) * vMs * dt;
  p.y += -Math.cos(p.heading) * vMs * dt;
  p.alt += p.vspeed * dt;
  p.alt = Math.min(p.alt, WORLD.ceiling);
  // Soft world edge: a sea breeze nudges you back toward the isles.
  const dc = Math.hypot(p.x, p.y + 600);
  if (dc > WORLD.bounds) {
    const home = Math.atan2(-p.x, p.y + 600);
    p.heading = wrapAngle(p.heading + wrapAngle(home - p.heading) * dt * 0.5);
    if (state.messageT <= 0) { state.message = 'SEA BREEZE TURNS YOU HOME'; state.messageT = 2; }
  }
  state.gear = lerp(state.gear, (p.onGround || p.speed < 96 || p.alt - terrainHeight(p.x, p.y) < 90) ? 1 : 0,
    1 - Math.exp(-dt * 2.4));

  // --- Fuel ---
  if (engine > 0) state.fuel = Math.max(0, state.fuel - dt * (0.10 + engine * 0.34));
  if (state.fuel <= 0 && p.throttle > 0) p.throttle = Math.max(0, p.throttle - dt * 0.4);

  // Exhaust trail
  if (!p.onGround && Math.random() < 0.65) state.particles.push({
    x: p.x - Math.sin(p.heading) * 15, y: p.y + Math.cos(p.heading) * 15, alt: p.alt - 1,
    vx: -Math.sin(p.heading) * 18, vy: Math.cos(p.heading) * 18, vz: -0.6,
    life: 0.75, size: 1.4, col: state.hull < 45 ? 'rgba(70,70,78,A)' : 'rgba(240,248,255,A)',
    alpha: state.hull < 45 ? 0.55 : 0.32 });

  // --- Ground contact ---
  const ground = terrainHeight(p.x, p.y);
  if (!p.onGround && p.alt <= ground + 3) {
    const aligned = Math.abs(wrapAngle(p.heading)) < 0.38 || Math.abs(Math.abs(wrapAngle(p.heading)) - Math.PI) < 0.38;
    const gentle = p.vspeed > -6.5 && Math.abs(p.roll) < 0.42;
    if (onRunway(p.x, p.y, 6) && aligned && gentle && p.speed < 108) {
      p.alt = ground + 3; p.onGround = true; p.pitch = 0; p.roll = 0; p.vspeed = 0;
      thud();
      if (state.stage >= 7) {
        state.score += 800;
        endRun(true, 'Touchdown at Azure Field — every parcel on board, safe and sound.');
      } else {
        state.fuel = 100; state.hull = Math.min(100, state.hull + 35);
        state.message = 'REFUELLED + REPAIRED — THROTTLE UP TO FLY ON'; state.messageT = 3.4;
      }
    } else {
      const hard = clamp((-p.vspeed - 4) * 7 + Math.max(0, p.speed - 95) * 0.5 + (ground < 2 ? 6 : 16), 8, 70);
      state.hull -= hard; state.shake = 1; thud();
      burst(p.x, p.y, p.alt + 4, ground < 2 ? 'rgba(190,235,255,A)' : 'rgba(210,180,130,A)', 30, 20);
      if (state.hull <= 0 || p.vspeed < -17) {
        state.hull = Math.max(0, state.hull);
        endRun(false, ground < 2 ? 'You ditched in the bay. The harbour boat fishes you out, mail and all.'
          : 'The little courier plane is bent beyond flying. The isles will wait for tomorrow.');
      } else { // bounce back into the air, chastened
        p.alt = ground + 16; p.vspeed = 6; p.pitch = Math.max(p.pitch, 0.12);
        p.speed = Math.max(62, p.speed * 0.82);
        state.message = `HARD CONTACT — HULL ${Math.round(state.hull)}%`; state.messageT = 2.6;
      }
    }
  }
  if (p.onGround) p.alt = terrainHeight(p.x, p.y) + 3;

  // --- Mission ---
  const ev = updateMission(state, dt);
  if (ev === 'ring') { chime(); burst(p.x, p.y, p.alt, 'rgba(255,205,80,A)', 34, 30); }
  if (ev === 'takeoff') chime();
  status.textContent = `Altitude ${Math.round(p.alt)} metres, speed ${Math.round(p.speed)} knots.`;
  updateAudio(engine, p.speed, true);
}

let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  step(dt);
  const { W, H } = viewSize();
  const ctx = canvas.getContext('2d');
  ctx.save();
  if (state.shake > 0.02) ctx.translate((Math.random() - 0.5) * state.shake * 9, (Math.random() - 0.5) * state.shake * 9);
  const cam = drawScene(state);
  ctx.restore();
  if (state.mode === 'play' || state.mode === 'pause' || state.mode === 'help') drawHud(ctx, W, H, state, cam);
  drawOverlay(ctx, W, H, state);
  endFrame();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
