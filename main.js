import * as THREE from 'three';
import {
    spawnEnemiesForSector,
    sectorEnemyCount,
    combatTick,
    findTargetLock,
    computeHomingDirection,
    ENEMY_TYPES,
} from './game/combat.js';
import {
    initAudio, playTorpedoFire, playExplosion, playShieldHit,
    playPlayerHit, playPlayerDestroyed, playHyperwarpStart,
    playHyperwarpEnd, playWarning, playTargetLock, playDock,
    playSectorClear, updateEngineHum, stopEngineHum, toggleMute,
} from './game/audio.js';
import { DemoController, buildDemoTimeline } from './game/demo.js';

// ============================================================
// CONSTANTS
// ============================================================
const STAR_COUNT = 4000;
const STAR_BOUNDS = 2000;
const MAX_SPEED = 400; // 5x boost (was 80)
const MAX_ENERGY = 9999;
const TORPEDO_SPEED = 1500;
const TORPEDO_LIFETIME = 2.0;
const TORPEDO_COOLDOWN = 0.25;
const ENERGY_BASE_DRAIN = 0.5;
const ENERGY_MOVE_DRAIN = 5;
const ENERGY_SHIELD_DRAIN = 2;
const ENERGY_TORPEDO_COST = 20;
const WARP_ENERGY_PER_SECTOR = 100;
const WARP_DURATION = 2.5;
const WARP_SPEED = 50000;
const ZYLON_MOVE_INTERVAL = 25; // seconds between Zylon movements
const TARGETING_CONE = 0.3; // half-angle in radians for target lock
const HOMING_STRENGTH = 0.08; // how aggressively torpedoes home
const SRS_SIZE = 180;
const SRS_CENTER = 90;
const SRS_RANGE = 1000;
const SRS_SCALE = SRS_CENTER / SRS_RANGE;

// ============================================================
// DIFFICULTY SETTINGS
// ============================================================
const DIFFICULTIES = {
    novice:    { label: 'NOVICE',    enemySpeedMul: 0.6, enemyFireMul: 0.5, energyDrainMul: 0.7, damageMul: 0.5, zylonGroups: [15, 20] },
    pilot:     { label: 'PILOT',     enemySpeedMul: 0.8, enemyFireMul: 0.8, energyDrainMul: 0.85, damageMul: 0.8, zylonGroups: [18, 25] },
    warrior:   { label: 'WARRIOR',   enemySpeedMul: 1.0, enemyFireMul: 1.0, energyDrainMul: 1.0, damageMul: 1.0, zylonGroups: [20, 30] },
    commander: { label: 'COMMANDER', enemySpeedMul: 1.3, enemyFireMul: 1.4, energyDrainMul: 1.3, damageMul: 1.5, zylonGroups: [25, 35] },
};
let difficulty = DIFFICULTIES.pilot; // default, set by menu
let demoActive = false;
let demoController = null;
let debugVisible = true;

// ============================================================
// GAME STATE
// ============================================================
const state = {
    speed: 0,
    targetSpeed: 0,
    speedLevel: 0,
    energy: MAX_ENERGY,
    shields: false,
    view: 1,          // 1 = fore, -1 = aft
    computer: false,
    paused: false,
    pitch: 0,
    yaw: 0,
    torpedoCooldown: 0,
    pointerLocked: false,
    gameOver: false,
    damage: { P: false, E: false, S: false, C: false, L: false, R: false },
    score: 0,
    // Chart & Warp
    chartOpen: false,
    warping: false,
    warpTime: 0,
    warpTarget: null,
};

// ============================================================
// GALAXY
// ============================================================
const galaxy = {
    width: 16,
    height: 8,
    sectors: [],     // flat array [y * 16 + x]
    playerX: 7,
    playerY: 3,
    cursorX: 7,
    cursorY: 3,
    totalZylons: 0,
    zylonMoveTimer: ZYLON_MOVE_INTERVAL,
};

function getSector(x, y) {
    return galaxy.sectors[y * galaxy.width + x];
}

function initGalaxy() {
    galaxy.sectors = [];
    for (let y = 0; y < galaxy.height; y++) {
        for (let x = 0; x < galaxy.width; x++) {
            galaxy.sectors.push({ x, y, zylons: 0, starbase: false });
        }
    }

    // Place 3-4 starbases, not on player start
    const baseCount = 3 + Math.floor(Math.random() * 2);
    let placed = 0;
    while (placed < baseCount) {
        const idx = Math.floor(Math.random() * 128);
        const s = galaxy.sectors[idx];
        if (!s.starbase && !(s.x === galaxy.playerX && s.y === galaxy.playerY)) {
            s.starbase = true;
            placed++;
        }
    }

    // Place Zylon groups based on difficulty (each group = 1-3 ships)
    const [minGroups, maxGroups] = difficulty.zylonGroups;
    const groupCount = minGroups + Math.floor(Math.random() * (maxGroups - minGroups + 1));
    for (let i = 0; i < groupCount; i++) {
        let idx;
        do {
            idx = Math.floor(Math.random() * 128);
        } while (
            galaxy.sectors[idx].x === galaxy.playerX &&
            galaxy.sectors[idx].y === galaxy.playerY
        );
        galaxy.sectors[idx].zylons += 1 + Math.floor(Math.random() * 3);
    }

    countZylons();
}

function countZylons() {
    galaxy.totalZylons = 0;
    for (const s of galaxy.sectors) {
        galaxy.totalZylons += s.zylons;
    }
}

function moveZylons() {
    // Some Zylon groups shift to adjacent sectors
    // Iterate a copy of current state to avoid double-moves
    const moves = [];
    for (let i = 0; i < galaxy.sectors.length; i++) {
        const s = galaxy.sectors[i];
        if (s.zylons > 0 && Math.random() < 0.25) {
            const dx = Math.floor(Math.random() * 3) - 1;
            const dy = Math.floor(Math.random() * 3) - 1;
            if (dx === 0 && dy === 0) continue;
            const nx = Math.max(0, Math.min(galaxy.width - 1, s.x + dx));
            const ny = Math.max(0, Math.min(galaxy.height - 1, s.y + dy));
            if (nx !== s.x || ny !== s.y) {
                moves.push({ from: i, to: ny * galaxy.width + nx, count: 1 });
            }
        }
    }
    for (const m of moves) {
        if (galaxy.sectors[m.from].zylons >= m.count) {
            galaxy.sectors[m.from].zylons -= m.count;
            galaxy.sectors[m.to].zylons += m.count;
        }
    }

    // Check starbases surrounded by Zylons
    checkStarbases();
}

function checkStarbases() {
    for (const s of galaxy.sectors) {
        if (!s.starbase) continue;
        let threats = 0;
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const nx = s.x + dx;
                const ny = s.y + dy;
                if (nx >= 0 && nx < galaxy.width && ny >= 0 && ny < galaxy.height) {
                    if (getSector(nx, ny).zylons > 0) threats++;
                }
            }
        }
        // Surrounded by 4+ Zylon groups = base under attack
        if (threats >= 4 && !state.damage.R) {
            showMessage('STARBASE UNDER ATTACK!', 4000);
        }
        // Surrounded by 6+ = destroyed
        if (threats >= 6 && Math.random() < 0.15) {
            s.starbase = false;
            if (!state.damage.R) {
                showMessage('STARBASE DESTROYED!', 5000);
            }
            // Check if all starbases gone
            const basesLeft = galaxy.sectors.filter(sec => sec.starbase).length;
            if (basesLeft === 0 && !state.gameOver) {
                state.gameOver = true;
                showMessage('ALL STARBASES DESTROYED - MISSION FAILED', 999999);
            }
        }
    }
}

// ============================================================
// COMBAT STATE
// ============================================================
const combat = {
    enemies: [],       // plain objects from combat.js
    enemyMeshes: [],   // Three.js meshes (parallel to enemies[])
    enemyShots: [],    // plain objects {x,y,z,vx,vy,vz,life}
    shotMeshes: [],    // Three.js meshes (parallel to enemyShots[])
    lockedTarget: null, // index into enemies[] or null
};

