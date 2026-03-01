// ============================================================
// COLLISION — Pure math, no Three.js dependency
// All positions/directions are {x, y, z} plain objects.
// ============================================================

/**
 * Ray-sphere intersection test.
 * Returns distance along ray to first hit, or null if no intersection.
 * @param {{x,y,z}} origin  - ray start
 * @param {{x,y,z}} dir     - ray direction (must be normalized)
 * @param {{x,y,z}} center  - sphere center
 * @param {number}   radius - sphere radius
 * @returns {number|null}
 */
export function raySphereIntersect(origin, dir, center, radius) {
    const ox = origin.x - center.x;
    const oy = origin.y - center.y;
    const oz = origin.z - center.z;

    const a = dir.x * dir.x + dir.y * dir.y + dir.z * dir.z;
    const b = 2 * (ox * dir.x + oy * dir.y + oz * dir.z);
    const c = ox * ox + oy * oy + oz * oz - radius * radius;

    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;

    const sqrtDisc = Math.sqrt(disc);
    const t1 = (-b - sqrtDisc) / (2 * a);
    const t2 = (-b + sqrtDisc) / (2 * a);

    // Return nearest positive intersection
    if (t1 > 0) return t1;
    if (t2 > 0) return t2;
    return null; // sphere is behind ray
}

/**
 * Check which torpedoes hit which enemies this frame.
 * Torpedoes are swept along their velocity for `delta` seconds.
 * Returns array of {torpedoIndex, enemyIndex, distance}.
 * Skips dead enemies (hp <= 0).
 */
export function checkTorpedoHits(torpedoes, enemies, delta) {
    const hits = [];
    for (let ti = 0; ti < torpedoes.length; ti++) {
        const t = torpedoes[ti];
        const speed = Math.sqrt(t.vx * t.vx + t.vy * t.vy + t.vz * t.vz);
        if (speed === 0) continue;
        const dir = { x: t.vx / speed, y: t.vy / speed, z: t.vz / speed };
        const maxDist = speed * delta;

        for (let ei = 0; ei < enemies.length; ei++) {
            const e = enemies[ei];
            if (e.hp <= 0) continue;

            const dist = raySphereIntersect(t, dir, e, e.radius);
            if (dist !== null && dist <= maxDist) {
                hits.push({ torpedoIndex: ti, enemyIndex: ei, distance: dist });
                break; // this torpedo can only hit one enemy
            }
        }
    }
    return hits;
}

/**
 * Check if an enemy shot hits the player this frame.
 * Shot is swept along its velocity for `delta` seconds.
 * Returns true if hit.
 */
export function checkShotHitsPlayer(shot, playerPos, radius, delta) {
    const speed = Math.sqrt(shot.vx * shot.vx + shot.vy * shot.vy + shot.vz * shot.vz);
    if (speed === 0) return false;
    const dir = { x: shot.vx / speed, y: shot.vy / speed, z: shot.vz / speed };
    const maxDist = speed * delta;

    const dist = raySphereIntersect(shot, dir, playerPos, radius);
    return dist !== null && dist <= maxDist;
}
