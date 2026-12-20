// Mission flow: take off, thread six courier rings around the isles, then land.
// Stage -1 = briefing, 0 = take off, 1..6 = rings, 7 = final landing, 8 = done.
import { RINGS, terrainHeight } from './world.js';
import { RUNWAY, clamp } from './config.js';

export const STAGE_TEXT = [
  { title: 'TAKE OFF', body: 'Throttle up (R / wheel), lift off past 60 kt and climb to 140 m.' },
  { title: 'RING 1 · NORTH SHORE', body: 'Thread the glowing ring over the north shore.' },
  { title: 'RING 2 · EAST CLIMB', body: 'Climb east toward the high ring.' },
  { title: 'RING 3 · RIDGE GATE', body: 'Cross the ridge through the ring.' },
  { title: 'RING 4 · LIGHTHOUSE TURN', body: 'Bank south past the lighthouse headland.' },
  { title: 'RING 5 · HARBOUR SWEEP', body: 'Sweep back over the harbour village.' },
  { title: 'RING 6 · FINAL GATE', body: 'Last ring — line up for the runway beyond it.' },
  { title: 'LAND AT AZURE FIELD', body: 'Touch down gently on the runway, under 100 kt, heading 000.' },
];

export function objective(state) {
  const s = state.stage;
  if (s === 0) return { x: 0, y: -900, alt: 150, label: 'CLIMB' };
  if (s >= 1 && s <= 6) { const r = RINGS[s - 1]; return { x: r.x, y: r.y, alt: r.alt, label: 'RING ' + s }; }
  return { x: RUNWAY.x, y: RUNWAY.y + 120, alt: terrainHeight(0, 120) + 4, label: 'RUNWAY' };
}

// Returns an event string when the stage advances: 'ring' | 'takeoff' | 'landed' | null.
export function updateMission(state, dt) {
  const p = state.plane;
  if (state.stage === 0 && !p.onGround && p.alt > 140) {
    state.stage = 1; state.score += 250; state.message = 'AIRBORNE  +250'; state.messageT = 2.4;
    return 'takeoff';
  }
  if (state.stage >= 1 && state.stage <= 6) {
    const r = RINGS[state.stage - 1];
    const d = Math.hypot(p.x - r.x, p.y - r.y, p.alt - r.alt);
    if (d < r.r) {
      const centred = clamp(1 - d / r.r, 0, 1);
      const pts = 500 + Math.round(centred * 500);
      state.score += pts;
      state.message = `RING ${state.stage} CLEAR  +${pts}` + (centred > 0.72 ? '  ·  DEAD CENTRE!' : '');
      state.messageT = 2.6; state.ringFlash = 1;
      state.stage++;
      return 'ring';
    }
  }
  return null;
}

export function grade(state) {
  const timeBonus = Math.max(0, 900 - state.time * 2.2);
  const total = state.score + Math.round(timeBonus + state.fuel * 4 + state.hull * 5);
  const letter = total >= 5200 ? 'S' : total >= 4500 ? 'A' : total >= 3700 ? 'B' : 'C';
  return { total, letter };
}
