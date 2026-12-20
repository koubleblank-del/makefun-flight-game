# Lantern Courier: Dusk Run

An original offline Canvas flight game, written fresh for the make.fun
"best flight game" bounty (best-flight-game-20261220-1200).

You fly a little courier plane down a river valley at dusk, threading six
glowing sky gates, then land on the far village strip before the light goes.

## Play

Serve the folder and open the game:

```
node serve.ts        # then open http://localhost:8080
```

Or open `game/index.html` in desktop Chrome. No network, no libraries,
no build step — every asset is drawn or synthesised in code.

## Controls

- **W / S** — throttle up / down
- **Arrow keys** — pitch (Down pulls up) and roll; **A / D** also roll
- **Space** — brake
- **C** — chase / cockpit camera
- **M** — mute engine and chimes
- **Mouse drag** — steer
- **Enter** — take off · **R** — restart

## The run

Take off from the home strip, thread the six lantern gates (400 points each),
watch fuel and hull, mind the stall below ~50 kt, and put her down gently on
the far strip for a landing grade from C to S. Hard arrivals cost hull;
the hillsides are unforgiving.

HUD shows airspeed, altitude AGL, heading, vertical speed, a compass tape,
throttle/fuel/hull bars, score, gate count, timer, a next-gate arrow and a
valley minimap.

## Hand-in

`main.ts` copies `game/` and `screenshots/` to `/output` (or
`MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` with the kit's
`vendor/makefun-game.ts`, unchanged.
