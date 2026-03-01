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

The entire game lives in three files — `main.js`, `index.html`, `style.css` — with no build-time framework.

### main.js Structure

Single-file game engine organized into labeled sections (search for `// ===`):

- **CONSTANTS** — All tuning values (speeds, energy costs, timers)
- **GAME STATE** — `state` object (ship status, controls, flags) and `galaxy` object (sector grid, player/cursor position)
- **GALAXY** — 16×8 flat array of sectors (`galaxy.sectors[y * 16 + x]`), each with `{x, y, zylons, starbase}`. `initGalaxy()` randomly places starbases and Zylon groups. Zylons move periodically via `moveZylons()`.
- **THREE.JS SETUP** — Scene, camera (first-person), WebGL renderer
- **POINTER LOCK** — Click-to-capture mouse; all mouse look uses `movementX/Y` deltas
- **STARFIELD** — 4000 points with custom ShaderMaterial for variable sizes. Stars wrap around camera in the game loop to create infinite space.
- **TORPEDOES** — Pooled mesh array; dual-fire from left/right offsets. `fireTorpedo()` creates, `updateTorpedoes()` moves, `clearTorpedoes()` removes all.
- **GALACTIC CHART** — HTML overlay (`#galactic-chart`) rendered by `renderChart()`. Arrow keys move cursor, G toggles, H initiates hyperwarp.
- **HYPERWARP** — `startHyperwarp()` begins warp (fast star streaming + CSS overlay), `completeHyperwarp()` teleports player and resets camera.
- **GAME LOOP** — `animate()` via `requestAnimationFrame` with manual delta timing (`performance.now()`). Handles energy drain, ship orientation (pre-allocated quaternions `_qShip`), camera view (fore/aft via `_qAft`), star wrapping, torpedo updates.

### Key Patterns

- **Pre-allocated vectors**: All Vector3/Quaternion/Matrix4 used per-frame are prefixed with `_` and allocated once at module scope to avoid GC pressure.
- **Ship vs Camera orientation**: `_qShip` = actual ship heading (from `state.pitch`/`state.yaw`). Camera copies ship quaternion, then multiplies by `_qAft` (180° Y rotation) when in aft view. Movement always uses `_qShip`.
- **State flags control flow**: `state.chartOpen`, `state.warping`, `state.paused`, `state.gameOver` gate input handling and animation branches.
- **DOM helper**: `const $ = (id) => document.getElementById(id)` used throughout.

### HUD (HTML/CSS overlay)

All UI is HTML positioned over the Three.js canvas via `#ui-container` with `pointer-events: none`. Three-column bottom layout: status panel (left), PESCLR damage indicators (center), message console (right). Galactic chart is a separate full-screen overlay at higher z-index.

## Game Controls

`0-9` speed, `S` shields, `F`/`A` fore/aft view, `C` computer, `G` galactic chart, `H` hyperwarp (on chart), `Space`/click fire torpedoes, `P` pause, mouse aim (pointer lock).

## Development Status

Phases 1-2 complete (engine, controls, starfield, torpedoes, HUD, galactic chart, hyperwarp, galaxy simulation). Phases 3-5 remain: combat (enemy spawning/AI/hit detection), game loop (damage/docking/win-loss/difficulty), and polish (audio/menu/effects).
