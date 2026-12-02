import assert = require("node:assert");
import { test } from "node:test";
import cosmeticsModule = require("../server/cosmetics");
import configModule = require("../server/config");
import type { HmpCoreCharacter, HmpCoreSession } from "../../hmp-core/types";
import type { CharacterConfig, Core, Player } from "../server/internal";

const { createCosmetics, normalizeCosmetic } = cosmeticsModule;
const { normalizeCosmeticSlots } = configModule;

const HAT = "/Game/Props/SM_Hat.SM_Hat";

interface TestPlayer extends Player {
    worn: Map<string, HogwartsMpCosmeticOptions>;
    calls: Array<[string, HogwartsMpCosmeticOptions | null]>;
}

function makeCharacter(id: number): HmpCoreCharacter {
    return { id, accountId: 10, slot: id, name: `Character ${id}`, status: "active", createdAt: "now", updatedAt: "now", deletedAt: null };
}

function setup(config: Partial<CharacterConfig> = {}, options: { olderHost?: boolean; failSave?: boolean } = {}) {
    const metadata = new Map<string, unknown>();
    const warnings: string[] = [];
    const player = {
        id: 7,
        nickname: "Poppy Sweeting",
        position: { x: 0, y: 0, z: 0 },
        worn: new Map<string, HogwartsMpCosmeticOptions>(),
        calls: [] as Array<[string, HogwartsMpCosmeticOptions | null]>,
        emit() {},
        teleport: () => 0,
    } as TestPlayer;
    if (!options.olderHost) {
        player.setCosmetic = function (this: TestPlayer, slot: string, cosmetic: HogwartsMpCosmeticOptions | null) {
            this.calls.push([slot, cosmetic]);
            const existing = [...this.worn.keys()].find((name) => name.toLowerCase() === slot.toLowerCase());
            if (existing) this.worn.delete(existing);
            if (cosmetic) {
                if (this.worn.size >= 8) throw new RangeError("ninth slot");
                this.worn.set(slot, cosmetic);
            }
        };
    }
    const character = makeCharacter(1);
    const session: HmpCoreSession<TestPlayer> = {
        player,
        playerId: player.id,
        account: { id: 10, displayName: "Poppy", createdAt: "now", lastSeenAt: "now" },
        principal: { provider: "test", subject: "poppy", trust: "verified" },
        character,
        connectedAt: "now",
    };
    const core = {
        sessions: { get: (candidate: TestPlayer) => candidate?.id === player.id ? session : null },
        characters: { active: () => session.character },
        metadata: {
            getCharacter: async (id: number, key: string) => metadata.get(`${id}:${key}`),
            async setCharacter(id: number, key: string, value: unknown) {
                if (options.failSave) throw new Error("database down");
                metadata.set(`${id}:${key}`, JSON.parse(JSON.stringify(value)));
                return value;
            },
            deleteCharacter: async (id: number, key: string) => metadata.delete(`${id}:${key}`),
        },
    } as unknown as Core;
    const cosmetics = createCosmetics({ core, logger: { warn: (message: unknown) => { warnings.push(String(message)); return true; } }, config });
    return { cosmetics, player, session, character, metadata, warnings };
}

test("checks a cosmetic the way the host does", () => {
    assert.deepStrictEqual(normalizeCosmetic("Ears", { gear: " Head_034_Basic ", hides: ["Hat", "hat"] }), { gear: "Head_034_Basic", hides: ["Hat"] });
    assert.deepStrictEqual(normalizeCosmetic("Hat", {
        meshes: [{ path: HAT, socket: "head", offset: { pitch: 720, x: -900, scale: { x: -200, y: 0 } }, materials: { 0: "/Game/M.M" } }],
    }), { meshes: [{ path: HAT, socket: "head", offset: { pitch: 360, x: -500, scale: { x: -100, y: 0.01 } }, materials: { 0: "/Game/M.M" } }] });
    assert.throws(() => normalizeCosmetic("Hat", { gear: "A", meshes: [] }), TypeError);
    assert.throws(() => normalizeCosmetic("Hat", {}), TypeError);
    assert.throws(() => normalizeCosmetic("Hat", { gear: "" }), RangeError);
    assert.throws(() => normalizeCosmetic("Hat", { gear: "Bad\"Id" }), RangeError);
    assert.throws(() => normalizeCosmetic("Hat", { meshes: [] }), RangeError);
    assert.throws(() => normalizeCosmetic("Hat", { meshes: Array(5).fill({ path: HAT }) }), RangeError);
    assert.throws(() => normalizeCosmetic("Hat", { meshes: [{ path: "Game/NoRoot" }] }), RangeError);
    assert.throws(() => normalizeCosmetic("Hat", { meshes: [{ path: "/Game/../Escape" }] }), RangeError);
    assert.throws(() => normalizeCosmetic("Hat", { meshes: [{ path: HAT, socket: "" }] }), RangeError);
    assert.throws(() => normalizeCosmetic("Hat", { meshes: [{ path: HAT, materials: { 64: "/Game/M.M" } }] }), Error);
    assert.throws(() => normalizeCosmetic("Hat", { meshes: [{ path: HAT, materials: { 0: "/A.A", 1: "/A.A", 2: "/A.A", 3: "/A.A", 4: "/A.A" } }] }), Error);
    assert.throws(() => normalizeCosmetic("Hat", { gear: "A", hides: ["hat"] }), RangeError);
    assert.throws(() => normalizeCosmetic("Hat", { gear: "A", hides: ["Outfit"] }), RangeError);
    assert.throws(() => normalizeCosmetic("Hat", { gear: "A", hides: ["A", "B", "C", "D", "E", "F", "G", "H", "I"] }), RangeError);
});

