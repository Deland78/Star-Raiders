// ============================================================
// COMBAT — Pure game logic, no Three.js dependency
// All positions/directions are {x, y, z} plain objects.
// Optional `rng` parameter (returns 0-1) enables deterministic tests.
// ============================================================

import { checkTorpedoHits, checkShotHitsPlayer } from './collision.js';

// --- Enemy type definitions ---
export const ENEMY_TYPES = {
    fighter: { hp: 3, speed: 100, radius: 12, fireRate: 2.0, points: 50, accel: 33.3 },
    cruiser: { hp: 6, speed: 60, radius: 21, fireRate: 3.5, points: 100, accel: 6.7 },
    basestar: { hp: 12, speed: 30, radius: 33, fireRate: 5.0, points: 200, accel: 1.1 },
};

const FIRE_RANGE = 600;
const SHOT_SPEED = 800;
const PLAYER_RADIUS = 12;

// --- Helpers ---
function dist3(a, b) {
    const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function normalize3(v) {
    const len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    if (len === 0) return { x: 0, y: 0, z: 0 };
    return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function dot3(a, b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
}

// ============================================================
// ENEMY CREATION & SPAWNING
// ============================================================

/**
 * Create a single enemy at a position.
 */
export function createEnemy(type, pos) {
    const def = ENEMY_TYPES[type];
    if (!def) throw new Error(`Unknown enemy type: ${type}`);
    return {
        type,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        hp: def.hp,
        maxHp: def.hp,
        radius: def.radius,
        speed: def.speed,
        currentSpeed: 0,
        accel: def.accel,
        fireCooldown: def.fireRate * 0.5, // stagger initial fire
        fireRate: def.fireRate,
        points: def.points,
        // AI state
        aiTimer: 0,
        aiTargetX: pos.x,
        aiTargetY: pos.y,
        aiTargetZ: pos.z,
    };
}

/**
 * Spawn enemies for a sector based on its Zylon count.
 * Places them 200-800 units from origin in the forward hemisphere.
 */
export function spawnEnemiesForSector(count, rng = Math.random) {
    const enemies = [];
    for (let i = 0; i < count; i++) {
        // Pick type based on count — more enemies = higher chance of tougher types
        let type;
        const roll = rng();
        if (count >= 4 && roll < 0.15) type = 'basestar';
        else if (count >= 2 && roll < 0.4) type = 'cruiser';
        else type = 'fighter';

        // Position: random within 200-800 units, spread around forward
        const distance = 200 + rng() * 600;
        const angle = rng() * Math.PI * 2;
        const elevation = (rng() - 0.5) * 1.0; // -0.5 to 0.5 radians
        const x = Math.sin(angle) * Math.cos(elevation) * distance;
        const y = Math.sin(elevation) * distance;
        const z = -Math.cos(angle) * Math.cos(elevation) * distance;

        enemies.push(createEnemy(type, { x, y, z }));
    }
    return enemies;
}

// ============================================================
// HIT HANDLING
// ============================================================

/**
 * Apply a torpedo hit to an enemy. Returns true if the enemy just died.
 */
export function applyHit(enemy) {
    if (enemy.hp <= 0) return false;
    const wasFleeing = enemy.hp <= enemy.maxHp * 0.5;
    enemy.hp -= 1;
    // Force immediate flee when crossing 50% HP threshold
    if (!wasFleeing && enemy.hp <= enemy.maxHp * 0.5 && enemy.hp > 0) {
        enemy.aiTimer = 0;
    }
    return enemy.hp <= 0;
}

/**
 * Count alive enemies.
 */
export function sectorEnemyCount(enemies) {
    let count = 0;
    for (const e of enemies) {
        if (e.hp > 0) count++;
    }
    return count;
}

// ============================================================
// ENEMY AI
// ============================================================

/**
 * Update a single enemy's AI movement.
 * Fighters: erratic, fast direction changes.
 * Cruisers: patrol arcs.
 * Basestars: slow drift toward player.
 */
export function updateEnemyAI(enemy, playerPos, delta, rng = Math.random) {
    if (enemy.hp <= 0) return;

    enemy.aiTimer -= delta;

    if (enemy.aiTimer <= 0) {
        // Turning deceleration: slow by ~30% when picking a new target
        enemy.currentSpeed *= 0.7;

        // Check if fleeing (50%+ damage taken)
        const fleeing = enemy.hp <= enemy.maxHp * 0.5;
        enemy.fleeing = fleeing;

        if (fleeing) {
            // Flee: move AWAY from player with evasive zigzag
            enemy.aiTimer = 0.3 + rng() * 0.5;
            const dx = enemy.x - playerPos.x;
            const dz = enemy.z - playerPos.z;
            const len = Math.sqrt(dx * dx + dz * dz) || 1;
            const nx = dx / len;
            const nz = dz / len;
            const fleeDist = 400 + rng() * 400;
            // Perpendicular offset for evasive zigzag
            const perpX = -nz;
            const perpZ = nx;
            const offset = (rng() - 0.5) * 400;
            enemy.aiTargetX = enemy.x + nx * fleeDist + perpX * offset;
            enemy.aiTargetY = playerPos.y + (rng() - 0.5) * 100;
            enemy.aiTargetZ = enemy.z + nz * fleeDist + perpZ * offset;
        } else {
            // Normal AI target selection
            switch (enemy.type) {
                case 'fighter': {
                    // Erratic: random offset near player
                    enemy.aiTimer = 0.5 + rng() * 1.0;
                    const angle = rng() * Math.PI * 2;
                    const dist = 80 + rng() * 300;
                    enemy.aiTargetX = playerPos.x + Math.sin(angle) * dist;
                    enemy.aiTargetY = playerPos.y + (rng() - 0.5) * 200;
                    enemy.aiTargetZ = playerPos.z - Math.cos(angle) * dist;
                    break;
                }
                case 'cruiser': {
                    // Patrol: orbit around player at medium distance
                    enemy.aiTimer = 2.0 + rng() * 2.0;
                    const angle = rng() * Math.PI * 2;
                    const dist = 200 + rng() * 200;
                    enemy.aiTargetX = playerPos.x + Math.sin(angle) * dist;
                    enemy.aiTargetY = playerPos.y + (rng() - 0.5) * 100;
                    enemy.aiTargetZ = playerPos.z - Math.cos(angle) * dist;
                    break;
                }
                case 'basestar': {
                    // Slow drift toward player
                    enemy.aiTimer = 3.0 + rng() * 3.0;
                    const dx = playerPos.x - enemy.x;
                    const dy = playerPos.y - enemy.y;
                    const dz = playerPos.z - enemy.z;
                    enemy.aiTargetX = enemy.x + dx * 0.3;
                    enemy.aiTargetY = enemy.y + dy * 0.3;
                    enemy.aiTargetZ = enemy.z + dz * 0.3;
                    break;
                }
            }
        }
    }

    // Accelerate toward max speed
    enemy.currentSpeed = Math.min(enemy.currentSpeed + enemy.accel * delta, enemy.speed);

    // Move toward AI target (XZ only — Y tracked separately below)
    const dx = enemy.aiTargetX - enemy.x;
    const dz = enemy.aiTargetZ - enemy.z;
    const distXZ = Math.sqrt(dx * dx + dz * dz);

    if (distXZ > 1) {
        const moveSpeed = enemy.currentSpeed * delta;
        const factor = Math.min(moveSpeed / distXZ, 1);
        enemy.x += dx * factor;
        enemy.z += dz * factor;
    }

    // Fast Y-tracking: enemies stay near the player's altitude.
    // This prevents Y-drift when the player flies with pitch.
    // Use current playerPos.y (not stale aiTargetY) so tracking is immediate.
    const yGap = playerPos.y - enemy.y;
    enemy.y += yGap * Math.min(5.0 * delta, 1);
}

// ============================================================
// ENEMY FIRING
// ============================================================

/**
 * Update an enemy's fire cooldown and potentially fire a shot.
 * Returns a shot object {x,y,z,vx,vy,vz} or null.
 */
export function updateEnemyFiring(enemy, playerPos, delta, rng = Math.random) {
    if (enemy.hp <= 0) return null;

    enemy.fireCooldown -= delta;
    if (enemy.fireCooldown > 0) return null;

    const d = dist3(enemy, playerPos);
    if (d > FIRE_RANGE) return null;

    // Reset cooldown
    enemy.fireCooldown = enemy.fireRate * (0.7 + rng() * 0.6);

    // Fire toward player with some inaccuracy
    const dir = normalize3({
        x: playerPos.x - enemy.x,
        y: playerPos.y - enemy.y,
        z: playerPos.z - enemy.z,
    });

    const spread = enemy.type === 'fighter' ? 0.12 : enemy.type === 'cruiser' ? 0.08 : 0.05;
    dir.x += (rng() - 0.5) * spread;
    dir.y += (rng() - 0.5) * spread;
    dir.z += (rng() - 0.5) * spread;
    const normDir = normalize3(dir);

    return {
        x: enemy.x,
        y: enemy.y,
        z: enemy.z,
        vx: normDir.x * SHOT_SPEED,
        vy: normDir.y * SHOT_SPEED,
        vz: normDir.z * SHOT_SPEED,
        life: 2.0,
    };
}

// ============================================================
// PLAYER DAMAGE
// ============================================================

const SYSTEMS = ['P', 'E', 'S', 'C', 'L', 'R'];

/**
 * Apply damage to the player. Returns an object describing what happened.
 * @param {object} playerState - must have { shields, energy, damage: {P,E,S,C,L,R} }
 * @param {number} amount - base damage (typically 100-300)
 * @param {function} rng
 */
export function applyDamageToPlayer(playerState, amount, rng = Math.random) {
    const result = { energyLost: 0, systemDamaged: null, shieldsAbsorbed: false, destroyed: false };

    if (playerState.shields && !playerState.damage.S && playerState.energy > 0) {
        // Shields absorb most damage as energy cost
        const absorbed = amount * 2; // shields drain double the damage as energy
        const energyLoss = Math.min(absorbed, playerState.energy);
        playerState.energy -= energyLoss;
        result.energyLost = energyLoss;
        result.shieldsAbsorbed = true;

        // Bleedthrough chance when shields are low
        if (playerState.energy < 500 && rng() < 0.3) {
            const sys = SYSTEMS[Math.floor(rng() * SYSTEMS.length)];
            playerState.damage[sys] = true;
            result.systemDamaged = sys;
        }
    } else if (!playerState.shields || playerState.damage.S) {
        // No shields or shields damaged — ship destroyed
        result.destroyed = true;
    } else {
        // Shields on but no energy left — ship destroyed
        result.destroyed = true;
    }

    return result;
}

// ============================================================
// TARGETING COMPUTER
// ============================================================

/**
 * Find the closest alive enemy within a targeting cone.
 * @param {array} enemies
 * @param {{x,y,z}} shipPos
 * @param {{x,y,z}} forward - normalized ship forward direction
 * @param {number} cone - half-angle in radians (e.g., 0.3)
 * @returns {number|null} index of locked enemy, or null
 */
export function findTargetLock(enemies, shipPos, forward, cone) {
    let bestIndex = null;
    let bestDist = Infinity;

    for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (e.hp <= 0) continue;

        const dx = e.x - shipPos.x;
        const dy = e.y - shipPos.y;
        const dz = e.z - shipPos.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d === 0) continue;

        // Angle between forward and enemy direction
        const dotVal = (dx * forward.x + dy * forward.y + dz * forward.z) / d;
        const angle = Math.acos(Math.min(1, Math.max(-1, dotVal)));

        if (angle <= cone && d < bestDist) {
            bestDist = d;
            bestIndex = i;
        }
    }

    return bestIndex;
}

