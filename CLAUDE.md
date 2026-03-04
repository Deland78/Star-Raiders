# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Web recreation of Atari's 1979 Star Raiders — a first-person 3D space combat simulator. Single-player game where the player defends against a Zylon fleet across a 128-sector galaxy. Built with vanilla JS + Three.js, bundled by Vite.

The full game design spec is in `star_raiders_prd.md`.

## Commands

- `npm run dev` — Start Vite dev server (hot reload)
- `npm run build` — Production build to `dist/`
- `npm run preview` — Preview production build

No test framework or linter is configured.

## Architecture

Main game engine in `main.js` with supporting modules under `game/`:

- `main.js` — Scene, rendering, game loop, HUD, input, SRS, targeting overlay
- `game/combat.js` — Enemy types/spawning, AI, firing, hit handling, targeting computer logic
- `game/collision.js` — Torpedo–enemy and shot–player hit detection
- `game/audio.js` — Web Audio synthesized sounds (engine hum, torpedoes, explosions, warnings, mute toggle)
- `game/demo.js` — Automated demo mode controller and timeline
- `index.html` — HTML structure: UI overlays, SRS canvas, targeting overlay canvas, debug overlay, help panel
- `style.css` — All styling: HUD layout, SRS positioning, targeting overlay, debug overlay, animations

### main.js Structure

Single-file game engine organized into labeled sections (search for `// ===`):

- **CONSTANTS** — All tuning values (speeds, energy costs, timers, SRS dimensions)
- **DIFFICULTY SETTINGS** — Four levels (novice/pilot/warrior/commander) scaling enemy speed, fire rate, energy drain, damage
- **GAME STATE** — `state` object (ship status, controls, flags, `targetSpeed` for gradual acceleration) and `galaxy` object (sector grid, player/cursor position)
- **GALAXY** — 16×8 flat array of sectors (`galaxy.sectors[y * 16 + x]`), each with `{x, y, zylons, starbase}`. `initGalaxy()` randomly places starbases and Zylon groups. Zylons move periodically via `moveZylons()`.
- **COMBAT STATE** — `combat` object holding enemies, meshes, enemy shots, shot meshes, locked target. `spawnCombatEnemies()` creates enemies with per-enemy cloned materials for individual wireframe control.
- **THREE.JS SETUP** — Scene, camera (first-person), WebGL renderer
- **POINTER LOCK** — Click-to-capture mouse; all mouse look uses `movementX/Y` deltas
- **STARFIELD** — 4000 points with custom ShaderMaterial for variable sizes. Stars wrap around camera in the game loop to create infinite space.
- **TORPEDOES** — Pooled mesh array; dual-fire from left/right offsets. `fireTorpedo()` creates, `updateTorpedoes()` moves, `clearTorpedoes()` removes all.
- **GALACTIC CHART** — HTML overlay (`#galactic-chart`) rendered by `renderChart()`. Arrow keys move cursor, G toggles, H initiates hyperwarp.
- **HYPERWARP** — `startHyperwarp()` begins warp (fast star streaming + CSS overlay), `completeHyperwarp()` teleports player and resets camera.
- **SHORT-RANGE SCANNER** — 180×180 canvas radar (upper-right). Heading-up display with distance rings, enemy blips (color-coded by type), starbase diamond, locked target pulse, elevation indicators.
- **TARGETING COMPUTER OVERLAY** — Full-screen transparent canvas. Diamond brackets on locked/nearest enemy, off-screen directional arrows, enemy "+" markers always visible.
- **GAME LOOP** — `animate()` via `requestAnimationFrame` with manual delta timing. Handles gradual speed ramping (`state.speed` toward `state.targetSpeed`), energy drain, ship orientation (pre-allocated quaternions `_qShip`), camera view (fore/aft via `_qAft`), combat tick, star wrapping, torpedo updates, SRS/targeting drawing.

### game/combat.js Structure

- **ENEMY_TYPES** — `{hp, speed, radius, fireRate, points, accel}` for fighter/cruiser/basestar
- **createEnemy()** — Creates enemy with `currentSpeed: 0` (starts stationary, accelerates to `speed`)
- **updateEnemyAI()** — Per-type movement AI. Enemies at ≤50% HP enter flee mode: move away from player with evasive zigzag, rapid direction changes. `enemy.fleeing` flag exposed for visual effects.
- **applyHit()** — Decrements HP; forces immediate flee (resets `aiTimer`) when crossing 50% threshold
- **updateEnemyFiring()** — Range-gated firing with per-type spread
- **combatTick()** — Orchestrates one frame: torpedo hits, AI, firing, shot movement, player damage, sector clear check

### Key Patterns

- **Pre-allocated vectors**: All Vector3/Quaternion/Matrix4 used per-frame are prefixed with `_` and allocated once at module scope to avoid GC pressure.
- **Ship vs Camera orientation**: `_qShip` = actual ship heading (from `state.pitch`/`state.yaw`). Camera copies ship quaternion, then multiplies by `_qAft` (180° Y rotation) when in aft view. Movement always uses `_qShip`.
- **State flags control flow**: `state.chartOpen`, `state.warping`, `state.paused`, `state.gameOver` gate input handling and animation branches.
- **Gradual acceleration**: Keys 0-9 set `state.targetSpeed`; game loop ramps `state.speed` toward it at `MAX_SPEED/9` per second (~1 speed level/sec). Demo mode bypasses this.
- **Per-enemy materials**: Each enemy mesh gets a cloned material so wireframe can be toggled individually (fleeing enemies cycle solid/wireframe).
- **DOM helper**: `const $ = (id) => document.getElementById(id)` used throughout.

### HUD (HTML/CSS overlay)

All UI is HTML positioned over the Three.js canvas via `#ui-container` with `pointer-events: none`. Three-column bottom layout: status panel (left), PESCLR damage indicators (center), message console (right). Galactic chart is a separate full-screen overlay at higher z-index. SRS canvas upper-right (z-index 12), targeting overlay full-screen (z-index 11), debug overlay fixed upper-right below SRS (z-index 100).

## Game Controls

`0-9` speed (gradual acceleration), `S` shields, `F`/`A` fore/aft view, `C` computer, `G` galactic chart, `H` hyperwarp (on chart), `Space`/click fire torpedoes, `P` pause, `Q` mute, `X` debug overlay, `?` help overlay, mouse aim (pointer lock).

## Development Status

Phases 1-4 complete: engine, controls, starfield, torpedoes, HUD, galactic chart, hyperwarp, galaxy simulation, combat (enemy spawning, multi-type AI with flee behavior, hit detection, targeting computer with homing), game loop (energy/damage/docking/win-loss/difficulty scaling), audio system, visual effects, demo mode, SRS radar, targeting overlay. Phase 5 (polish) partially complete.