// Enemy mesh geometries (wireframe retro aesthetic)
const enemyGeometries = {
    fighter: new THREE.ConeGeometry(12, 30, 6),
    cruiser: new THREE.CylinderGeometry(7.5, 21, 42, 6),
    basestar: new THREE.OctahedronGeometry(33),
};
const enemyMaterials = {
    fighter: new THREE.MeshBasicMaterial({ color: 0xff3333 }),
    cruiser: new THREE.MeshBasicMaterial({ color: 0xff8800 }),
    basestar: new THREE.MeshBasicMaterial({ color: 0xff00ff }),
};
const shotGeom = new THREE.SphereGeometry(1.5, 4, 4);
const shotMat = new THREE.MeshBasicMaterial({ color: 0xff4444 });

function spawnCombatEnemies(zylonCount) {
    clearCombatState();
    if (zylonCount <= 0) return;

    combat.enemies = spawnEnemiesForSector(zylonCount);
    // Apply difficulty scaling to spawned enemies
    for (const e of combat.enemies) {
        e.speed *= difficulty.enemySpeedMul;
        e.accel *= difficulty.enemySpeedMul;
        e.fireRate /= difficulty.enemyFireMul; // faster fire = lower cooldown
        e.fireCooldown = e.fireRate * 0.5;
    }
    for (const e of combat.enemies) {
        const mat = enemyMaterials[e.type].clone();
        const mesh = new THREE.Mesh(enemyGeometries[e.type], mat);
        mesh.frustumCulled = false; // DEBUG: rule out frustum culling at large coords
        mesh.position.set(e.x, e.y, e.z);
        scene.add(mesh);
        combat.enemyMeshes.push(mesh);
    }
}

// ============================================================
// DOM ELEMENTS
// ============================================================
const $ = (id) => document.getElementById(id);
const speedEl = $('speed-display');
const energyEl = $('energy-display');
const shieldEl = $('shield-display');
const computerEl = $('computer-display');
const viewEl = $('view-indicator');
const messageEl = $('message-console');
const titleScreen = $('title-screen');
const reticle = $('targeting-reticle');
const sectorEl = $('sector-display');
const chartEl = $('galactic-chart');
const chartGrid = $('chart-grid');
const chartTarget = $('chart-target');
const chartCost = $('chart-cost');
const chartZylons = $('chart-zylons');
const warpOverlay = $('warp-overlay');
const demoIndicator = $('demo-indicator');
const helpOverlay = $('help-overlay');
const srsCanvas = $('srs-canvas');
const srsCtx = srsCanvas ? srsCanvas.getContext('2d') : null;
const targetingOverlay = $('targeting-overlay');
const targetingCtx = targetingOverlay ? targetingOverlay.getContext('2d') : null;
const debugEl = $('debug-overlay');

// ============================================================
// VISUAL EFFECTS
// ============================================================
const hitFlash = $('hit-flash');
const explosions = []; // {particles: [mesh], life: number}

function flashScreen(type) {
    if (!hitFlash) return;
    hitFlash.className = '';
    // Force reflow to restart animation
    void hitFlash.offsetWidth;
    hitFlash.className = type;
}

function spawnExplosion(x, y, z) {
    const particles = [];
    const count = 12;
    for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(
            new THREE.SphereGeometry(1, 4, 4),
            new THREE.MeshBasicMaterial({ color: 0xffaa00 }),
        );
        mesh.position.set(x, y, z);
        mesh.userData = {
            vx: (Math.random() - 0.5) * 200,
            vy: (Math.random() - 0.5) * 200,
            vz: (Math.random() - 0.5) * 200,
        };
        scene.add(mesh);
        particles.push(mesh);
    }
    explosions.push({ particles, life: 0.6 });
}

function updateExplosions(delta) {
    for (let i = explosions.length - 1; i >= 0; i--) {
        const exp = explosions[i];
        exp.life -= delta;
        if (exp.life <= 0) {
            for (const p of exp.particles) scene.remove(p);
            explosions.splice(i, 1);
            continue;
        }
        const fade = exp.life / 0.6;
        for (const p of exp.particles) {
            p.position.x += p.userData.vx * delta;
            p.position.y += p.userData.vy * delta;
            p.position.z += p.userData.vz * delta;
            p.scale.setScalar(fade * 2);
        }
    }
}

function clearCombatState() {
    for (const m of combat.enemyMeshes) scene.remove(m);
    for (const m of combat.shotMeshes) scene.remove(m);
    for (const exp of explosions) {
        for (const p of exp.particles) scene.remove(p);
    }
    explosions.length = 0;
    combat.enemies.length = 0;
    combat.enemyMeshes.length = 0;
    combat.enemyShots.length = 0;
    combat.shotMeshes.length = 0;
    combat.lockedTarget = null;
}

// ============================================================
// STARBASE
// ============================================================
let starbaseMesh = null;
let docking = false;
const DOCK_DISTANCE = 80;
const STARBASE_POS = { x: 0, y: 0, z: -400 }; // fixed position in sector

function createStarbaseMesh() {
    const group = new THREE.Group();
    // Central sphere
    const core = new THREE.Mesh(
        new THREE.SphereGeometry(15, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0x4488ff, wireframe: true }),
    );
    group.add(core);
    // Ring
    const ring = new THREE.Mesh(
        new THREE.TorusGeometry(30, 3, 8, 16),
        new THREE.MeshBasicMaterial({ color: 0x44ccff, wireframe: true }),
    );
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
    // Pylons
    for (const side of [-1, 1]) {
        const pylon = new THREE.Mesh(
            new THREE.CylinderGeometry(2, 2, 40, 4),
            new THREE.MeshBasicMaterial({ color: 0x4488ff, wireframe: true }),
        );
        pylon.position.set(side * 25, 0, 0);
        pylon.rotation.z = Math.PI / 2;
        group.add(pylon);
    }
    return group;
}

function spawnStarbase() {
    removeStarbase();
    starbaseMesh = createStarbaseMesh();
    starbaseMesh.position.set(STARBASE_POS.x, STARBASE_POS.y, STARBASE_POS.z);
    scene.add(starbaseMesh);
}

function removeStarbase() {
    if (starbaseMesh) {
        scene.remove(starbaseMesh);
        starbaseMesh = null;
    }
    docking = false;
}

function checkDocking(delta) {
    if (!starbaseMesh || docking || state.warping || state.gameOver) return;
    const dx = camera.position.x - starbaseMesh.position.x;
    const dy = camera.position.y - starbaseMesh.position.y;
    const dz = camera.position.z - starbaseMesh.position.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if (dist < DOCK_DISTANCE) {
        docking = true;
        state.speed = 0;
        state.targetSpeed = 0;
        state.speedLevel = 0;
        speedEl.textContent = '0';
        stopEngineHum();
        showMessage('DOCKING...', 2000);
        playDock();
        setTimeout(() => {
            if (!state.gameOver && gameStarted) {
                state.energy = MAX_ENERGY;
                state.damage = { P: false, E: false, S: false, C: false, L: false, R: false };
                updateDamageDisplay();
                updateEnergyDisplay();
                showMessage('DOCKED - REPAIRED AND REFUELED', 4000);
            }
            docking = false;
        }, 2000);
    }
}

// ============================================================
// THREE.JS SETUP
// ============================================================
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(
    75,
    window.innerWidth / window.innerHeight,
    0.1,
    10000
);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(window.devicePixelRatio);
document.body.appendChild(renderer.domElement);

// ============================================================
// POINTER LOCK
// ============================================================
function requestPointerLock() {
    renderer.domElement.requestPointerLock();
}

renderer.domElement.addEventListener('click', () => {
    if (!state.pointerLocked && !state.chartOpen && !titleScreen.style.display !== 'none') {
        requestPointerLock();
    }
});

document.addEventListener('pointerlockchange', () => {
    state.pointerLocked = document.pointerLockElement === renderer.domElement;
    if (reticle && !demoActive) {
        reticle.style.display = (state.pointerLocked && !state.chartOpen) ? 'block' : 'none';
    }
});

document.addEventListener('mousemove', (e) => {
    if (demoActive) return;
    if (!state.pointerLocked || state.paused || state.gameOver || state.chartOpen || state.warping) return;
    state.yaw -= e.movementX * 0.00032;
    state.pitch -= e.movementY * 0.00032;
    state.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, state.pitch));
});

document.addEventListener('mousedown', (e) => {
    if (demoActive) { stopDemo(); return; }
    if (state.pointerLocked && e.button === 0 && !state.chartOpen && !state.warping) {
        fireTorpedo();
    }
});

