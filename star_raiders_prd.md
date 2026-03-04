# Product Requirements Document (PRD): Star Raiders Web App

## 1. Overview
**Project Name:** Star Raiders Web App Recreation
**Target Audience:** Retro gamers, fans of classic space simulators, and general web game players.
**Platform:** Desktop web browsers (Chrome, Firefox, Edge, Safari).
**Goal:** Create a faithful, single-player web-based recreation of Atari's groundbreaking 1979 space combat simulator, *Star Raiders*. The game must capture the original's 3D first-person perspective, resource management, and strategic sector-based combat while leveraging modern web technologies for smooth performance and accessibility.

## 2. Core Gameplay Loop
The player pilots a Star Cruiser defending the Atarian Federation from an invading Zylon fleet.
1.  **Strategic View:** Player consults the Galactic Map to locate Zylon forces and friendly starbases.
2.  **Navigation:** Player uses finite energy to "Hyperwarp" to a targeted sector.
3.  **Combat:** In occupied sectors, the player engages in real-time 3D space combat from a first-person cockpit view to destroy all Zylon ships.
4.  **Resource Management:** Player must manage energy and ship damage.
5.  **Refueling/Repair:** Player navigates to sectors containing friendly starbases to dock, repair damage, and replenish energy.
6.  **Victory/Defeat:** The game is won when all Zylon ships are destroyed. The game is lost if the player's ship is destroyed, runs out of energy, or if all friendly starbases are destroyed.

## 3. Gameplay Mechanics

### 3.1 World Map (Galactic Chart)
*   The galaxy is a 2D grid containing 128 discrete sectors.
*   Sectors can be:
    *   **Empty:** Safe space.
    *   **Occupied (Zylons):** Contains enemy ships. The map indicates the number and type of enemies.
    *   **Occupied (Starbase):** Contains a friendly base for resupply/repair.
*   The Galactic Chart is a crucial strategic interface, acting as a long-range scanner.
*   Zylons move between sectors over time, occasionally surrounding and eventually destroying starbases if the player does not intervene.

### 3.2 Navigation (Hyperwarp)
*   Movement between sectors requires "Hyperwarp."
*   **Energy Cost:** Warping consumes significant energy. Costs increase based on distance and exact placement within the destination sector.
*   **Skill Component (Higher Difficulties):** During a warp, the player must keep a moving reticle centered. Failure to do so results in arriving off-target or taking damage.

### 3.3 Combat (Real-time 3D)
*   **Perspective:** First-person view from the cockpit with a streaming 3D starfield indicating motion.
*   **Weapons:** Dual photon torpedoes fired linearly from the ship.
*   **Views:** Ability to switch between forward (Fore) and backward (Aft) views.
*   **Targeting Computer:** An optional system that helps track enemies and eventually achieve a "Target Lock." When locked, fired torpedoes will home in on the target.

### 3.4 Resource Management & Ship Systems
*   **Energy:** The primary resource. Consumed by moving, hyperwarping, taking damage (with shields up), and firing weapons. Constant management is required.
*   **Shields:** Can be toggled on/off. When on, they protect against instant destruction but consume energy when hit. When off, any collision or enemy fire results in an immediate Game Over.
*   **Damage System (PESCLR):** The ship can sustain localized damage to six specific systems if hit:
    *   **P (Photon Torpedoes):** Weapons fail or fire erratically.
    *   **E (Engines):** Ship speed is severely reduced.
    *   **S (Shields):** Shields flicker or fail completely.
    *   **C (Computer):** Targeting computer fails.
    *   **L (Long-Range Scan):** Galactic chart becomes unavailable or glitchy.
    *   **R (Radio/Subspace Communications):** Mutes alerts regarding starbases under attack.

### 3.5 Difficulty Levels
The game should feature four distinct difficulties: Novice, Pilot, Warrior, and Commander.
*   Higher difficulties increase enemy count, aggression, speed, and accuracy.
*   Higher difficulties introduce the manual steering requirement during Hyperwarp.
*   Higher difficulties increase the rate at which energy is consumed and the likelihood of system damage.

## 4. Characters & Entities

### 4.1 The Player (Star Cruiser)
*   The vessel controlled by the player. See section 3 for capabilities.

