import type { HmpSpellCastRefusal } from "../types";
import type { TargetLimits, TargetLookup, TargetPlayer, TargetPosition } from "./internal";

const distance = (a: TargetPosition, b: TargetPosition) => Math.hypot(Number(a.x) - Number(b.x), Number(a.y) - Number(b.y), Number(a.z) - Number(b.z));
const worldOf = (entity: { virtualWorld?: number }) => Number(entity.virtualWorld) || 0;

function areaOf(player: TargetPlayer): string | null {
    try { return typeof player.location === "function" ? player.location()?.areaId ?? null : null; }
    catch (_) { return null; }
}

/**
 * Checks a cast's target against what the server holds: the entity exists, shares the caster's world (and, for a
 * player, their map), the caster can see a player, and it is in range. The host already drops targets it doesn't
 * know or that are past 80 m; this catches the rest. null means the target stands.
 */
function checkCastTarget(caster: TargetPlayer, target: HogwartsMpSpellCastTarget | null | undefined, limits: TargetLimits, lookup: TargetLookup): HmpSpellCastRefusal | null {
    if (!target || typeof target !== "object") return null;
    let position: TargetPosition | null = target.point && typeof target.point === "object" ? target.point : null;
    if (target.kind !== "point") {
        const id = Number(target.id);
        if (!Number.isSafeInteger(id)) return "target-missing";
        if (target.kind === "player") {
            const victim = lookup.player(id);
            if (!victim || victim.connected === false) return "target-missing";
            if (worldOf(victim) !== worldOf(caster)) return "target-world";
            const casterArea = areaOf(caster), victimArea = areaOf(victim);
            if (casterArea && victimArea && casterArea !== victimArea) return "target-world";
            if (victim.id !== caster.id && typeof victim.isVisibleFor === "function" && victim.isVisibleFor(caster as never) === false) return "target-hidden";
            position = victim.position;
        } else {
            const entity = lookup.entity(target.kind, id);
            if (entity === null) return "target-missing";
            if (entity) {
                if (worldOf(entity) !== worldOf(caster)) return "target-world";
                position = entity.position;
            }
        }
    }
    if (!position || !caster.position) return null;
    const limit = Math.min(limits.maxDistance, limits.range === null ? Number.POSITIVE_INFINITY : limits.range + limits.rangeSlack);
    return distance(caster.position, position) > limit ? "target-range" : null;
}

export = { checkCastTarget };
