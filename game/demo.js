// ============================================================
// DEMO MODE — Automated showcase sequence
// ============================================================

// --- Math helpers ---

export function lerp(a, b, t) {
    t = Math.max(0, Math.min(1, t));
    return a + (b - a) * t;
}

export function smoothstep(t) {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
}

// --- DemoController ---

export class DemoController {
    constructor(api, steps) {
        this.api = api;
        this.steps = steps;
        this.running = false;
        this.stepIndex = 0;
        this.stepElapsed = 0;
    }

    start() {
        this.running = true;
        this.stepIndex = 0;
        this.stepElapsed = 0;
        if (this.steps.length > 0) {
            this.steps[0].onEnter();
        }
    }

    stop() {
        if (this.running && this.stepIndex < this.steps.length) {
            this.steps[this.stepIndex].onExit();
        }
        this.running = false;
    }

    update(delta) {
        if (!this.running || this.stepIndex >= this.steps.length) return;

        this.stepElapsed += delta;
        const step = this.steps[this.stepIndex];

        if (this.stepElapsed >= step.duration) {
            step.onExit();
            this.stepIndex++;
            if (this.stepIndex >= this.steps.length) {
                this.running = false;
                this.api.endDemo();
                return;
            }
            this.stepElapsed = 0;
            this.steps[this.stepIndex].onEnter();
        } else {
            step.onUpdate(this.stepElapsed, delta);
        }
    }
}

// --- Demo timeline builder ---