// ============================================================
// STARFIELD
// ============================================================
function createStarfield() {
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(STAR_COUNT * 3);
    const sizes = new Float32Array(STAR_COUNT);

    for (let i = 0; i < STAR_COUNT; i++) {
        positions[i * 3] = (Math.random() - 0.5) * STAR_BOUNDS;
        positions[i * 3 + 1] = (Math.random() - 0.5) * STAR_BOUNDS;
        positions[i * 3 + 2] = (Math.random() - 0.5) * STAR_BOUNDS;
        const r = Math.random();
        sizes[i] = r < 0.5 ? 3.0 : r < 0.8 ? 5.0 : 8.0;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

    const material = new THREE.ShaderMaterial({
        uniforms: {},
        vertexShader: `
            attribute float size;
            varying float vBrightness;
            void main() {
                vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
                float dist = -mvPosition.z;
                gl_PointSize = size * (200.0 / dist);
                gl_PointSize = clamp(gl_PointSize, 1.0, 10.0);
                vBrightness = clamp(1.0 - dist / ${STAR_BOUNDS.toFixed(1)}, 0.4, 1.0);
                gl_Position = projectionMatrix * mvPosition;
            }
        `,
        fragmentShader: `
            varying float vBrightness;
            void main() {
                float d = length(gl_PointCoord - vec2(0.5));
                if (d > 0.5) discard;
                float glow = 1.0 - smoothstep(0.0, 0.5, d);
                gl_FragColor = vec4(vec3(glow * vBrightness), 1.0);
            }
        `,
        transparent: true,
    });

    return new THREE.Points(geometry, material);
}

const starfield = createStarfield();
starfield.frustumCulled = false;
scene.add(starfield);

// ============================================================
// TORPEDOES
// ============================================================
const torpedoes = [];
const torpedoGeom = new THREE.BoxGeometry(1.0, 1.0, 8);
const torpedoMat = new THREE.MeshBasicMaterial({ color: 0x00ffcc });

function fireTorpedo() {
    if (state.torpedoCooldown > 0 || state.energy < ENERGY_TORPEDO_COST || state.gameOver) return;
    if (state.warping) return;

    if (state.damage.P && Math.random() < 0.5) {
        showMessage('PHOTONS MALFUNCTION');
        return;
    }

    state.torpedoCooldown = TORPEDO_COOLDOWN;
    state.energy -= ENERGY_TORPEDO_COST;
    playTorpedoFire();

    const dir = new THREE.Vector3(0, 0, -state.view);
    dir.applyQuaternion(_qShip);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(_qShip);

    for (const side of [-2, 2]) {
        const torpedo = new THREE.Mesh(torpedoGeom, torpedoMat);
        torpedo.position.copy(camera.position).add(right.clone().multiplyScalar(side));
        torpedo.quaternion.copy(_qShip);
        if (state.view === -1) torpedo.quaternion.multiply(_qAft);
        torpedo.userData = {
            velocity: dir.clone().multiplyScalar(TORPEDO_SPEED),
            life: TORPEDO_LIFETIME,
        };
        scene.add(torpedo);
        torpedoes.push(torpedo);
    }
}

const _torpVel = new THREE.Vector3();

function updateTorpedoes(delta) {
    for (let i = torpedoes.length - 1; i >= 0; i--) {
        const t = torpedoes[i];
        t.userData.life -= delta;
        if (t.userData.life <= 0) {
            scene.remove(t);
            torpedoes.splice(i, 1);
            continue;
        }
        _torpVel.copy(t.userData.velocity).multiplyScalar(delta);
        t.position.add(_torpVel);
    }
}

function clearTorpedoes() {
    for (const t of torpedoes) scene.remove(t);
    torpedoes.length = 0;
}

// ============================================================
// MESSAGE SYSTEM
// ============================================================
let messageTimeout = null;

function showMessage(text, duration = 3000) {
    messageEl.textContent = text;
    if (messageTimeout) clearTimeout(messageTimeout);
    if (duration < 999999) {
        messageTimeout = setTimeout(() => {
            messageEl.textContent = '';
        }, duration);
    }
}

// ============================================================
// HUD UPDATES
// ============================================================
function updateEnergyDisplay() {
    const e = Math.floor(state.energy);
    energyEl.textContent = String(e).padStart(4, '0');
    energyEl.className = '';
    if (e < 1000) energyEl.className = 'energy-critical';
    else if (e < 3000) energyEl.className = 'energy-low';
}

function updateDamageDisplay() {
    for (const sys of ['P', 'E', 'S', 'C', 'L', 'R']) {
        const el = $('dmg-' + sys);
        if (el) el.className = state.damage[sys] ? 'dmg-bad' : 'dmg-ok';
    }
}

function updateSectorDisplay() {
    sectorEl.textContent = `${galaxy.playerX},${galaxy.playerY}`;
}

// ============================================================
// HELP OVERLAY
// ============================================================
let helpOpen = false;

function toggleHelp() {
    helpOpen = !helpOpen;
    if (helpOverlay) helpOverlay.classList.toggle('hidden', !helpOpen);
}

function closeHelp() {
    helpOpen = false;
    if (helpOverlay) helpOverlay.classList.add('hidden');
}

// ============================================================
// GALACTIC CHART
// ============================================================
function openChart() {
    if (state.warping || state.gameOver) return;
    if (state.damage.L) {
        showMessage('LONG-RANGE SCAN DAMAGED');
        return;
    }
    state.chartOpen = true;
    chartEl.classList.remove('hidden');
    if (reticle) reticle.style.display = 'none';
    galaxy.cursorX = galaxy.playerX;
    galaxy.cursorY = galaxy.playerY;
    renderChart();
}

function closeChart() {
    state.chartOpen = false;
    chartEl.classList.add('hidden');
    if (reticle && state.pointerLocked) reticle.style.display = 'block';
}

function renderChart() {
    chartGrid.innerHTML = '';

    for (let y = 0; y < galaxy.height; y++) {
        for (let x = 0; x < galaxy.width; x++) {
            const cell = document.createElement('div');
            cell.className = 'chart-cell';
            const s = getSector(x, y);

            const isPlayer = (x === galaxy.playerX && y === galaxy.playerY);
            const isCursor = (x === galaxy.cursorX && y === galaxy.cursorY);

            if (isCursor) cell.classList.add('cell-cursor');

            // Build cell content
            let content = '';
            if (isPlayer) {
                content += '<span class="cell-player-marker">&#9632;</span>'; // ■
            }
            if (s.starbase) {
                content += '<span class="cell-starbase-marker">&#10022;</span>'; // ✦
            }
            if (s.zylons > 0) {
                const symbol = s.zylons >= 4 ? 'III' : s.zylons >= 2 ? 'II' : 'I';
                content += `<span class="cell-zylon-marker">${symbol}</span>`;
            }

            cell.innerHTML = content;
            chartGrid.appendChild(cell);
        }
    }

    // Update footer info
    const dist = Math.abs(galaxy.cursorX - galaxy.playerX) +
                 Math.abs(galaxy.cursorY - galaxy.playerY);
    const cost = dist * WARP_ENERGY_PER_SECTOR;
    chartTarget.textContent = `TARGET: ${galaxy.cursorX},${galaxy.cursorY}`;
    chartCost.textContent = `WARP COST: ${cost}`;
    countZylons();
    chartZylons.textContent = `ZYLONS: ${galaxy.totalZylons}`;
}

function moveCursor(dx, dy) {
    galaxy.cursorX = Math.max(0, Math.min(galaxy.width - 1, galaxy.cursorX + dx));
    galaxy.cursorY = Math.max(0, Math.min(galaxy.height - 1, galaxy.cursorY + dy));
    renderChart();
}

// ============================================================
// HYPERWARP
// ============================================================
function startHyperwarp() {
    const dist = Math.abs(galaxy.cursorX - galaxy.playerX) +
                 Math.abs(galaxy.cursorY - galaxy.playerY);
    if (dist === 0) {
        showMessage('ALREADY IN SECTOR');
        return;
    }

    const cost = dist * WARP_ENERGY_PER_SECTOR;
    if (state.energy < cost) {
        showMessage('INSUFFICIENT ENERGY FOR WARP');
        return;
    }

    state.energy -= cost;
    closeChart();
    clearTorpedoes();
    clearCombatState();
    removeStarbase();

    // Begin warp
    state.warping = true;
    state.warpTime = 0;
    state.warpTarget = { x: galaxy.cursorX, y: galaxy.cursorY };

    // Show warp overlay
    warpOverlay.classList.remove('hidden', 'warp-flash');
    warpOverlay.classList.add('warp-active');
    showMessage('HYPERSPACE', 999999);
    playHyperwarpStart();
    stopEngineHum();
}

function completeHyperwarp() {
    state.warping = false;
    playHyperwarpEnd();

    // Flash effect
    warpOverlay.classList.remove('warp-active');
    warpOverlay.classList.add('warp-flash');
    setTimeout(() => {
        if (!state.warping) {
            warpOverlay.classList.add('hidden');
            warpOverlay.classList.remove('warp-flash');
        }
    }, 400);

    // Update position
    galaxy.playerX = state.warpTarget.x;
    galaxy.playerY = state.warpTarget.y;
    galaxy.cursorX = galaxy.playerX;
    galaxy.cursorY = galaxy.playerY;
    updateSectorDisplay();

    // Reset camera
    camera.position.set(0, 0, 0);
    state.pitch = 0;
    state.yaw = 0;
    state.speed = 0;
    state.targetSpeed = 0;
    state.speedLevel = 0;
    speedEl.textContent = '0';

    // Report sector contents and spawn enemies/starbase
    const sector = getSector(galaxy.playerX, galaxy.playerY);
    if (sector.starbase) {
        spawnStarbase();
    }
    if (sector.zylons > 0) {
        showMessage(`RED ALERT: ${sector.zylons} ZYLON${sector.zylons > 1 ? 'S' : ''} DETECTED`, 5000);
        spawnCombatEnemies(sector.zylons);
    } else if (sector.starbase) {
        showMessage('STARBASE IN SECTOR - APPROACH TO DOCK', 4000);
    } else {
        showMessage('SECTOR CLEAR', 3000);
    }
}

// ============================================================
// KEYBOARD INPUT
// ============================================================
document.addEventListener('keydown', (e) => {
    if (demoActive) { stopDemo(); return; }

    // --- Help overlay ---
    if (e.key === '?' || e.key === '/') {
        toggleHelp();
        return;
    }
    if (helpOpen) {
        closeHelp();
        return;
    }

    if (state.gameOver) return;

    // --- Chart-specific controls ---
    if (state.chartOpen) {
        switch (e.key) {
            case 'ArrowUp':    moveCursor(0, -1); e.preventDefault(); break;
            case 'ArrowDown':  moveCursor(0, 1);  e.preventDefault(); break;
            case 'ArrowLeft':  moveCursor(-1, 0); e.preventDefault(); break;
            case 'ArrowRight': moveCursor(1, 0);  e.preventDefault(); break;
            case 'h': case 'H': startHyperwarp(); break;
            case 'g': case 'G': closeChart(); break;
            case 'Escape':      closeChart(); break;
        }
        return; // Block all other keys while chart is open
    }

    // --- In-flight controls ---
    if (state.warping) return; // No controls during warp

    // Pause
    if (e.key.toLowerCase() === 'p') {
        state.paused = !state.paused;
        showMessage(state.paused ? 'PAUSED' : '', state.paused ? 999999 : 1);
        return;
    }
    if (state.paused) return;

    // Speed 0-9
    if (e.key >= '0' && e.key <= '9') {
        state.speedLevel = parseInt(e.key);
        if (state.damage.E && state.speedLevel > 3) {
            state.speedLevel = 3;
            showMessage('ENGINES DAMAGED - MAX SPEED 3');
        }
        state.targetSpeed = (state.speedLevel / 9) * MAX_SPEED;
        speedEl.textContent = state.speedLevel;
        updateEngineHum(state.speedLevel);
    }

    switch (e.key.toLowerCase()) {
        case 's':
            state.shields = !state.shields;
            shieldEl.textContent = state.shields ? 'ON' : 'OFF';
            shieldEl.className = state.shields ? 'on' : 'off';
            showMessage(state.shields ? 'SHIELDS ON' : 'SHIELDS OFF');
            break;
        case 'f':
            if (state.view !== 1) {
                state.view = 1;
                viewEl.textContent = 'FORE VIEW';
                showMessage('FORE VIEW');
            }
            break;
        case 'a':
            if (state.view !== -1) {
                state.view = -1;
                viewEl.textContent = 'AFT VIEW';
                showMessage('AFT VIEW');
            }
            break;
        case 'c':
            state.computer = !state.computer;
            if (state.damage.C) {
                state.computer = false;
                showMessage('COMPUTER DAMAGED');
                break;
            }
            computerEl.textContent = state.computer ? 'ON' : 'OFF';
            computerEl.className = state.computer ? 'on' : 'off';
            showMessage(state.computer ? 'COMPUTER ON' : 'COMPUTER OFF');
            break;
        case 'g':
            openChart();
            break;
        case ' ':
            fireTorpedo();
            e.preventDefault();
            break;
        case 'x':
            debugVisible = !debugVisible;
            showMessage(debugVisible ? 'DEBUG ON' : 'DEBUG OFF');
            break;
        case 'q':
            showMessage(toggleMute() ? 'SOUND OFF' : 'SOUND ON');
            break;
    }
});

// ============================================================
// WINDOW RESIZE
// ============================================================
function resizeTargetingOverlay() {
    if (targetingOverlay) {
        targetingOverlay.width = window.innerWidth;
        targetingOverlay.height = window.innerHeight;
    }
}

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    resizeTargetingOverlay();
});

