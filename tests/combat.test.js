import { describe, it, expect } from 'vitest';
import {
    ENEMY_TYPES,
    createEnemy,
    spawnEnemiesForSector,
    applyHit,
    sectorEnemyCount,
    updateEnemyAI,
    updateEnemyFiring,
    applyDamageToPlayer,
    findTargetLock,
    computeHomingDirection,
    combatTick,
} from '../game/combat.js';

// Deterministic RNG helper — returns values from a predefined list
function makeRng(values) {
    let i = 0;
    return () => values[i++ % values.length];
}

// ============================================================
// Cycle 1: ENEMY_TYPES + createEnemy
// ============================================================
describe('ENEMY_TYPES', () => {
    it('defines fighter, cruiser, and basestar', () => {
        expect(ENEMY_TYPES.fighter).toBeDefined();
        expect(ENEMY_TYPES.cruiser).toBeDefined();
        expect(ENEMY_TYPES.basestar).toBeDefined();
    });

    it('fighter has 1 HP, high speed, small radius', () => {
        const f = ENEMY_TYPES.fighter;
        expect(f.hp).toBe(1);
        expect(f.speed).toBeGreaterThan(150);
        expect(f.radius).toBeLessThan(15);
    });

    it('cruiser has 2 HP, medium speed', () => {
        const c = ENEMY_TYPES.cruiser;
        expect(c.hp).toBe(2);
        expect(c.speed).toBeGreaterThan(80);
        expect(c.speed).toBeLessThan(200);
    });

    it('basestar has 4 HP, slow speed, large radius', () => {
        const b = ENEMY_TYPES.basestar;
        expect(b.hp).toBe(4);
        expect(b.speed).toBeLessThan(100);
        expect(b.radius).toBeGreaterThan(15);
    });
});

describe('createEnemy', () => {
    it('creates an enemy with correct type stats', () => {
        const e = createEnemy('fighter', { x: 10, y: 20, z: -30 });
        expect(e.type).toBe('fighter');
        expect(e.hp).toBe(1);
        expect(e.x).toBe(10);
        expect(e.y).toBe(20);
        expect(e.z).toBe(-30);
        expect(e.radius).toBe(ENEMY_TYPES.fighter.radius);
    });

    it('throws for unknown type', () => {
        expect(() => createEnemy('unknown', { x: 0, y: 0, z: 0 })).toThrow();
    });
});

// ============================================================
// Cycle 2: spawnEnemiesForSector
// ============================================================
describe('spawnEnemiesForSector', () => {
    it('spawns the correct number of enemies', () => {
        const enemies = spawnEnemiesForSector(3);
        expect(enemies).toHaveLength(3);
    });

    it('places enemies 200-800 units from origin', () => {
        const enemies = spawnEnemiesForSector(5);
        for (const e of enemies) {
            const dist = Math.sqrt(e.x * e.x + e.y * e.y + e.z * e.z);
            expect(dist).toBeGreaterThanOrEqual(199); // small floating point tolerance
            expect(dist).toBeLessThanOrEqual(801);
        }
    });

    it('respects deterministic rng for type selection', () => {
        // rng returns 0.0 for type roll → count=2, roll < 0.4 → cruiser
        const rng = makeRng([0.0, 0.5, 0.5, 0.5]);
        const enemies = spawnEnemiesForSector(2, rng);
        expect(enemies[0].type).toBe('cruiser');
    });
});

// ============================================================
// Cycle 5: applyHit + sectorEnemyCount
// ============================================================
describe('applyHit', () => {
    it('fighter dies in 1 hit', () => {
        const e = createEnemy('fighter', { x: 0, y: 0, z: -100 });
        const killed = applyHit(e);
        expect(killed).toBe(true);
        expect(e.hp).toBe(0);
    });

    it('basestar survives 3 hits, dies on 4th', () => {
        const e = createEnemy('basestar', { x: 0, y: 0, z: -100 });
        expect(applyHit(e)).toBe(false); // hp: 3
        expect(applyHit(e)).toBe(false); // hp: 2
        expect(applyHit(e)).toBe(false); // hp: 1
        expect(applyHit(e)).toBe(true);  // hp: 0
    });

    it('returns false if already dead', () => {
        const e = createEnemy('fighter', { x: 0, y: 0, z: -100 });
        e.hp = 0;
        expect(applyHit(e)).toBe(false);
    });
});

describe('sectorEnemyCount', () => {
    it('counts only alive enemies', () => {
        const enemies = [
            createEnemy('fighter', { x: 0, y: 0, z: -100 }),
            createEnemy('fighter', { x: 0, y: 0, z: -200 }),
            createEnemy('cruiser', { x: 0, y: 0, z: -300 }),
        ];
        enemies[1].hp = 0; // kill one
        expect(sectorEnemyCount(enemies)).toBe(2);
    });

    it('returns 0 for empty array', () => {
        expect(sectorEnemyCount([])).toBe(0);
    });
});

