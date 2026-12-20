// Procedural WebAudio: engine hum that follows the throttle, wind, and chimes.
// Created on the first user gesture; M mutes. No audio files, no network.
let ctx = null, engine = null, engineGain = null, windGain = null, muted = false;

export function initAudio() {
  if (ctx) { ctx.resume && ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    engine = ctx.createOscillator(); engine.type = 'sawtooth'; engine.frequency.value = 55;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    engine.connect(lp).connect(engineGain).connect(ctx.destination); engine.start();
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.03 * w) / 1.03; d[i] = last * 3; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    src.connect(bp).connect(windGain).connect(ctx.destination); src.start();
  } catch { ctx = null; }
}
export function updateAudio(throttle, speedKt, running) {
  if (!ctx || !engine) return;
  const t = ctx.currentTime, on = running && !muted;
  engine.frequency.setTargetAtTime(48 + throttle * 92 + speedKt * 0.12, t, 0.08);
  engineGain.gain.setTargetAtTime(on ? 0.015 + throttle * 0.05 : 0, t, 0.1);
  windGain.gain.setTargetAtTime(on ? Math.min(0.06, speedKt / 2600) : 0, t, 0.15);
}
function tone(freq, dur, type = 'sine', vol = 0.12, when = 0) {
  if (!ctx || muted) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + when;
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur + 0.05);
}
export const chime = () => { tone(880, 0.35); tone(1318, 0.5, 'sine', 0.1, 0.09); };
export const thud = () => tone(70, 0.4, 'triangle', 0.25);
export const fanfare = () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.55, 'triangle', 0.13, i * 0.13));
export function toggleMute() { muted = !muted; return muted; }
export const isMuted = () => muted;