resizeTargetingOverlay();

// ============================================================
// PRE-ALLOCATED OBJECTS
// ============================================================
const _qYaw = new THREE.Quaternion();
const _qPitch = new THREE.Quaternion();
const _qShip = new THREE.Quaternion();
const _qAft = new THREE.Quaternion();
const _forward = new THREE.Vector3();
const _velocity = new THREE.Vector3();
const _starPos = new THREE.Vector3();
const _cameraInverse = new THREE.Matrix4();
const _yAxis = new THREE.Vector3(0, 1, 0);
const _xAxis = new THREE.Vector3(1, 0, 0);
const _combatFwd = new THREE.Vector3();
const _enemyRelative = new THREE.Vector3();
const _screenPos = new THREE.Vector3();
const _qInv = new THREE.Quaternion();
const _debugFwd = new THREE.Vector3();
_qAft.setFromAxisAngle(_yAxis, Math.PI);

// ============================================================
// SHORT-RANGE SCANNER
// ============================================================
const ENEMY_COLORS = { fighter: '#f33', cruiser: '#f80', basestar: '#f0f' };

function drawSRS() {
    if (!srsCtx) return;
    const ctx = srsCtx;

    // Hide when chart open, warping, or game not started
    if (state.chartOpen || state.warping || !gameStarted) {
        srsCanvas.style.display = 'none';
        return;
    }
    srsCanvas.style.display = 'block';

    ctx.clearRect(0, 0, SRS_SIZE, SRS_SIZE);

    // Damaged state: static noise
    if (state.damage.L) {
        for (let i = 0; i < 600; i++) {
            const gx = Math.random() * SRS_SIZE;
            const gy = Math.random() * SRS_SIZE;
            const brightness = Math.random() * 0.6;
            ctx.fillStyle = `rgba(0, ${Math.floor(180 * brightness)}, 0, ${0.3 + brightness * 0.5})`;
            ctx.fillRect(gx, gy, 2, 2);
        }
        if (Math.random() > 0.3) {
            ctx.fillStyle = '#0f0';
            ctx.font = 'bold 14px Courier New';
            ctx.textAlign = 'center';
            ctx.fillText('DAMAGED', SRS_CENTER, SRS_CENTER + 5);
        }
        // Label
        ctx.fillStyle = 'rgba(0, 255, 0, 0.5)';
        ctx.font = '10px Courier New';
        ctx.textAlign = 'left';
        ctx.fillText('S.R.S.', 4, 12);
        return;
    }

    // Distance rings
    ctx.strokeStyle = 'rgba(0, 255, 0, 0.15)';
    ctx.lineWidth = 1;
    for (const r of [30, 60, 90]) {
        ctx.beginPath();
        ctx.arc(SRS_CENTER, SRS_CENTER, r, 0, Math.PI * 2);
        ctx.stroke();
    }

    // Crosshairs
    ctx.strokeStyle = 'rgba(0, 255, 0, 0.1)';
    ctx.beginPath();
    ctx.moveTo(SRS_CENTER, 0);
    ctx.lineTo(SRS_CENTER, SRS_SIZE);
    ctx.moveTo(0, SRS_CENTER);
    ctx.lineTo(SRS_SIZE, SRS_CENTER);
    ctx.stroke();

    // Player heading indicator (small triangle at center pointing up)
    ctx.fillStyle = '#0f0';
    ctx.beginPath();
    ctx.moveTo(SRS_CENTER, SRS_CENTER - 5);
    ctx.lineTo(SRS_CENTER - 3, SRS_CENTER + 3);
    ctx.lineTo(SRS_CENTER + 3, SRS_CENTER + 3);
    ctx.closePath();
    ctx.fill();

    // Plot enemies — rotate by yaw so heading is always up
    const cosYaw = Math.cos(state.yaw);
    const sinYaw = Math.sin(state.yaw);

    for (let i = 0; i < combat.enemies.length; i++) {
        const e = combat.enemies[i];
        if (e.hp <= 0) continue;

        // Relative position in world space (XZ plane)
        const rx = e.x - camera.position.x;
        const rz = e.z - camera.position.z;

        // Rotate by negative yaw
        let sx = rx * cosYaw - rz * sinYaw;
        let sz = rx * sinYaw + rz * cosYaw;

        // Convert to scanner coords: +X = right, -Z = forward (up on screen)
        let px = sx * SRS_SCALE;
        let py = sz * SRS_SCALE; // -Z forward maps to negative py = up on screen

        // Clamp to edge if beyond range
        const dist = Math.sqrt(px * px + py * py);
        if (dist > SRS_CENTER - 4) {
            const scale = (SRS_CENTER - 4) / dist;
            px *= scale;
            py *= scale;
        }

        const screenX = SRS_CENTER + px;
        const screenY = SRS_CENTER + py;
        const color = ENEMY_COLORS[e.type] || '#f33';

        // Locked target highlight: pulsing ring
        if (i === combat.lockedTarget) {
            const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.008);
            ctx.strokeStyle = `rgba(255, 255, 255, ${pulse})`;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(screenX, screenY, 7, 0, Math.PI * 2);
            ctx.stroke();
        }

        // Enemy blip
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(screenX, screenY, 3, 0, Math.PI * 2);
        ctx.fill();

        // Elevation indicator — world-space altitude difference
        // Uses world Y offset and XZ distance so the tick always reflects
        // the true altitude gap, regardless of camera pitch.
        const worldY = e.y - camera.position.y;
        const worldXZ = Math.sqrt(rx * rx + rz * rz);
        const elevAngle = Math.atan2(Math.abs(worldY), Math.max(worldXZ, 1));
        // Show tick when elevation angle > ~5 degrees
        if (elevAngle > 0.09) {
            const tickLen = Math.min(elevAngle * 14, 22);
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(screenX, screenY);
            const dir = worldY > 0 ? -1 : 1; // above player → up, below → down
            ctx.lineTo(screenX, screenY + dir * tickLen);
            ctx.stroke();
            // Arrowhead
            ctx.beginPath();
            ctx.moveTo(screenX, screenY + dir * tickLen);
            ctx.lineTo(screenX - 3, screenY + dir * (tickLen - 4));
            ctx.lineTo(screenX + 3, screenY + dir * (tickLen - 4));
            ctx.closePath();
            ctx.fill();
        }
    }

    // Plot starbase as cyan diamond
    if (starbaseMesh) {
        const rx = starbaseMesh.position.x - camera.position.x;
        const rz = starbaseMesh.position.z - camera.position.z;
        let sx = rx * cosYaw - rz * sinYaw;
        let sz = rx * sinYaw + rz * cosYaw;
        let px = sx * SRS_SCALE;
        let py = sz * SRS_SCALE;
        const dist = Math.sqrt(px * px + py * py);
        if (dist > SRS_CENTER - 4) {
            const scale = (SRS_CENTER - 4) / dist;
            px *= scale;
            py *= scale;
        }
        const bx = SRS_CENTER + px;
        const by = SRS_CENTER + py;
        ctx.fillStyle = '#0df';
        ctx.beginPath();
        ctx.moveTo(bx, by - 4);
        ctx.lineTo(bx + 4, by);
        ctx.lineTo(bx, by + 4);
        ctx.lineTo(bx - 4, by);
        ctx.closePath();
        ctx.fill();
    }

    // Labels
    ctx.fillStyle = 'rgba(0, 255, 0, 0.6)';
    ctx.font = '10px Courier New';
    ctx.textAlign = 'left';
    ctx.fillText('S.R.S.', 4, 12);
    ctx.textAlign = 'right';
    ctx.fillText(`${SRS_RANGE}m`, SRS_SIZE - 4, 12);
}

