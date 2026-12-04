import assert = require("node:assert");
import fs = require("node:fs");
import os = require("node:os");
import path = require("node:path");
import libConfig = require("../../hmp-lib/server/config");
import castingModule = require("../server/casting");
import configModule = require("../server/config");
import targetsModule = require("../server/targets");
import clientCastingModule = require("../client/casting");
import type { HmpSpellCastingState, HmpSpellPlayer } from "../types";
import type { TargetEntity, TargetLookup, TargetPlayer } from "../server/internal";

const { createCastingLocks } = castingModule;
const { loadConfig } = configModule;
const { checkCastTarget } = targetsModule;
const { createCastingClient } = clientCastingModule;

function configWith(name: string, value: Record<string, unknown>) {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), `hmp-spells-${name}-`));
    fs.mkdirSync(path.join(cwd, "data"));
    fs.writeFileSync(path.join(cwd, "data", "hmp-spells.json"), JSON.stringify(value));
    return loadConfig({ config: libConfig } as never, { env: {}, cwd });
}

// Defaults keep today's behaviour: nothing locks on its own, and no cast target is checked until castTargets.enabled.
const defaults = configWith("defaults", {});
assert.deepStrictEqual(defaults.castingLock, { enabled: true, aim: true, whileDowned: false, whileHeldBy: [] });
assert.deepStrictEqual(defaults.castTargets, { enabled: false, maxDistance: 8000, rangeSlack: 500 });
assert.strictEqual(defaults.fizzleRefusedCasts, true);
const tuned = configWith("tuned", {
    fizzleRefusedCasts: false,
    castingLock: { whileDowned: true, whileHeldBy: ["hmp-admin", "hmp-admin"] },
    castTargets: { enabled: true, maxDistance: -1, rangeSlack: 250 },
});
assert.deepStrictEqual(tuned.castingLock, { enabled: true, aim: true, whileDowned: true, whileHeldBy: ["hmp-admin"] }, "a partial block keeps the other defaults");
assert.deepStrictEqual(tuned.castTargets, { enabled: true, maxDistance: 8000, rangeSlack: 250 }, "a bad distance falls back");
assert.strictEqual(tuned.fizzleRefusedCasts, false);
assert.strictEqual(configWith("partial-targets", { castTargets: { maxDistance: 4000 } }).castTargets.enabled, false, "only an explicit true turns the target check on");
assert.throws(() => configWith("bad-holders", { castingLock: { whileHeldBy: "hmp-admin" } }), /whileHeldBy must be an array/);

// Owner keys: one resource releasing its lock never lifts another's.
const sent: Array<{ id: number; state: HmpSpellCastingState }> = [];
const player = { id: 7, nickname: "Caster", emit() {} } as HmpSpellPlayer;
const other = { id: 8, nickname: "Other", emit() {} } as HmpSpellPlayer;
const locks = createCastingLocks<HmpSpellPlayer>({ enabled: true, send: (target, state) => sent.push({ id: target.id, state }), now: () => 0 });
assert.strictEqual(locks.isLocked(player), false);
assert.strictEqual(locks.lock(player, { resource: "hmp-arena", reason: "countdown", aim: false }), true);
assert.deepStrictEqual(sent.splice(0), [{ id: 7, state: { casting: true, aim: false } }]);
assert.strictEqual(locks.lock(player, { resource: "hmp-arena", reason: "countdown", aim: false }), false, "the same lock again changes nothing");
assert.strictEqual(locks.lock(player, { resource: "hmp-jail", id: "cell", reason: "jailed" }), true);
assert.deepStrictEqual(sent.splice(0), [{ id: 7, state: { casting: true, aim: true } }], "any lock taking aim holds aim off");
assert.deepStrictEqual(locks.list(player).map((lock) => `${lock.resource}:${lock.id}`), ["hmp-arena:default", "hmp-jail:cell"]);
assert.strictEqual(locks.unlock(player, "hmp-jail", "other"), false, "only the exact owner key releases");
assert.strictEqual(locks.unlock(player, "hmp-arena"), true);
assert.deepStrictEqual(locks.state(player), { casting: true, aim: true }, "the jail's lock stands after the arena lets go");
assert.deepStrictEqual(sent.splice(0), [], "an unchanged state is not re-sent");
assert.strictEqual(locks.lock(other, { resource: "hmp-jail", id: "cell" }), true);
assert.strictEqual(locks.clear("HMP-JAIL"), 2, "a stopping resource drops its locks on every player");
assert.deepStrictEqual(sent.splice(0).map((entry) => [entry.id, entry.state.casting]), [[8, true], [7, false], [8, false]]);
assert.throws(() => locks.lock(player, { resource: "bad resource" }), /resource is invalid/);
// A client that restarted holds nothing: sync re-sends only a standing lock.
locks.sync(player);
assert.deepStrictEqual(sent.splice(0), []);
locks.lock(player, { resource: "hmp-arena" });
sent.length = 0;
locks.sync(player);
assert.deepStrictEqual(sent.splice(0), [{ id: 7, state: { casting: true, aim: true } }]);
assert.strictEqual(locks.count(), 1);
locks.forget(player);
assert.strictEqual(locks.isLocked(player), false, "a disconnect forgets the player's locks");
locks.stop();
assert.strictEqual(locks.lock(player, { resource: "hmp-arena" }), false, "a stopped service refuses locks");
const off = createCastingLocks<HmpSpellPlayer>({ enabled: false, send: () => assert.fail("a disabled lock sends nothing") });
assert.strictEqual(off.lock(player, { resource: "hmp-arena" }), false);
assert.strictEqual(off.enabled(), false);

