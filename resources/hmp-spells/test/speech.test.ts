import assert = require("node:assert");
import fs = require("node:fs");
import os = require("node:os");
import path = require("node:path");
import libConfig = require("../../hmp-lib/server/config");
import configModule = require("../server/config");
import clientModule = require("../client/service");
import speechModule = require("../client/speech");
import type { HmpSpellLoadoutAssignments } from "../types";

const { loadConfig } = configModule;
const { createSpellClient } = clientModule;
const { createSpeechClient } = speechModule;

function configWith(name: string, value: Record<string, unknown>) {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), `hmp-spells-${name}-`));
    fs.mkdirSync(path.join(cwd, "data"));
    fs.writeFileSync(path.join(cwd, "data", "hmp-spells.json"), JSON.stringify(value));
    return loadConfig({ config: libConfig } as never, { env: {}, cwd });
}

// Off unless the owner turns it on.
assert.deepStrictEqual(configWith("defaults", {}).speech, { enabled: false, cast: true, maxPerSecond: 2 });
assert.deepStrictEqual(configWith("on", { speech: { enabled: true, maxPerSecond: 99 } }).speech, { enabled: true, cast: true, maxPerSecond: 10 });
assert.deepStrictEqual(configWith("listen-only", { speech: { enabled: true, cast: false, maxPerSecond: 0 } }).speech, { enabled: true, cast: false, maxPerSecond: 2 });

// The client listens only for the incantations of unlocked spells, and forwards only those it listens for.
const lists: string[][] = [];
const sent: Array<{ name: string; payload: unknown }> = [];
const cast: string[] = [];
const host = {
    listen: (ids: string[]) => { lists.push([...ids]); },
    stop: () => { lists.push([]); },
    isAvailable: () => true,
    incantations: () => ["Accio", "Expulso", "Lumos", "Wingardium", "bad id"],
};
const speech = createSpeechClient({
    speech: host,
    events: { emitServer: (name, payload) => sent.push({ name, payload }) },
    castSpell: (spell) => { cast.push(spell); return true; },
});
assert.deepStrictEqual(speech.applyPolicy(false, ["Spell_Lumos"]), [], "off: nothing is heard");
assert.deepStrictEqual(lists.splice(0), [], "a client that never listened has nothing to stop");
assert.deepStrictEqual(speech.applyPolicy(true, ["Spell_Lumos", "Spell_Expulso", "Spell_Protego"]), ["Expulso", "Lumos"]);
assert.deepStrictEqual(lists.splice(0), [["Expulso", "Lumos"]]);
speech.applyPolicy(true, ["Spell_Expulso", "Spell_Lumos"]);
assert.deepStrictEqual(lists.splice(0), [], "the same list is not sent again");
assert.strictEqual(speech.heard({ id: "Accio" }), false, "a spell the policy keeps locked is not forwarded");
assert.strictEqual(speech.heard({ id: "Lumos" }), true);
assert.deepStrictEqual(sent.splice(0).map((event) => [event.name, JSON.parse(String(event.payload))]), [["hmp-spells:incantation", { id: "Lumos" }]]);
assert.strictEqual(speech.cast(JSON.stringify({ id: "Lumos" })), true);
assert.strictEqual(speech.cast(JSON.stringify({ id: "bad id" })), false);
assert.deepStrictEqual(cast, ["Lumos"]);
assert.deepStrictEqual(speech.status(), { supported: true, available: true, listening: ["Expulso", "Lumos"] });
speech.applyPolicy(true, []);
assert.deepStrictEqual(lists.splice(0), [[]], "revoking every spell stops listening");
speech.applyPolicy(true, ["Spell_Lumos"]);
speech.stop();
assert.deepStrictEqual(lists.splice(0), [["Lumos"], []], "stopping ends the list");
assert.strictEqual(speech.heard({ id: "Lumos" }), false);
// A host that refuses the list leaves nothing heard.
const refusing = createSpeechClient({
    speech: { ...host, listen: () => { throw new TypeError("unknown incantation"); } },
    events: { emitServer: () => assert.fail("nothing to forward") },
    castSpell: () => false,
    log: () => undefined,
});
assert.deepStrictEqual(refusing.applyPolicy(true, ["Spell_Lumos"]), []);
assert.strictEqual(refusing.heard({ id: "Lumos" }), false);
// HogwartsMP 1.15 has no Speech: the feature stays off without a throw.
const older = createSpeechClient({ speech: null, events: { emitServer: () => assert.fail("nothing to forward") }, castSpell: () => false });
assert.deepStrictEqual(older.applyPolicy(true, ["Spell_Lumos"]), []);
assert.deepStrictEqual(older.status(), { supported: false, available: false, listening: [] });

// castSpell finds the spell on the active set by its lock: a Bombarda slot answers Expulso.
const casts: number[] = [];
const client = createSpellClient({
    events: { emitServer() {} },
    spells: {
        setPolicy() {}, currentLoadout: () => 0, loadout: () => null, setLoadoutSlot: () => true,
        cast: (slot) => { casts.push(slot); return { accepted: true, slot, spellName: null, reason: null }; },
        castRecord: () => ({ accepted: false, slot: -1, spellName: null, reason: null }),
    },
});
const slots: HmpSpellLoadoutAssignments = [["native:Lumos", "native:Bombarda", null, null], ["native:Accio", null, null, null], [null, null, null, null], [null, null, null, null]];
client.apply({ characterId: 1, unlockSpells: ["Spell_Lumos", "Spell_Expulso", "Spell_Accio"], assignments: slots });
assert.strictEqual(client.castSpell("Expulso").accepted, true);
assert.strictEqual(client.castSpell("Lumos").slot, 0);
assert.deepStrictEqual(casts, [1, 0]);
assert.deepStrictEqual(client.castSpell("Accio"), { accepted: false, slot: -1, spellName: "Accio", reason: "spell 'Accio' is not on the active set" });
client.apply({ characterId: 1, unlockSpells: ["Spell_Lumos"], lockSpells: ["Spell_Expulso"], assignments: slots });
assert.strictEqual(client.castSpell("Expulso").accepted, false, "a revoked spell is on no slot");
client.stop();

console.log("hmp-spells speech tests passed");