// ============================================================
// TARGETING COMPUTER OVERLAY
// ============================================================

function projectToScreen(worldX, worldY, worldZ) {
    _screenPos.set(worldX, worldY, worldZ);
    _screenPos.applyMatrix4(camera.matrixWorldInverse);
    const inFront = _screenPos.z < 0; // camera looks along -Z in local space
    _screenPos.applyMatrix4(camera.projectionMatrix);
    const w = targetingOverlay.width;
    const h = targetingOverlay.height;
    return {
        x: (_screenPos.x * 0.5 + 0.5) * w,
        y: (-_screenPos.y * 0.5 + 0.5) * h,
        inFront,
    };
}

function drawTargetBracket(ctx, enemy, screenX, screenY, dist) {
    const color = ENEMY_COLORS[enemy.type] || '#f33';
    // Bracket size: larger when closer (inversely proportional)
    const size = Math.max(20, Math.min(60, 3000 / Math.max(dist, 1)));
    const half = size / 2;
    const tick = size * 0.25;

    ctx.strokeStyle = color;
    ctx.lineWidth = 2;

    // Diamond shape
    ctx.beginPath();
    ctx.moveTo(screenX, screenY - half);
    ctx.lineTo(screenX + half, screenY);
    ctx.lineTo(screenX, screenY + half);
    ctx.lineTo(screenX - half, screenY);
    ctx.closePath();
    ctx.stroke();

    // Corner ticks
    ctx.beginPath();
    // Top
    ctx.moveTo(screenX - tick, screenY - half - 4);
    ctx.lineTo(screenX + tick, screenY - half - 4);
    // Bottom
    ctx.moveTo(screenX - tick, screenY + half + 4);
    ctx.lineTo(screenX + tick, screenY + half + 4);
    // Left
    ctx.moveTo(screenX - half - 4, screenY - tick);
    ctx.lineTo(screenX - half - 4, screenY + tick);
    // Right
    ctx.moveTo(screenX + half + 4, screenY - tick);
    ctx.lineTo(screenX + half + 4, screenY + tick);
    ctx.stroke();

    // Label: type + distance
    const label = `${enemy.type.toUpperCase()} ${Math.floor(dist)}m`;
    ctx.fillStyle = color;
    ctx.font = '12px Courier New';
    ctx.textAlign = 'center';
    ctx.fillText(label, screenX, screenY + half + 18);
}

function drawOffscreenIndicator(ctx, worldX, worldY, worldZ) {
    // Transform to camera space to get correct direction
    _screenPos.set(worldX, worldY, worldZ);
    _screenPos.applyMatrix4(camera.matrixWorldInverse);
    const behindCamera = _screenPos.z > 0; // camera looks along -Z

    // Project to NDC for screen direction
    _screenPos.applyMatrix4(camera.projectionMatrix);

    const w = targetingOverlay.width;
    const h = targetingOverlay.height;
    const margin = 30;

    // Direction from center of screen to projected point
    let dx = _screenPos.x;
    let dy = -_screenPos.y;

    // If behind camera, perspective divide flipped coords — flip back
    if (behindCamera) {
        dx = -dx;
        dy = -dy;
    }

    // Normalize and place arrow at screen edge
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < 0.001) return;
    dx /= len;
    dy /= len;

    // Find edge intersection
    const cx = w / 2;
    const cy = h / 2;
    const edgeX = cx + dx * (cx - margin);
    const edgeY = cy + dy * (cy - margin);

    // Clamp to screen bounds
    const ax = Math.max(margin, Math.min(w - margin, edgeX));
    const ay = Math.max(margin, Math.min(h - margin, edgeY));

    // Draw arrow
    const angle = Math.atan2(dy, dx);
    const arrowSize = 12;

    ctx.strokeStyle = '#0f0';
    ctx.fillStyle = '#0f0';
    ctx.lineWidth = 2;

    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(angle);

    ctx.beginPath();
    ctx.moveTo(arrowSize, 0);
    ctx.lineTo(-arrowSize * 0.5, -arrowSize * 0.5);
    ctx.lineTo(-arrowSize * 0.5, arrowSize * 0.5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
}