### 4.2 Friendly Forces (Starbases)
*   Stationary objects located in specific sectors.
*   Players must fly into them to initiate a resupply/repair sequence.
*   Vulnerable to Zylon attack.

### 4.3 Enemies (Zylon Fleet)
All enemy types have gradual acceleration (start stationary, ramp to max speed at type-specific rates). When damaged below 50% HP, enemies enter flee mode — moving away from the player with evasive zigzag maneuvers and cycling between solid and wireframe rendering.

1.  **Fighters:** Small, fast, erratic. Designed for quick, close-range attacks. 3 HP, fastest acceleration (~3s to max speed). 50 points.
2.  **Cruisers:** Medium patrol ships. Moderately fast, orbit at medium distance. 6 HP, moderate acceleration (~9s to max speed). 100 points.
3.  **Basestars:** Massive fortresses. Slow drift toward player. 12 HP, slowest acceleration (~27s to max speed). 200 points.

## 5. User Interface (UI) & Controls

### 5.1 Screens
1.  **Title/Menu Screen:** Options to select difficulty and start the game.
2.  **Cockpit View (Main Gameplay):**
    *   3D view window (Fore/Aft).
    *   Targeting display (small radar-like reticle).
    *   Status indicators (Energy level, Shield status, Current Sector, active Damage indicators - PESCLR).
    *   Messages/Alert console.
3.  **Galactic Chart (Map View):**
    *   Grid view of the galaxy.
    *   Cursor for selecting jump destinations.
    *   Legend indicating symbols for enemies, bases, and player location.

### 5.2 Default Web Controls (Keyboard + Mouse)
*   **Mouse Movement:** Controls ship pitch (up/down) and yaw (left/right). (Alternative: Arrow Keys/WASD).
*   **Left Mouse Click (or Spacebar):** Fire photon torpedoes.
*   **Keys 0-9:** Set sublight engine speed (0 is stop, 9 is max).
*   **'F' Key:** Fore View.
*   **'A' Key:** Aft View.
*   **'C' Key:** Toggle Attack Computer.
*   **'G' Key:** Toggle Galactic Map.
*   **'H' Key:** Engage Hyperwarp (once destination is set on map).
*   **'S' Key:** Toggle Shields.
*   **'P' Key:** Pause.

## 6. Audio & Visuals

### 6.1 Visuals
*   **Aesthetic:** Retro 80s wireframe/low-poly aesthetic to evoke the original, but rendered cleanly at modern resolutions.
*   Colors should be stark: Black space, white stars, colorful indicators (e.g., green for computer, blue overlay for shields, red for enemies).
*   Smooth, 60fps rendering of the 3D starfield to ensure a sense of speed and combat fluidity.

### 6.2 Audio
*   Synthesized, classic arcade sound effects.
*   Key sounds needed: Engine hum (varying by speed), laser/photon fire, explosions, shield hits, hyperwarp sequence, warning alarms (low energy, starbase under attack).

## 7. Technical Requirements

### 7.1 Architecture & Stack
*   **Core:** HTML5 Canvas or WebGL (via Three.js or similar library) for 3D rendering.
*   **Logic:** Modern Vanilla JavaScript (ES6+). Avoid heavy frontend frameworks (React/Angular) unless strictly necessary for UI state management outside the canvas.
*   **Audio:** Web Audio API.

### 7.2 Performance
*   Must maintain a stable 60 FPS on average modern desktop hardware.
*   Fast load times (minimal asset sizes, utilizing procedural generation where possible).

### 7.3 Responsiveness
*   While primarily designed for desktop, the canvas should scale appropriately to different browser window sizes. (Mobile support via touch controls is out of scope for V1).

## 8. Development Phases

*   **Phase 1: Prototyping & Core Engine.** Setup rendering engine, 3D starfield movement, basic ship controls, and keyboard input handling.
*   **Phase 2: Game World & Navigation.** Implement the Galactic Chart, sector grid data structure, and the Hyperwarp transition sequence.
*   **Phase 3: Combat Systems.** Introduce enemy spawning, basic AI movement, weapon firing, collision detection (or raycasting for hits), and the targeting computer.
*   **Phase 4: Game Loop & State.** Implement the energy system, localized damage system (PESCLR), starbase docking/repair, and win/loss conditions.
*   **Phase 5: Polish & Audio.** Add sound effects, refine visuals, implement difficulty scaling, and finalize UI elements.