test("wears, saves and empties a cosmetic on the active character", async () => {
    const { cosmetics, player, character, metadata } = setup();
    assert.strictEqual(await cosmetics.set(player, "Hat", { meshes: [{ path: HAT }] }), true);
    assert.strictEqual(await cosmetics.set(player, "Ears", { gear: "Head_034_Basic" }), true);
    assert.deepStrictEqual([...player.worn.keys()], ["Hat", "Ears"]);
    assert.deepStrictEqual(metadata.get(`${character.id}:cosmetics`), { Hat: { meshes: [{ path: HAT }] }, Ears: { gear: "Head_034_Basic" } });
    assert.deepStrictEqual(Object.keys(await cosmetics.get(player)), ["Hat", "Ears"]);

    // Slot names match without regard to case, as on the host.
    assert.strictEqual(await cosmetics.set(player, "HAT", { gear: "Head_001" }), true);
    assert.deepStrictEqual(Object.keys(await cosmetics.get(player)), ["Ears", "HAT"]);
    assert.strictEqual(await cosmetics.set(player, "hat", null), true);
    assert.deepStrictEqual(Object.keys(await cosmetics.get(player)), ["Ears"]);

    assert.strictEqual(await cosmetics.clear(player), true);
    assert.strictEqual(player.worn.size, 0);
    assert.strictEqual(metadata.has(`${character.id}:cosmetics`), false);
    assert.strictEqual(await cosmetics.clear(player), false);
});

test("refuses gear slots, bad names, a ninth slot and slots outside the allowlist", async () => {
    const { cosmetics, player } = setup({ cosmeticSlots: ["Hat"] });
    await assert.rejects(() => cosmetics.set(player, "Outfit", { gear: "A" }), RangeError);
    await assert.rejects(() => cosmetics.set(player, "1Hat", { gear: "A" }), RangeError);
    await assert.rejects(() => cosmetics.set(player, 3 as unknown as string, { gear: "A" }), TypeError);
    await assert.rejects(() => cosmetics.set(player, "Ears", { gear: "A" }), /not one of this server's cosmetic slots/);
    assert.strictEqual(await cosmetics.set(player, "hat", { gear: "A" }), true);

    const open = setup();
    for (let index = 0; index < 8; index++) await open.cosmetics.set(open.player, `Slot${index}`, { gear: "A" });
    await assert.rejects(() => open.cosmetics.set(open.player, "Slot8", { gear: "A" }), /at most 8/);
    assert.strictEqual(open.player.worn.size, 8);
});

test("takes the cosmetic back off when the character cannot be saved", async () => {
    const { cosmetics, player } = setup({}, { failSave: true });
    await assert.rejects(() => cosmetics.set(player, "Hat", { gear: "A" }), /database down/);
    assert.strictEqual(player.worn.size, 0);
});

test("refuses without an active character", async () => {
    const { cosmetics, player, session } = setup();
    session.character = null;
    await assert.rejects(() => cosmetics.set(player, "Hat", { gear: "A" }), /no active character/);
});

test("restores a character's cosmetics on load and takes them off on unload", async () => {
    const { cosmetics, player, session, character, metadata, warnings } = setup();
    metadata.set(`${character.id}:cosmetics`, {
        Hat: { meshes: [{ path: HAT }] },
        Outfit: { gear: "A" },
        Ears: { gear: "Head_034_Basic" },
    });
    assert.strictEqual(await cosmetics.apply({ session, character }), 2);
    assert.deepStrictEqual([...player.worn.keys()], ["Hat", "Ears"]);
    assert.strictEqual(warnings.length, 1);

    // A slot another resource filled is not this resource's to take off.
    player.setCosmetic?.("Wings", { gear: "B" });
    cosmetics.release(player);
    assert.deepStrictEqual([...player.worn.keys()], ["Wings"]);

    // The next character starts from its own set.
    const other = makeCharacter(2);
    metadata.set(`${other.id}:cosmetics`, { Ears: { gear: "Head_001" } });
    await cosmetics.apply({ session, character });
    await cosmetics.apply({ session, character: other });
    assert.deepStrictEqual([...player.worn.keys()], ["Wings", "Ears"]);
    assert.deepStrictEqual(player.worn.get("Ears"), { gear: "Head_001" });
});

test("switches off on an older host and when disabled", async () => {
    for (const [config, host] of [[{}, { olderHost: true }], [{ cosmetics: false }, {}]] as const) {
        const { cosmetics, player, session, character, metadata } = setup(config, host);
        metadata.set(`${character.id}:cosmetics`, { Hat: { gear: "A" } });
        assert.strictEqual(cosmetics.supported(player), false);
        assert.strictEqual(await cosmetics.set(player, "Ears", { gear: "B" }), false);
        assert.strictEqual(await cosmetics.clear(player), false);
        assert.strictEqual(await cosmetics.apply({ session, character }), 0);
        assert.deepStrictEqual(metadata.get(`${character.id}:cosmetics`), { Hat: { gear: "A" } });
        assert.deepStrictEqual(player.calls, []);
        // Invalid input is still refused, so a caller finds its mistake on any host.
        await assert.rejects(() => cosmetics.set(player, "Outfit", { gear: "A" }), RangeError);
    }
});

test("keeps only valid, distinct cosmetic slot names from the config", () => {
    assert.deepStrictEqual(normalizeCosmeticSlots([" Hat ", "hat", "Outfit", "9", 4, "Ears"]), ["Hat", "Ears"]);
    assert.deepStrictEqual(normalizeCosmeticSlots("Hat"), []);
});