function drawEnemyMarkers(ctx, w, h) {
    const margin = 20;
    const armLen = 10;
    const lw = 2.5;

    for (let i = 0; i < combat.enemies.length; i++) {
        const e = combat.enemies[i];
        if (e.hp <= 0) continue;

        const color = ENEMY_COLORS[e.type] || '#f33';
        const scr = projectToScreen(e.x, e.y, e.z);

        let px, py;

        if (scr.inFront && scr.x >= margin && scr.x <= w - margin &&
            scr.y >= margin && scr.y <= h - margin) {
            // On screen — draw at projected position
            px = scr.x;
            py = scr.y;
        } else {
            // Off screen or behind camera — clamp to edge
            // _screenPos still has NDC values from projectToScreen
            let dx = _screenPos.x;
            let dy = -_screenPos.y;

            if (!scr.inFront) {
                dx = -dx;
                dy = -dy;
            }

            const len = Math.sqrt(dx * dx + dy * dy);
            if (len < 0.001) continue;
            dx /= len;
            dy /= len;

            // Ray-rectangle intersection from screen center
            const hw = w / 2 - margin;
            const hh = h / 2 - margin;
            let t = Infinity;
            if (Math.abs(dx) > 0.001) t = Math.min(t, hw / Math.abs(dx));
            if (Math.abs(dy) > 0.001) t = Math.min(t, hh / Math.abs(dy));

            px = w / 2 + dx * t;
            py = h / 2 + dy * t;
        }

        // Draw "+" marker
        ctx.strokeStyle = color;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(px - armLen, py);
        ctx.lineTo(px + armLen, py);
        ctx.moveTo(px, py - armLen);
        ctx.lineTo(px, py + armLen);
        ctx.stroke();
    }
}

function drawTargetingOverlay() {
    if (!targetingCtx) return;
    const ctx = targetingCtx;
    const w = targetingOverlay.width;
    const h = targetingOverlay.height;

    ctx.clearRect(0, 0, w, h);

    // Don't draw during chart, warp, game not started
    if (state.chartOpen || state.warping || !gameStarted || state.gameOver) return;
    if (combat.enemies.length === 0) return;

    // --- DEBUG: draw lines from screen center to every in-front enemy ---
    if (debugVisible) {
        const cx = w / 2, cy = h / 2;
        for (let i = 0; i < combat.enemies.length; i++) {
            const e = combat.enemies[i];
            if (e.hp <= 0) continue;
            const scr = projectToScreen(e.x, e.y, e.z);
            if (!scr.inFront) continue; // skip enemies behind camera
            ctx.strokeStyle = '#ff0';
            ctx.lineWidth = 1;
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(scr.x, scr.y);
            ctx.stroke();
            // Small crosshair at enemy's projected position
            ctx.setLineDash([]);
            ctx.strokeStyle = '#ff0';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(scr.x - 8, scr.y); ctx.lineTo(scr.x + 8, scr.y);
            ctx.moveTo(scr.x, scr.y - 8); ctx.lineTo(scr.x, scr.y + 8);
            ctx.stroke();
        }
        ctx.setLineDash([]); // reset dash
    }

    // --- Enemy "+" markers (always visible) ---
    drawEnemyMarkers(ctx, w, h);

    // --- Targeting computer overlay (requires computer ON and undamaged) ---
    if (!state.computer || state.damage.C) return;

    if (combat.lockedTarget !== null) {
        // Locked target: draw bracket
        const e = combat.enemies[combat.lockedTarget];
        if (e && e.hp > 0) {
            const screen = projectToScreen(e.x, e.y, e.z);
            // Calculate distance
            _enemyRelative.set(
                e.x - camera.position.x,
                e.y - camera.position.y,
                e.z - camera.position.z,
            );
            const dist = _enemyRelative.length();

            if (screen.inFront) {
                // In front of camera — draw bracket
                drawTargetBracket(ctx, e, screen.x, screen.y, dist);
            } else {
                // Behind camera — show indicator
                drawOffscreenIndicator(ctx, e.x, e.y, e.z);
            }
        }
    } else {
        // No lock: show bracket or indicator toward nearest living enemy
        let nearestDist = Infinity;
        let nearestIdx = -1;
        for (let i = 0; i < combat.enemies.length; i++) {
            const e = combat.enemies[i];
            if (e.hp <= 0) continue;
            _enemyRelative.set(
                e.x - camera.position.x,
                e.y - camera.position.y,
                e.z - camera.position.z,
            );
            const d = _enemyRelative.length();
            if (d < nearestDist) {
                nearestDist = d;
                nearestIdx = i;
            }
        }
        if (nearestIdx >= 0) {
            const e = combat.enemies[nearestIdx];
            const screen = projectToScreen(e.x, e.y, e.z);
            // Check if enemy is on-screen (in front of camera and within view)
            if (screen.inFront && screen.x > 0 && screen.x < w && screen.y > 0 && screen.y < h) {
                drawTargetBracket(ctx, e, screen.x, screen.y, nearestDist);
            } else {
                drawOffscreenIndicator(ctx, e.x, e.y, e.z);
            }
        }
    }
}

// ============================================================
// GAME LOOP
// ============================================================
let lastTime = performance.now();
let energyWarningTimer = 0;

