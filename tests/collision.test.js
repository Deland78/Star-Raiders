import { describe, it, expect } from 'vitest';
import { raySphereIntersect, checkTorpedoHits, checkShotHitsPlayer } from '../game/collision.js';

// ============================================================
// raySphereIntersect
// ============================================================
describe('raySphereIntersect', () => {
    it('returns distance for a direct hit along Z axis', () => {
        const origin = { x: 0, y: 0, z: 0 };
        const dir = { x: 0, y: 0, z: -1 };
        const center = { x: 0, y: 0, z: -100 };
        const radius = 10;
        const dist = raySphereIntersect(origin, dir, center, radius);
        expect(dist).toBeCloseTo(90, 1); // 100 - 10
    });

    it('returns distance for a grazing hit', () => {
        const origin = { x: 0, y: 0, z: 0 };
        const dir = { x: 0, y: 0, z: -1 };
        const center = { x: 9.9, y: 0, z: -100 }; // just barely within radius 10
        const radius = 10;
        const dist = raySphereIntersect(origin, dir, center, radius);
        expect(dist).not.toBeNull();
        expect(dist).toBeGreaterThan(0);
    });

    it('returns null for a miss', () => {
        const origin = { x: 0, y: 0, z: 0 };
        const dir = { x: 0, y: 0, z: -1 };
        const center = { x: 50, y: 0, z: -100 }; // way off to the side
        const radius = 10;
        const dist = raySphereIntersect(origin, dir, center, radius);
        expect(dist).toBeNull();
    });

    it('returns null when sphere is behind the ray', () => {
        const origin = { x: 0, y: 0, z: 0 };
        const dir = { x: 0, y: 0, z: -1 };
        const center = { x: 0, y: 0, z: 100 }; // behind
        const radius = 10;
        const dist = raySphereIntersect(origin, dir, center, radius);
        expect(dist).toBeNull();
    });

    it('handles ray originating inside sphere', () => {
        const origin = { x: 0, y: 0, z: 0 };
        const dir = { x: 0, y: 0, z: -1 };
        const center = { x: 0, y: 0, z: 0 }; // origin is at center
        const radius = 10;
        const dist = raySphereIntersect(origin, dir, center, radius);
        expect(dist).not.toBeNull();
        expect(dist).toBeCloseTo(10, 1); // exit point
    });
});

// ============================================================
// checkTorpedoHits
// ============================================================
describe('checkTorpedoHits', () => {
    it('detects a torpedo hitting an enemy', () => {
        const torpedoes = [
            { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: -1500 },
        ];
        const enemies = [
            { x: 0, y: 0, z: -100, hp: 1, radius: 10 },
        ];
        const hits = checkTorpedoHits(torpedoes, enemies, 1.0);
        expect(hits).toHaveLength(1);
        expect(hits[0].torpedoIndex).toBe(0);
        expect(hits[0].enemyIndex).toBe(0);
    });

    it('returns empty for a miss', () => {
        const torpedoes = [
            { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: -1500 },
        ];
        const enemies = [
            { x: 500, y: 0, z: -100, hp: 1, radius: 10 },
        ];
        const hits = checkTorpedoHits(torpedoes, enemies, 1.0);
        expect(hits).toHaveLength(0);
    });

    it('skips dead enemies (hp <= 0)', () => {
        const torpedoes = [
            { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: -1500 },
        ];
        const enemies = [
            { x: 0, y: 0, z: -100, hp: 0, radius: 10 },
        ];
        const hits = checkTorpedoHits(torpedoes, enemies, 1.0);
        expect(hits).toHaveLength(0);
    });

    it('handles multiple simultaneous hits from different torpedoes', () => {
        const torpedoes = [
            { x: -50, y: 0, z: 0, vx: 0, vy: 0, vz: -1500 },
            { x: 50, y: 0, z: 0, vx: 0, vy: 0, vz: -1500 },
        ];
        const enemies = [
            { x: -50, y: 0, z: -100, hp: 1, radius: 10 },
            { x: 50, y: 0, z: -100, hp: 1, radius: 10 },
        ];
        const hits = checkTorpedoHits(torpedoes, enemies, 1.0);
        expect(hits).toHaveLength(2);
    });

    it('respects delta — too far to reach this frame', () => {
        const torpedoes = [
            { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: -100 },
        ];
        const enemies = [
            { x: 0, y: 0, z: -500, hp: 1, radius: 10 },
        ];
        // At speed 100, in 1 second we travel 100 units, but enemy is 490 units away
        const hits = checkTorpedoHits(torpedoes, enemies, 1.0);
        expect(hits).toHaveLength(0);
    });
});

// ============================================================
// checkShotHitsPlayer
// ============================================================
describe('checkShotHitsPlayer', () => {
    it('returns true when shot hits player', () => {
        const shot = { x: 0, y: 0, z: -100, vx: 0, vy: 0, vz: 500 };
        const playerPos = { x: 0, y: 0, z: 0 };
        const result = checkShotHitsPlayer(shot, playerPos, 10, 1.0);
        expect(result).toBe(true);
    });

    it('returns false when shot misses (off-axis)', () => {
        const shot = { x: 200, y: 0, z: -100, vx: 0, vy: 0, vz: 500 };
        const playerPos = { x: 0, y: 0, z: 0 };
        const result = checkShotHitsPlayer(shot, playerPos, 10, 1.0);
        expect(result).toBe(false);
    });

    it('returns false when shot is too far this frame', () => {
        const shot = { x: 0, y: 0, z: -1000, vx: 0, vy: 0, vz: 100 };
        const playerPos = { x: 0, y: 0, z: 0 };
        // Speed 100 * delta 1 = 100 units, but player is 990 units away
        const result = checkShotHitsPlayer(shot, playerPos, 10, 1.0);
        expect(result).toBe(false);
    });
});