export function buildDemoTimeline(api) {
    // Track demo-local state
    let fireTimer = 0;
    let zylonSectorX = 5;
    let zylonSectorY = 2;
    let starbaseSectorX = 10;
    let starbaseSectorY = 5;

    function findZylonSector() {
        const galaxy = api.getGalaxy();
        for (let y = 0; y < galaxy.height; y++) {
            for (let x = 0; x < galaxy.width; x++) {
                const s = galaxy.sectors[y * galaxy.width + x];
                if (s.zylons > 0 && !(x === galaxy.playerX && y === galaxy.playerY)) {
                    return { x, y };
                }
            }
        }
        return { x: zylonSectorX, y: zylonSectorY };
    }

    function findStarbaseSector() {
        const galaxy = api.getGalaxy();
        for (let y = 0; y < galaxy.height; y++) {
            for (let x = 0; x < galaxy.width; x++) {
                const s = galaxy.sectors[y * galaxy.width + x];
                if (s.starbase && !(x === galaxy.playerX && y === galaxy.playerY)) {
                    return { x, y };
                }
            }
        }
        return { x: starbaseSectorX, y: starbaseSectorY };
    }

    function ensureEnergy() {
        const state = api.getState();
        if (state.energy < 5000) {
            api.setEnergy(9999);
        }
    }

    function aimToward(targetX, targetY, targetZ, elapsed, duration) {
        const camPos = api.getCameraPosition();
        const dx = targetX - camPos.x;
        const dy = targetY - camPos.y;
        const dz = targetZ - camPos.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist < 1) return;

        const targetYaw = Math.atan2(-dx, -dz);
        const targetPitch = Math.asin(Math.max(-1, Math.min(1, -dy / dist)));

        const state = api.getState();
        const t = smoothstep(Math.min(elapsed / duration, 1));
        api.setPitch(lerp(state.pitch, targetPitch, t * 0.1));
        api.setYaw(lerp(state.yaw, targetYaw, t * 0.1));
    }

    function trackNearestEnemy(delta) {
        const combat = api.getCombat();
        const camPos = api.getCameraPosition();
        let nearest = null;
        let bestDist = Infinity;
        for (const e of combat.enemies) {
            if (e.hp <= 0) continue;
            const dx = e.x - camPos.x;
            const dy = e.y - camPos.y;
            const dz = e.z - camPos.z;
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (d < bestDist) {
                bestDist = d;
                nearest = e;
            }
        }
        if (!nearest) return;

        const dx = nearest.x - camPos.x;
        const dy = nearest.y - camPos.y;
        const dz = nearest.z - camPos.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist < 1) return;

        const targetYaw = Math.atan2(-dx, -dz);
        const targetPitch = Math.asin(Math.max(-1, Math.min(1, -dy / dist)));

        const state = api.getState();
        const trackSpeed = 0.08;
        api.setYaw(state.yaw + (targetYaw - state.yaw) * trackSpeed);
        api.setPitch(state.pitch + (targetPitch - state.pitch) * trackSpeed);
    }

    return [
        // Step 0: Accelerate, show message, gentle camera sweep (3s)
        {
            duration: 3.0,
            onEnter() {
                api.showMessage('DEMO MODE', 999999);
                api.showDemoIndicator(true);
            },
            onUpdate(elapsed, delta) {
                const speedTarget = 7;
                const t = smoothstep(elapsed / 3.0);
                const speedLevel = Math.round(lerp(0, speedTarget, t));
                api.setSpeed(speedLevel);
                // Gentle yaw sweep
                const state = api.getState();
                api.setYaw(state.yaw + delta * 0.15);
            },
            onExit() {},
        },

        // Step 1: Cruise at speed, scan camera left/right (3s)
        {
            duration: 3.0,
            onEnter() {
                api.showMessage('SCANNING SECTOR...', 3000);
            },
            onUpdate(elapsed, delta) {
                const state = api.getState();
                const sweep = Math.sin(elapsed * 2.0) * 0.3;
                api.setYaw(state.yaw + sweep * delta);
            },
            onExit() {},
        },

        // Step 2: Open galactic chart, animate cursor to Zylon sector (3s)
        {
            duration: 3.0,
            onEnter() {
                const zSector = findZylonSector();
                zylonSectorX = zSector.x;
                zylonSectorY = zSector.y;
                api.setSpeed(0);
                api.openChart();
            },
            onUpdate(elapsed, delta) {
                // Animate cursor toward Zylon sector
                const galaxy = api.getGalaxy();
                if (elapsed > 0.5 && elapsed < 2.5) {
                    const progress = (elapsed - 0.5) / 2.0;
                    const tx = Math.round(lerp(galaxy.cursorX, zylonSectorX, progress * 0.3));
                    const ty = Math.round(lerp(galaxy.cursorY, zylonSectorY, progress * 0.3));
                    if (tx !== galaxy.cursorX || ty !== galaxy.cursorY) {
                        const dx = Math.sign(tx - galaxy.cursorX);
                        const dy = Math.sign(ty - galaxy.cursorY);
                        if (dx !== 0) api.moveCursor(dx, 0);
                        if (dy !== 0) api.moveCursor(0, dy);
                    }
                }
            },
            onExit() {
                // Snap cursor to target
                api.setCursor(zylonSectorX, zylonSectorY);
            },
        },

        // Step 3: Hyperwarp to Zylon sector (4s)
        {
            duration: 4.0,
            onEnter() {
                ensureEnergy();
                api.startHyperwarp();
            },
            onUpdate(elapsed, delta) {
                // Enable shields as soon as warp completes (at ~2.5s) to survive enemy fire
                if (elapsed > 2.6) {
                    const s = api.getState();
                    if (!s.shields) {
                        api.setShields(true);
                        api.setComputer(true);
                    }
                    ensureEnergy();
                }
            },
            onExit() {
                // Safety: ensure shields are on before combat
                api.setShields(true);
                api.setComputer(true);
                ensureEnergy();
            },
        },

        // Step 4: Combat setup — speed 5, pan toward enemies (2s)
        {
            duration: 2.0,
            onEnter() {
                api.setSpeed(5);
                api.setView(1); // fore view
                ensureEnergy();
            },
            onUpdate(elapsed, delta) {
                trackNearestEnemy(delta);
                ensureEnergy();
            },
            onExit() {},
        },

        // Step 5: Track nearest enemy, fire torpedoes every 0.6s (6s)
        {
            duration: 6.0,
            onEnter() {
                fireTimer = 0;
            },
            onUpdate(elapsed, delta) {
                trackNearestEnemy(delta);
                fireTimer += delta;
                if (fireTimer >= 0.6) {
                    fireTimer = 0;
                    api.fireTorpedo();
                }
                ensureEnergy();
            },
            onExit() {},
        },

        // Step 6: Switch to AFT VIEW briefly, look around (2.5s)
        {
            duration: 2.5,
            onEnter() {
                api.setView(-1);
                api.showMessage('AFT VIEW', 2500);
            },
            onUpdate(elapsed, delta) {
                const state = api.getState();
                api.setYaw(state.yaw + delta * 0.4);
                ensureEnergy();
            },
            onExit() {
                api.setView(1);
            },
        },

        // Step 7: Continue combat, fire faster, force sector clear on exit (5s)
        {
            duration: 5.0,
            onEnter() {
                fireTimer = 0;
                api.showMessage('ENGAGING TARGETS', 3000);
            },
            onUpdate(elapsed, delta) {
                trackNearestEnemy(delta);
                fireTimer += delta;
                if (fireTimer >= 0.4) {
                    fireTimer = 0;
                    api.fireTorpedo();
                }
                ensureEnergy();
            },
            onExit() {
                // Force sector clear for demo progression
                api.forceSectorClear();
            },
        },

        // Step 8: Open chart, animate cursor to starbase sector (3s)
        {
            duration: 3.0,
            onEnter() {
                const sSector = findStarbaseSector();
                starbaseSectorX = sSector.x;
                starbaseSectorY = sSector.y;
                api.setSpeed(0);
                api.openChart();
            },
            onUpdate(elapsed, delta) {
                const galaxy = api.getGalaxy();
                if (elapsed > 0.5 && elapsed < 2.5) {
                    const progress = (elapsed - 0.5) / 2.0;
                    const tx = Math.round(lerp(galaxy.cursorX, starbaseSectorX, progress * 0.3));
                    const ty = Math.round(lerp(galaxy.cursorY, starbaseSectorY, progress * 0.3));
                    if (tx !== galaxy.cursorX || ty !== galaxy.cursorY) {
                        const dx = Math.sign(tx - galaxy.cursorX);
                        const dy = Math.sign(ty - galaxy.cursorY);
                        if (dx !== 0) api.moveCursor(dx, 0);
                        if (dy !== 0) api.moveCursor(0, dy);
                    }
                }
            },
            onExit() {
                api.setCursor(starbaseSectorX, starbaseSectorY);
            },
        },

        // Step 9: Hyperwarp to starbase sector (4s)
        {
            duration: 4.0,
            onEnter() {
                ensureEnergy();
                api.startHyperwarp();
            },
            onUpdate(elapsed, delta) {},
            onExit() {},
        },

        // Step 10: Approach starbase at speed 2, aim toward starbase (5s)
        {
            duration: 5.0,
            onEnter() {
                api.setSpeed(2);
                api.showMessage('APPROACHING STARBASE', 4000);
            },
            onUpdate(elapsed, delta) {
                aimToward(0, 0, -400, elapsed, 5.0);
            },
            onExit() {},
        },

        // Step 11: Wait for docking (4s)
        {
            duration: 4.0,
            onEnter() {
                api.setSpeed(3);
            },
            onUpdate(elapsed, delta) {
                aimToward(0, 0, -400, elapsed, 2.0);
            },
            onExit() {},
        },

        // Step 12: Show end message, end demo (3s)
        {
            duration: 3.0,
            onEnter() {
                api.setSpeed(0);
                api.showMessage('PRESS ANY KEY TO PLAY', 999999);
            },
            onUpdate(elapsed, delta) {},
            onExit() {},
        },
    ];
}