function animate(now) {
    requestAnimationFrame(animate);

    const delta = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;

    // Skip updates before game starts or when paused/game over (still render)
    if (!gameStarted || state.paused || (state.gameOver && !demoActive)) {
        if (!gameStarted || state.gameOver) {
            if (srsCanvas) srsCanvas.style.display = 'none';
            if (targetingCtx) targetingCtx.clearRect(0, 0, targetingOverlay.width, targetingOverlay.height);
        }
        renderer.render(scene, camera);
        return;
    }

    // Demo controller update — catch gameOver during demo
    if (demoActive) {
        if (state.gameOver) { stopDemo(); return; }
        if (demoController) demoController.update(delta);
    }

    // Skip rendering while chart is open
    if (state.chartOpen) {
        if (srsCanvas) srsCanvas.style.display = 'none';
        if (targetingCtx) targetingCtx.clearRect(0, 0, targetingOverlay.width, targetingOverlay.height);
        return;
    }

    // --- Torpedo cooldown ---
    if (state.torpedoCooldown > 0) {
        state.torpedoCooldown -= delta;
    }

    // --- Energy drain ---
    if (!state.warping) {
        let drain = ENERGY_BASE_DRAIN;
        drain += (state.speedLevel / 9) * ENERGY_MOVE_DRAIN;
        if (state.shields) drain += ENERGY_SHIELD_DRAIN;
        state.energy -= drain * delta * difficulty.energyDrainMul;
    }

    if (state.energy <= 0) {
        state.energy = 0;
        state.gameOver = true;
        showMessage('ENERGY DEPLETED - MISSION FAILED', 999999);
    }

    energyWarningTimer -= delta;
    if (energyWarningTimer <= 0 && state.energy < 2000 && state.energy > 0 && !state.warping) {
        if (state.energy < 1000) showMessage('WARNING: ENERGY CRITICAL');
        else showMessage('CAUTION: LOW ENERGY');
        playWarning();
        energyWarningTimer = 5;
    }

    updateEnergyDisplay();

    // --- Zylon movement timer ---
    galaxy.zylonMoveTimer -= delta;
    if (galaxy.zylonMoveTimer <= 0) {
        galaxy.zylonMoveTimer = ZYLON_MOVE_INTERVAL;
        moveZylons();
    }

    // --- Ship orientation ---
    _qYaw.setFromAxisAngle(_yAxis, state.yaw);
    _qPitch.setFromAxisAngle(_xAxis, state.pitch);
    _qShip.copy(_qYaw).multiply(_qPitch);

    // --- Camera ---
    if (state.view === -1) {
        camera.quaternion.copy(_qShip).multiply(_qAft);
    } else {
        camera.quaternion.copy(_qShip);
    }

    // --- Speed ramping (gradual acceleration/deceleration) ---
    const PLAYER_ACCEL = MAX_SPEED / 9; // ~1 speed level per second
    if (state.speed < state.targetSpeed) {
        state.speed = Math.min(state.speed + PLAYER_ACCEL * delta, state.targetSpeed);
    } else if (state.speed > state.targetSpeed) {
        state.speed = Math.max(state.speed - PLAYER_ACCEL * delta, state.targetSpeed);
    }

    // --- Movement ---
    if (state.warping) {
        // Hyperwarp: very fast forward movement
        state.warpTime += delta;
        _forward.set(0, 0, -1).applyQuaternion(_qShip);
        _velocity.copy(_forward).multiplyScalar(WARP_SPEED * delta);
        camera.position.add(_velocity);

        if (state.warpTime >= WARP_DURATION) {
            completeHyperwarp();
        }
    } else {
        // Normal flight
        _forward.set(0, 0, -1).applyQuaternion(_qShip);
        _velocity.copy(_forward).multiplyScalar(state.speed * delta);
        camera.position.add(_velocity);
    }

    // --- Update torpedoes ---
    updateTorpedoes(delta);

    // --- Starbase docking ---
    checkDocking(delta);

    // --- Starbase rotation ---
    if (starbaseMesh) {
        starbaseMesh.rotation.y += delta * 0.3;
    }

    // --- Combat ---
    if (combat.enemies.length > 0 && !state.warping) {
        // Targeting computer — reuse _forward which was already set above
        _combatFwd.set(0, 0, -1).applyQuaternion(_qShip);

        if (state.computer && !state.damage.C) {
            combat.lockedTarget = findTargetLock(
                combat.enemies,
                { x: camera.position.x, y: camera.position.y, z: camera.position.z },
                { x: _combatFwd.x, y: _combatFwd.y, z: _combatFwd.z },
                TARGETING_CONE,
            );

            // Apply homing to active torpedoes if we have a lock
            if (combat.lockedTarget !== null) {
                const target = combat.enemies[combat.lockedTarget];
                for (const t of torpedoes) {
                    const homingDir = computeHomingDirection(
                        { x: t.position.x, y: t.position.y, z: t.position.z },
                        { x: t.userData.velocity.x, y: t.userData.velocity.y, z: t.userData.velocity.z },
                        { x: target.x, y: target.y, z: target.z },
                        HOMING_STRENGTH,
                    );
                    const speed = t.userData.velocity.length();
                    t.userData.velocity.set(homingDir.x * speed, homingDir.y * speed, homingDir.z * speed);
                }
            }
        } else {
            combat.lockedTarget = null;
        }

        // Update reticle color for lock status
        if (reticle) {
            const circles = reticle.querySelectorAll('circle');
            const lines = reticle.querySelectorAll('line');
            const lockColor = combat.lockedTarget !== null ? '#f00' : '#0f0';
            circles.forEach(c => { c.setAttribute('stroke', lockColor); c.setAttribute('fill', c.getAttribute('r') === '1.5' ? lockColor : 'none'); });
            lines.forEach(l => l.setAttribute('stroke', lockColor));
        }

        // Bridge torpedo data to plain objects for combat system
        const torpPlain = torpedoes.map(t => ({
            x: t.position.x, y: t.position.y, z: t.position.z,
            vx: t.userData.velocity.x, vy: t.userData.velocity.y, vz: t.userData.velocity.z,
        }));

        const events = combatTick({
            enemies: combat.enemies,
            torpedoes: torpPlain,
            enemyShots: combat.enemyShots,
            playerState: state,
            playerPos: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
            delta,
        });

        // Process hits — remove hit torpedoes (in reverse order to preserve indices)
        const hitTorpIndices = events.hits.map(h => h.torpedoIndex).sort((a, b) => b - a);
        for (const ti of hitTorpIndices) {
            if (ti < torpedoes.length) {
                scene.remove(torpedoes[ti]);
                torpedoes.splice(ti, 1);
            }
        }

        // Process kills — hide dead enemy meshes and show message
        for (const kill of events.kills) {
            const mesh = combat.enemyMeshes[kill.enemyIndex];
            if (mesh) scene.remove(mesh);
            state.score += kill.points;
            showMessage(`${kill.type.toUpperCase()} DESTROYED +${kill.points}`);
            playExplosion();
            const e = combat.enemies[kill.enemyIndex];
            spawnExplosion(e.x, e.y, e.z);
        }

        // Sync enemy positions to meshes
        for (let i = 0; i < combat.enemies.length; i++) {
            const e = combat.enemies[i];
            const m = combat.enemyMeshes[i];
            if (m && e.hp > 0) {
                m.position.set(e.x, e.y, e.z);
                // Rotate enemies to face player
                m.lookAt(camera.position);
                // Fleeing: cycle between fill and wireframe
                if (e.fleeing) {
                    m.material.wireframe = (Math.floor(now * 0.006) & 1) === 1;
                } else {
                    m.material.wireframe = false;
                }
            }
        }

        // Sync enemy shot meshes
        // Add new shot meshes
        for (const shot of events.shotsCreated) {
            const mesh = new THREE.Mesh(shotGeom, shotMat);
            mesh.position.set(shot.x, shot.y, shot.z);
            scene.add(mesh);
            combat.shotMeshes.push(mesh);
        }
        // Update existing shot mesh positions (shots and meshes may get out of sync from removals)
        // Rebuild shot meshes to match combat.enemyShots
        while (combat.shotMeshes.length > combat.enemyShots.length) {
            scene.remove(combat.shotMeshes.pop());
        }
        for (let i = 0; i < combat.enemyShots.length; i++) {
            const shot = combat.enemyShots[i];
            if (i < combat.shotMeshes.length) {
                combat.shotMeshes[i].position.set(shot.x, shot.y, shot.z);
            } else {
                const mesh = new THREE.Mesh(shotGeom, shotMat);
                mesh.position.set(shot.x, shot.y, shot.z);
                scene.add(mesh);
                combat.shotMeshes.push(mesh);
            }
        }

        // Process player hit
        if (events.playerHit) {
            if (events.playerHit.destroyed) {
                state.gameOver = true;
                showMessage('SHIP DESTROYED - MISSION FAILED', 999999);
                playPlayerDestroyed();
                stopEngineHum();
                flashScreen('destroyed-flash');
            } else {
                updateDamageDisplay();
                if (events.playerHit.shieldsAbsorbed) {
                    showMessage(`SHIELDS HIT -${Math.floor(events.playerHit.energyLost)} ENERGY`);
                    playShieldHit();
                    flashScreen('shield-hit');
                }
                if (events.playerHit.systemDamaged) {
                    const sysNames = { P: 'PHOTONS', E: 'ENGINES', S: 'SHIELDS', C: 'COMPUTER', L: 'LONG-RANGE SCAN', R: 'SUB-SPACE RADIO' };
                    showMessage(`${sysNames[events.playerHit.systemDamaged]} DAMAGED!`);
                }
            }
        }

        // Sector cleared
        if (events.sectorClear) {
            const sector = getSector(galaxy.playerX, galaxy.playerY);
            sector.zylons = 0;
            countZylons();
            showMessage('SECTOR CLEAR - ALL ZYLONS DESTROYED', 5000);
            playSectorClear();

            // Check win condition
            if (galaxy.totalZylons === 0) {
                state.gameOver = true;
                showMessage(`MISSION COMPLETE! SCORE: ${state.score}`, 999999);
            }
        }
    }

    // --- Explosions ---
    updateExplosions(delta);

    // --- SRS & Targeting Overlay ---
    camera.updateMatrixWorld();
    drawSRS();
    drawTargetingOverlay();

    // --- Debug overlay ---
    if (debugVisible && debugEl && combat.enemies.length > 0) {
        const pitchDeg = (state.pitch * 180 / Math.PI).toFixed(1);
        const yawDeg = (state.yaw * 180 / Math.PI).toFixed(1);
        let dbg = `CAM: ${camera.position.x.toFixed(0)},${camera.position.y.toFixed(0)},${camera.position.z.toFixed(0)}\n`;
        dbg += `PITCH:${pitchDeg}° YAW:${yawDeg}° FOV:${camera.fov}°\n`;
        // Camera forward direction (already computed as _combatFwd)
        _debugFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
        dbg += `FWD: ${_debugFwd.x.toFixed(2)},${_debugFwd.y.toFixed(2)},${_debugFwd.z.toFixed(2)}\n`;
        for (let i = 0; i < combat.enemies.length; i++) {
            const e = combat.enemies[i];
            if (e.hp <= 0) continue;
            const m = combat.enemyMeshes[i];
            const dx = e.x - camera.position.x;
            const dy = e.y - camera.position.y;
            const dz = e.z - camera.position.z;
            const dist3d = Math.sqrt(dx*dx + dy*dy + dz*dz);
            const distXZ = Math.sqrt(dx*dx + dz*dz);
            // Angle between camera forward and direction to enemy
            const ex = dx/dist3d, ey = dy/dist3d, ez = dz/dist3d;
            const dotFwd = _debugFwd.x*ex + _debugFwd.y*ey + _debugFwd.z*ez;
            const viewAngle = Math.acos(Math.min(1, Math.max(-1, dotFwd))) * 180 / Math.PI;
            const halfFov = camera.fov / 2;
            const inFov = viewAngle < halfFov ? 'IN-FOV' : 'OUT';
            dbg += `E${i} ${e.type[0].toUpperCase()} d=${dist3d.toFixed(0)} xz=${distXZ.toFixed(0)} y=${dy.toFixed(0)} ang=${viewAngle.toFixed(1)}° ${inFov}\n`;
        }
        debugEl.textContent = dbg;
    } else if (debugEl) {
        debugEl.textContent = '';
    }

    // --- Star wrapping ---
    const positions = starfield.geometry.attributes.position.array;
    _cameraInverse.copy(camera.matrixWorld).invert();

    for (let i = 0; i < STAR_COUNT; i++) {
        const i3 = i * 3;
        _starPos.set(positions[i3], positions[i3 + 1], positions[i3 + 2]);
        _starPos.applyMatrix4(_cameraInverse);

        if (
            _starPos.z > 10 ||
            _starPos.z < -STAR_BOUNDS ||
            Math.abs(_starPos.x) > STAR_BOUNDS / 2 ||
            Math.abs(_starPos.y) > STAR_BOUNDS / 2
        ) {
            _starPos.x = (Math.random() - 0.5) * STAR_BOUNDS;
            _starPos.y = (Math.random() - 0.5) * STAR_BOUNDS;
            _starPos.z = -(Math.random() * STAR_BOUNDS * 0.95 + 20);
            _starPos.applyMatrix4(camera.matrixWorld);
            positions[i3] = _starPos.x;
            positions[i3 + 1] = _starPos.y;
            positions[i3 + 2] = _starPos.z;
        }
    }
    starfield.geometry.attributes.position.needsUpdate = true;

    renderer.render(scene, camera);
}

