# Sky Courier: Azure Isles

An original, complete flight game in pure Canvas 2D — no libraries, no network
requests, fully offline. You fly the morning mail run for the Azure Isles:
take off from Azure Field, thread six glowing courier rings around the
island (north shore, east ridge, lighthouse headland, harbour village), then
bring the plane home and land before the fuel runs dry.

## How to play

Open `game/index.html` in a desktop browser, or serve the folder:

```sh
node serve.ts        # then open http://localhost:8080
```

Press **Enter** (or click) to start. Throttle up, lift off past 60 kt, climb
through the rings in order — the next ring glows gold with a beacon pillar,
and the HUD diamond / edge arrow always points at your objective. Finish by
touching down gently on the runway under 100 kt. Centred ring passes, a fast
time, leftover fuel and an undamaged hull all raise your score and grade
(C / B / A / S). Landing mid-route refuels and repairs you.

Watch the instruments: stall below ~54 kt, low-fuel and terrain warnings,
fuel burn that follows the throttle, and hull damage from hard contact.
The afternoon drifts into golden hour as you fly.

## Controls

| Input | Action |
| --- | --- |
| W / ↑ · S / ↓ | pitch up / down |
| A / ← · D / → | bank left / right (turn) |
| R / F · mouse wheel | throttle up / down |
| Shift / Space | full power / air brake |
| Hold mouse + move | fly the stick |
| C | chase ⇄ cockpit camera (lit gauges) |
| P · H · M | pause · help · mute |
| Enter | start / fly again |

The HUD shows a compass tape with heading, speed and altitude tapes,
vertical speed, throttle / fuel / hull bars, a mission card with distance
to the objective, and a minimap of the isles.

## Structure

- `game/index.html` — static entry page (offline)
- `game/src/main.js` — game state, flight model, main loop
- `game/src/world.js` — deterministic heightfield island, runway, rings, dressing
- `game/src/render.js` — pseudo-3D terrain, objects, plane and cockpit rendering
- `game/src/hud.js` — instruments, minimap, overlays
- `game/src/missions.js` — mission flow and scoring
- `game/src/input.js` — keyboard + mouse
- `game/src/audio.js` — procedural WebAudio engine / wind / chimes
- `game/src/config.js` — shared constants and math helpers
- `screenshots/` — captures of the game (`?demo=1..4` poses each scene)
- `main.ts` + `vendor/makefun-game.ts` — packaging: copies `game/` and
  `screenshots/` to the output directory and writes `dossier.json`

Run the packaging locally with:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see `LICENSE`. All art, names and sounds are original and generated
in code; no external assets.
