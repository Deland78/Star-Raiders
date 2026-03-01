import * as THREE from 'three';

// ============================================================
// CONSTANTS
// ============================================================
const STAR_COUNT = 4000;
const STAR_BOUNDS = 2000;
const MAX_SPEED = 800;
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

// ============================================================
// GAME STATE
// ============================================================
const state = {
    speed: 0,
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

    // Place 20-30 Zylon groups (each group = 1-3 ships)
    const groupCount = 20 + Math.floor(Math.random() * 11);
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
        }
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
const clickPrompt = $('click-prompt');
const reticle = $('targeting-reticle');
const sectorEl = $('sector-display');
const chartEl = $('galactic-chart');
const chartGrid = $('chart-grid');
const chartTarget = $('chart-target');
const chartCost = $('chart-cost');
const chartZylons = $('chart-zylons');
const warpOverlay = $('warp-overlay');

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
    if (!state.pointerLocked && !state.chartOpen) {
        requestPointerLock();
    }
});

if (clickPrompt) {
    clickPrompt.addEventListener('click', () => {
        requestPointerLock();
    });
}

document.addEventListener('pointerlockchange', () => {
    state.pointerLocked = document.pointerLockElement === renderer.domElement;
    if (clickPrompt) {
        clickPrompt.style.display = state.pointerLocked ? 'none' : 'block';
    }
    if (reticle) {
        reticle.style.display = (state.pointerLocked && !state.chartOpen) ? 'block' : 'none';
    }
});

document.addEventListener('mousemove', (e) => {
    if (!state.pointerLocked || state.paused || state.gameOver || state.chartOpen || state.warping) return;
    state.yaw -= e.movementX * 0.002;
    state.pitch -= e.movementY * 0.002;
    state.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, state.pitch));
});

document.addEventListener('mousedown', (e) => {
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
        sizes[i] = r < 0.6 ? 1.5 : r < 0.85 ? 3.0 : 5.0;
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
                gl_PointSize = size * (150.0 / dist);
                gl_PointSize = clamp(gl_PointSize, 0.5, 6.0);
                vBrightness = clamp(1.0 - dist / ${STAR_BOUNDS.toFixed(1)}, 0.3, 1.0);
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
scene.add(starfield);

// ============================================================
// TORPEDOES
// ============================================================
const torpedoes = [];
const torpedoGeom = new THREE.BoxGeometry(0.4, 0.4, 4);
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

    // Begin warp
    state.warping = true;
    state.warpTime = 0;
    state.warpTarget = { x: galaxy.cursorX, y: galaxy.cursorY };

    // Show warp overlay
    warpOverlay.classList.remove('hidden', 'warp-flash');
    warpOverlay.classList.add('warp-active');
    showMessage('HYPERSPACE', 999999);
}

function completeHyperwarp() {
    state.warping = false;

    // Flash effect
    warpOverlay.classList.remove('warp-active');
    warpOverlay.classList.add('warp-flash');
    setTimeout(() => {
        warpOverlay.classList.add('hidden');
        warpOverlay.classList.remove('warp-flash');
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
    state.speedLevel = 0;
    speedEl.textContent = '0';

    // Report sector contents
    const sector = getSector(galaxy.playerX, galaxy.playerY);
    if (sector.zylons > 0) {
        showMessage(`RED ALERT: ${sector.zylons} ZYLON${sector.zylons > 1 ? 'S' : ''} DETECTED`, 5000);
    } else if (sector.starbase) {
        showMessage('STARBASE IN SECTOR', 4000);
    } else {
        showMessage('SECTOR CLEAR', 3000);
    }
}

// ============================================================
// KEYBOARD INPUT
// ============================================================
document.addEventListener('keydown', (e) => {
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
        state.speed = (state.speedLevel / 9) * MAX_SPEED;
        speedEl.textContent = state.speedLevel;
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
    }
});

// ============================================================
// WINDOW RESIZE
// ============================================================
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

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
_qAft.setFromAxisAngle(_yAxis, Math.PI);

// ============================================================
// GAME LOOP
// ============================================================
let lastTime = performance.now();
let energyWarningTimer = 0;

function animate(now) {
    requestAnimationFrame(animate);

    const delta = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;

    // Skip updates when paused or game over (still render)
    if (state.paused || state.gameOver) {
        renderer.render(scene, camera);
        return;
    }

    // Skip rendering while chart is open
    if (state.chartOpen) return;

    // --- Torpedo cooldown ---
    if (state.torpedoCooldown > 0) {
        state.torpedoCooldown -= delta;
    }

    // --- Energy drain ---
    if (!state.warping) {
        let drain = ENERGY_BASE_DRAIN;
        drain += (state.speedLevel / 9) * ENERGY_MOVE_DRAIN;
        if (state.shields) drain += ENERGY_SHIELD_DRAIN;
        state.energy -= drain * delta;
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
            _starPos.z = -(Math.random() * STAR_BOUNDS * 0.5 + STAR_BOUNDS * 0.5);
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
// INIT
// ============================================================
initGalaxy();
updateDamageDisplay();
updateSectorDisplay();
showMessage('STAR RAIDERS - CLICK TO ENGAGE', 999999);
if (reticle) reticle.style.display = 'none';
requestAnimationFrame(animate);