// ============================================================
// GAME START
// ============================================================
let gameStarted = false;

function startGame(diffKey, { requestLock = true } = {}) {
    difficulty = DIFFICULTIES[diffKey];
    gameStarted = true;
    initAudio();

    // Reset state
    state.speed = 0;
    state.targetSpeed = 0;
    state.speedLevel = 0;
    state.energy = MAX_ENERGY;
    state.shields = false;
    state.view = 1;
    state.computer = false;
    state.paused = false;
    state.pitch = 0;
    state.yaw = 0;
    state.torpedoCooldown = 0;
    state.gameOver = false;
    state.damage = { P: false, E: false, S: false, C: false, L: false, R: false };
    state.score = 0;
    state.chartOpen = false;
    state.warping = false;
    state.warpTime = 0;
    state.warpTarget = null;

    camera.position.set(0, 0, 0);
    clearTorpedoes();
    clearCombatState();
    removeStarbase();

    // Init galaxy with difficulty settings
    initGalaxy();
    updateDamageDisplay();
    updateSectorDisplay();
    updateEnergyDisplay();
    speedEl.textContent = '0';
    shieldEl.textContent = 'OFF';
    shieldEl.className = 'off';
    computerEl.textContent = 'OFF';
    computerEl.className = 'off';
    viewEl.textContent = 'FORE VIEW';

    // Hide title, request pointer lock
    titleScreen.classList.add('hidden');
    if (requestLock) {
        showMessage(`${difficulty.label} MISSION - PRESS ? FOR HELP`, 6000);
        requestPointerLock();
    }
}

// --- Demo Mode ---

function startDemo() {
    initAudio();
    startGame('pilot', { requestLock: false });
    demoActive = true;

    // Ensure galaxy has a Zylon sector and a starbase sector for the demo
    const gal = galaxy;
    let hasZylon = false;
    let hasBase = false;
    for (const s of gal.sectors) {
        if (s.zylons > 0 && !(s.x === gal.playerX && s.y === gal.playerY)) hasZylon = true;
        if (s.starbase && !(s.x === gal.playerX && s.y === gal.playerY)) hasBase = true;
    }
    // Force a Zylon sector if none found
    if (!hasZylon) {
        const s = getSector(5, 2);
        s.zylons = 3;
        countZylons();
    }
    // Force a starbase if none found
    if (!hasBase) {
        const s = getSector(10, 5);
        s.starbase = true;
    }

    // Show reticle without pointer lock
    if (reticle) reticle.style.display = 'block';

    // Build API facade
    const demoApi = {
        setSpeed(level) {
            state.speedLevel = level;
            state.speed = (level / 9) * MAX_SPEED;
            state.targetSpeed = state.speed;
            speedEl.textContent = String(level);
            updateEngineHum(level);
        },
        setPitch(v) { state.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, v)); },
        setYaw(v) { state.yaw = v; },
        setEnergy(v) { state.energy = v; },
        setShields(on) {
            state.shields = on;
            shieldEl.textContent = on ? 'ON' : 'OFF';
            shieldEl.className = on ? 'on' : 'off';
        },
        setComputer(on) {
            state.computer = on;
            computerEl.textContent = on ? 'ON' : 'OFF';
            computerEl.className = on ? 'on' : 'off';
        },
        setView(v) {
            state.view = v;
            viewEl.textContent = v === 1 ? 'FORE VIEW' : 'AFT VIEW';
        },
        fireTorpedo() { fireTorpedo(); },
        openChart() { openChart(); },
        closeChart() { closeChart(); },
        moveCursor(dx, dy) { moveCursor(dx, dy); },
        setCursor(x, y) {
            galaxy.cursorX = x;
            galaxy.cursorY = y;
            renderChart();
        },
        startHyperwarp() { startHyperwarp(); },
        showMessage(text, duration) { showMessage(text, duration); },
        getState() { return state; },
        getGalaxy() { return galaxy; },
        getCombat() { return combat; },
        getCameraPosition() { return { x: camera.position.x, y: camera.position.y, z: camera.position.z }; },
        showDemoIndicator(show) {
            if (demoIndicator) {
                demoIndicator.classList.toggle('hidden', !show);
            }
        },
        forceSectorClear() {
            const sector = getSector(galaxy.playerX, galaxy.playerY);
            sector.zylons = 0;
            countZylons();
            clearCombatState();
            clearTorpedoes();
            showMessage('SECTOR CLEAR - ALL ZYLONS DESTROYED', 4000);
            playSectorClear();
        },
        endDemo() { stopDemo(); },
    };

    const steps = buildDemoTimeline(demoApi);
    demoController = new DemoController(demoApi, steps);
    demoController.start();
}

function stopDemo() {
    demoActive = false;
    if (demoController) {
        demoController.stop();
        demoController = null;
    }

    // Clean up game state
    clearTorpedoes();
    clearCombatState();
    removeStarbase();
    stopEngineHum();

    // Close overlays
    closeChart();
    closeHelp();
    state.warping = false;
    warpOverlay.classList.add('hidden');
    warpOverlay.classList.remove('warp-active', 'warp-flash');

    // Hide demo indicator
    if (demoIndicator) demoIndicator.classList.add('hidden');

    // Reset camera
    camera.position.set(0, 0, 0);
    state.pitch = 0;
    state.yaw = 0;

    // Return to title screen
    gameStarted = false;
    state.gameOver = false;
    if (reticle) reticle.style.display = 'none';
    showMessage('', 1);
    titleScreen.classList.remove('hidden');
}

// Wire up difficulty buttons
document.querySelectorAll('.diff-btn[data-diff]').forEach(btn => {
    btn.addEventListener('click', () => {
        startGame(btn.dataset.diff);
    });
});

// Wire up demo button
const demoBtn = $('demo-btn');
if (demoBtn) {
    demoBtn.addEventListener('click', () => {
        startDemo();
    });
}

// ============================================================
// INIT
// ============================================================
if (reticle) reticle.style.display = 'none';
requestAnimationFrame(animate);