/**
 * Compute a homing direction for a torpedo toward a target.
 * Returns a new velocity direction (normalized) that steers toward the target.
 * @param {{x,y,z}} torpedoPos
 * @param {{x,y,z}} torpedoVel - current velocity (not normalized)
 * @param {{x,y,z}} targetPos
 * @param {number} homingStrength - 0-1, how aggressively to steer
 * @returns {{x,y,z}} new normalized direction
 */
export function computeHomingDirection(torpedoPos, torpedoVel, targetPos, homingStrength) {
    const toTarget = normalize3({
        x: targetPos.x - torpedoPos.x,
        y: targetPos.y - torpedoPos.y,
        z: targetPos.z - torpedoPos.z,
    });

    const currentDir = normalize3(torpedoVel);

    // Blend current direction toward target
    const blended = {
        x: currentDir.x + (toTarget.x - currentDir.x) * homingStrength,
        y: currentDir.y + (toTarget.y - currentDir.y) * homingStrength,
        z: currentDir.z + (toTarget.z - currentDir.z) * homingStrength,
    };

    return normalize3(blended);
}

// ============================================================
// COMBAT ORCHESTRATOR
// ============================================================

/**
 * Run one frame of combat simulation.
 * @param {object} params
 * @param {array} params.enemies - mutable enemy array
 * @param {array} params.torpedoes - array of {x,y,z,vx,vy,vz}
 * @param {array} params.enemyShots - mutable array of {x,y,z,vx,vy,vz,life}
 * @param {object} params.playerState - mutable {shields, energy, damage, ...}
 * @param {{x,y,z}} params.playerPos
 * @param {number} params.delta
 * @param {function} [params.rng]
 * @returns {object} events { hits[], kills[], shotsCreated[], playerHit, sectorClear, score }
 */