// Target check: the server's own world, not the caster's report.
const at = (x: number, world = 0, area = "Overland") => ({ position: { x, y: 0, z: 0 }, virtualWorld: world, location: () => ({ areaId: area }) });
const caster: TargetPlayer = { id: 1, ...at(0) };
const players = new Map<number, TargetPlayer>([
    [2, { id: 2, ...at(1000) }],
    [3, { id: 3, ...at(1000, 5) }],
    [4, { id: 4, ...at(1000, 0, "Dungeon") }],
    [5, { id: 5, ...at(1000), isVisibleFor: () => false }],
    [6, { id: 6, ...at(1000), connected: false }],
]);
const entities = new Map<number, TargetEntity>([[20, at(500)], [21, at(500, 2)]]);
const lookup: TargetLookup = {
    player: (id) => players.get(id) ?? null,
    entity: (kind, id) => kind === "beast" ? undefined : entities.get(id) ?? null,
};
const limits = { maxDistance: 8000, range: null, rangeSlack: 500 };
const target = (kind: HogwartsMpSpellCastTarget["kind"], id: number | null, x = 0): HogwartsMpSpellCastTarget => ({ kind, id, point: { x, y: 0, z: 0 } });
assert.strictEqual(checkCastTarget(caster, null, limits, lookup), null, "no target, nothing to check");
assert.strictEqual(checkCastTarget(caster, undefined, limits, lookup), null, "a 1.15 host reports no target");
assert.strictEqual(checkCastTarget(caster, target("player", 2), limits, lookup), null);
assert.strictEqual(checkCastTarget(caster, target("player", 99), limits, lookup), "target-missing");
assert.strictEqual(checkCastTarget(caster, target("player", 6), limits, lookup), "target-missing");
assert.strictEqual(checkCastTarget(caster, target("player", 3), limits, lookup), "target-world");
assert.strictEqual(checkCastTarget(caster, target("player", 4), limits, lookup), "target-world", "another map is another world");
assert.strictEqual(checkCastTarget(caster, target("player", 5), limits, lookup), "target-hidden");
assert.strictEqual(checkCastTarget(caster, target("npc", 20), limits, lookup), null);
assert.strictEqual(checkCastTarget(caster, target("npc", 21), limits, lookup), "target-world");
assert.strictEqual(checkCastTarget(caster, target("worldObject", 22), limits, lookup), "target-missing");
assert.strictEqual(checkCastTarget(caster, target("beast", 99, 100), limits, lookup), null, "a kind this host can't list goes unchecked");
assert.strictEqual(checkCastTarget(caster, target("npc", null), limits, lookup), "target-missing");
assert.strictEqual(checkCastTarget(caster, target("point", null, 7999), limits, lookup), null);
assert.strictEqual(checkCastTarget(caster, target("point", null, 8001), limits, lookup), "target-range");
assert.strictEqual(checkCastTarget(caster, target("player", 2), { ...limits, range: 400 }, lookup), "target-range", "a defined spell's range, plus slack");
assert.strictEqual(checkCastTarget(caster, target("player", 2), { ...limits, range: 600 }, lookup), null);

// Client: the server's word goes through the host's own holds, which a 1.15 host lacks.
const holds: string[] = [];
const host = {
    setCastingEnabled: (enabled: boolean) => holds.push(`casting ${enabled}`),
    setAimEnabled: (enabled: boolean) => holds.push(`aim ${enabled}`),
};
let fizzles = 0;
const client = createCastingClient({ player: host, spells: { fizzle: () => { fizzles++; return true; } } });
assert.strictEqual(client.supported(), true);
assert.deepStrictEqual(client.apply(JSON.stringify({ casting: true, aim: true })), { casting: true, aim: true });
assert.deepStrictEqual(holds.splice(0), ["casting false", "aim false"]);
client.apply({ casting: true, aim: false });
assert.deepStrictEqual(holds.splice(0), ["aim true"]);
client.apply({ casting: false, aim: true });
assert.deepStrictEqual(holds.splice(0), ["casting true"], "aim is never held without casting");
assert.strictEqual(client.fizzle(), true);
assert.strictEqual(fizzles, 1);
client.apply({ casting: true, aim: true });
holds.length = 0;
client.stop();
assert.deepStrictEqual(holds.splice(0), ["casting true", "aim true"], "stopping gives the holds back");
client.apply({ casting: true });
assert.deepStrictEqual(holds, [], "a stopped client applies nothing");
assert.strictEqual(client.fizzle(), false);
const older = createCastingClient({ player: {}, spells: {} });
assert.strictEqual(older.supported(), false);
assert.deepStrictEqual(older.apply({ casting: true, aim: true }), { casting: true, aim: true }, "a 1.15 client keeps the state without the holds");
assert.strictEqual(older.fizzle(), false);
const throwing = createCastingClient({ player: { setCastingEnabled() { throw new Error("no pawn"); } }, spells: null, log: () => undefined });
assert.doesNotThrow(() => throwing.apply({ casting: true }));

console.log("hmp-spells casting tests passed");