// ============================================================
// Cycle 6: updateEnemyAI
// ============================================================
describe('updateEnemyAI', () => {
    it('fighter moves erratically (changes target quickly)', () => {
        const e = createEnemy('fighter', { x: 0, y: 0, z: -300 });
        e.aiTimer = 0; // force new target
        const playerPos = { x: 0, y: 0, z: 0 };
        const rng = makeRng([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
        updateEnemyAI(e, playerPos, 0.016, rng);

        // Fighter should have moved
        const moved = e.x !== 0 || e.y !== 0 || e.z !== -300;
        expect(moved).toBe(true);
    });

    it('skips dead enemies', () => {
        const e = createEnemy('fighter', { x: 0, y: 0, z: -300 });
        e.hp = 0;
        const startX = e.x;
        updateEnemyAI(e, { x: 0, y: 0, z: 0 }, 0.016);
        expect(e.x).toBe(startX); // no movement
    });

    it('basestar drifts slowly toward player', () => {
        const e = createEnemy('basestar', { x: 0, y: 0, z: -500 });
        e.aiTimer = 0;
        const playerPos = { x: 0, y: 0, z: 0 };
        const rng = makeRng([0.5]);
        updateEnemyAI(e, playerPos, 1.0, rng);
        // Should have moved closer (z toward 0)
        expect(e.z).toBeGreaterThan(-500);
    });
});

// ============================================================
// Cycle 7: updateEnemyFiring
// ============================================================
describe('updateEnemyFiring', () => {
    it('fires when cooldown reaches 0 and in range', () => {
        const e = createEnemy('fighter', { x: 0, y: 0, z: -200 });
        e.fireCooldown = 0; // ready to fire
        const shot = updateEnemyFiring(e, { x: 0, y: 0, z: 0 }, 0.016, makeRng([0.5, 0.5, 0.5]));
        expect(shot).not.toBeNull();
        expect(shot.vz).toBeGreaterThan(0); // moving toward player at z=0
    });

    it('returns null when still cooling down', () => {
        const e = createEnemy('fighter', { x: 0, y: 0, z: -200 });
        e.fireCooldown = 5.0;
        const shot = updateEnemyFiring(e, { x: 0, y: 0, z: 0 }, 0.016);
        expect(shot).toBeNull();
    });

    it('returns null when enemy is dead', () => {
        const e = createEnemy('fighter', { x: 0, y: 0, z: -200 });
        e.hp = 0;
        e.fireCooldown = 0;
        const shot = updateEnemyFiring(e, { x: 0, y: 0, z: 0 }, 0.016);
        expect(shot).toBeNull();
    });

    it('returns null when enemy is out of range', () => {
        const e = createEnemy('fighter', { x: 0, y: 0, z: -1000 });
        e.fireCooldown = 0;
        const shot = updateEnemyFiring(e, { x: 0, y: 0, z: 0 }, 0.016);
        expect(shot).toBeNull();
    });
});

// ============================================================
// Cycle 8: applyDamageToPlayer
// ============================================================
describe('applyDamageToPlayer', () => {
    it('shields absorb damage as energy cost', () => {
        const ps = {
            shields: true,
            energy: 5000,
            damage: { P: false, E: false, S: false, C: false, L: false, R: false },
        };
        const result = applyDamageToPlayer(ps, 200, makeRng([0.9])); // high rng = no bleedthrough
        expect(result.shieldsAbsorbed).toBe(true);
        expect(result.energyLost).toBe(400); // 200 * 2
        expect(ps.energy).toBe(4600);
        expect(result.systemDamaged).toBeNull();
    });

    it('no shields = ship destroyed', () => {
        const ps = {
            shields: false,
            energy: 5000,
            damage: { P: false, E: false, S: false, C: false, L: false, R: false },
        };
        const result = applyDamageToPlayer(ps, 200, makeRng([0.5]));
        expect(result.destroyed).toBe(true);
    });

    it('shields damaged (S) = ship destroyed even if shields toggled on', () => {
        const ps = {
            shields: true,
            energy: 5000,
            damage: { P: false, E: false, S: true, C: false, L: false, R: false },
        };
        const result = applyDamageToPlayer(ps, 200, makeRng([0.5]));
        expect(result.destroyed).toBe(true);
    });

    it('shield bleedthrough when energy is low', () => {
        const ps = {
            shields: true,
            energy: 300,
            damage: { P: false, E: false, S: false, C: false, L: false, R: false },
        };
        // rng=0.1 → < 0.3 so bleedthrough happens; rng=0.0 → picks system P
        const result = applyDamageToPlayer(ps, 200, makeRng([0.1, 0.0]));
        expect(result.shieldsAbsorbed).toBe(true);
        expect(result.systemDamaged).toBe('P');
    });
});

// ============================================================
// Cycle 9: findTargetLock + computeHomingDirection
// ============================================================
describe('findTargetLock', () => {
    it('locks closest enemy in cone', () => {
        const enemies = [
            createEnemy('fighter', { x: 0, y: 0, z: -500 }),
            createEnemy('fighter', { x: 0, y: 0, z: -200 }),
        ];
        const idx = findTargetLock(enemies, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, 0.3);
        expect(idx).toBe(1); // closer one
    });

    it('ignores dead enemies', () => {
        const enemies = [
            createEnemy('fighter', { x: 0, y: 0, z: -200 }),
        ];
        enemies[0].hp = 0;
        const idx = findTargetLock(enemies, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, 0.3);
        expect(idx).toBeNull();
    });

    it('ignores enemies outside cone', () => {
        const enemies = [
            createEnemy('fighter', { x: 500, y: 0, z: -50 }), // way off to the side
        ];
        const idx = findTargetLock(enemies, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, 0.3);
        expect(idx).toBeNull();
    });
});

describe('computeHomingDirection', () => {
    it('steers toward the target', () => {
        const torpPos = { x: 0, y: 0, z: 0 };
        const torpVel = { x: 0, y: 0, z: -1000 }; // moving forward
        const target = { x: 100, y: 0, z: -200 }; // off to the right

        const dir = computeHomingDirection(torpPos, torpVel, target, 0.5);
        // Should have some positive x component (steering right)
        expect(dir.x).toBeGreaterThan(0);
        // Should still be mostly forward
        expect(dir.z).toBeLessThan(0);
    });

    it('result is normalized', () => {
        const dir = computeHomingDirection(
            { x: 0, y: 0, z: 0 },
            { x: 0, y: 0, z: -1000 },
            { x: 300, y: 0, z: -100 },
            0.5,
        );
        const len = Math.sqrt(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z);
        expect(len).toBeCloseTo(1, 5);
    });
});

// ============================================================
// Cycle 11: combatTick
// ============================================================
describe('combatTick', () => {
    function makePlayerState() {
        return {
            shields: true,
            energy: 5000,
            damage: { P: false, E: false, S: false, C: false, L: false, R: false },
        };
    }

    it('detects torpedo hits and kills', () => {
        const enemies = [createEnemy('fighter', { x: 0, y: 0, z: -100 })];
        const torpedoes = [{ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: -1500 }];

        const events = combatTick({
            enemies,
            torpedoes,
            enemyShots: [],
            playerState: makePlayerState(),
            playerPos: { x: 0, y: 0, z: 0 },
            delta: 1.0,
            rng: makeRng([0.9, 0.5, 0.5, 0.5, 0.5, 0.5]),
        });

        expect(events.hits).toHaveLength(1);
        expect(events.kills).toHaveLength(1);
        expect(events.kills[0].type).toBe('fighter');
        expect(events.score).toBe(50);
    });

    it('detects sector clear when all enemies dead', () => {
        const enemies = [createEnemy('fighter', { x: 0, y: 0, z: -100 })];
        enemies[0].hp = 0; // already dead

        const events = combatTick({
            enemies,
            torpedoes: [],
            enemyShots: [],
            playerState: makePlayerState(),
            playerPos: { x: 0, y: 0, z: 0 },
            delta: 0.016,
            rng: makeRng([0.9]),
        });

        expect(events.sectorClear).toBe(true);
    });

    it('orchestrates enemy shots and player hits', () => {
        const enemies = [createEnemy('fighter', { x: 0, y: 0, z: -200 })];
        enemies[0].fireCooldown = 0; // ready to fire

        // Create a shot that's already right on top of the player
        const enemyShots = [{
            x: 0, y: 0, z: -10,
            vx: 0, vy: 0, vz: 500,
            life: 2.0,
        }];

        const ps = makePlayerState();
        const events = combatTick({
            enemies,
            torpedoes: [],
            enemyShots,
            playerState: ps,
            playerPos: { x: 0, y: 0, z: 0 },
            delta: 1.0,
            rng: makeRng([0.9, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]),
        });

        expect(events.playerHit).not.toBeNull();
    });

    it('returns empty events when no enemies', () => {
        const events = combatTick({
            enemies: [],
            torpedoes: [],
            enemyShots: [],
            playerState: makePlayerState(),
            playerPos: { x: 0, y: 0, z: 0 },
            delta: 0.016,
        });

        expect(events.hits).toHaveLength(0);
        expect(events.kills).toHaveLength(0);
        expect(events.sectorClear).toBe(false);
        expect(events.playerHit).toBeNull();
    });
});