export function combatTick({
    enemies,
    torpedoes,
    enemyShots,
    playerState,
    playerPos,
    delta,
    rng = Math.random,
}) {
    const events = {
        hits: [],      // {torpedoIndex, enemyIndex}
        kills: [],     // {enemyIndex, type, points}
        shotsCreated: [], // new enemy shots
        playerHit: null, // damage result or null
        sectorClear: false,
        score: 0,
    };

    // 1) Check torpedo hits on enemies
    const torpedoHits = checkTorpedoHits(torpedoes, enemies, delta);
    for (const hit of torpedoHits) {
        const enemy = enemies[hit.enemyIndex];
        const killed = applyHit(enemy);
        events.hits.push({ torpedoIndex: hit.torpedoIndex, enemyIndex: hit.enemyIndex });
        if (killed) {
            events.kills.push({
                enemyIndex: hit.enemyIndex,
                type: enemy.type,
                points: enemy.points,
            });
            events.score += enemy.points;
        }
    }

    // 2) Update enemy AI and firing
    for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        updateEnemyAI(e, playerPos, delta, rng);
        const shot = updateEnemyFiring(e, playerPos, delta, rng);
        if (shot) {
            enemyShots.push(shot);
            events.shotsCreated.push(shot);
        }
    }

    // 3) Update enemy shots and check player hits
    for (let i = enemyShots.length - 1; i >= 0; i--) {
        const shot = enemyShots[i];
        shot.life -= delta;
        if (shot.life <= 0) {
            enemyShots.splice(i, 1);
            continue;
        }

        // Check player hit before moving (sweep from current position)
        if (checkShotHitsPlayer(shot, playerPos, PLAYER_RADIUS, delta)) {
            const dmgAmount = 100 + rng() * 200;
            events.playerHit = applyDamageToPlayer(playerState, dmgAmount, rng);
            enemyShots.splice(i, 1);
            continue;
        }

        // Move shot
        shot.x += shot.vx * delta;
        shot.y += shot.vy * delta;
        shot.z += shot.vz * delta;
    }

    // 4) Check if sector is clear
    if (sectorEnemyCount(enemies) === 0 && enemies.length > 0) {
        events.sectorClear = true;
    }

    return events;
}
