import assert = require("node:assert");
import { test } from "node:test";
import propsModule = require("../server/props");
import type { Player } from "../server/internal";

const { createProps, propKey } = propsModule;

const LANTERN = "/Game/Props/SM_Lantern.SM_Lantern";
const ROD = "/Game/Props/SM_Rod.SM_Rod";

interface TestPlayer extends Player {
    held: Map<string, HogwartsMpHeldProp>;
    calls: unknown[][];
}

function makePlayer(host: "current" | "older" | "none" = "current"): TestPlayer {
    const player = {
        id: 7,
        nickname: "Poppy Sweeting",
        position: { x: 0, y: 0, z: 0 },
        held: new Map<string, HogwartsMpHeldProp>(),
        calls: [] as unknown[][],
        emit() {},
        teleport: () => 0,
    } as TestPlayer;
    if (host === "none") return player;
    player.equipProp = function (this: TestPlayer, path: string, options: HogwartsMpPropOptions = {}) {
        this.calls.push(["equip", path, options]);
        const key = host === "current" ? options.key || "" : "";
        if (!this.held.has(key) && this.held.size >= 6) return;
        this.held.set(key, {
            key, path, socket: options.socket || "WandSocket",
            offset: { pitch: 0, yaw: 0, roll: 0, x: 0, y: 0, z: 0, scale: 1 },
            materials: options.materials || {},
        });
    };
    player.clearProp = function (this: TestPlayer, key?: string) {
        this.calls.push(["clear", ...(key === undefined ? [] : [key])]);
        this.held.delete(host === "current" ? key || "" : "");
    };
    if (host === "current") player.getProps = function (this: TestPlayer) { return [...this.held.values()]; };
    return player;
}

test("checks a prop key the way the host does", () => {
    assert.strictEqual(propKey(undefined), "");
    assert.strictEqual(propKey("my-resource:lantern"), "my-resource:lantern");
    assert.throws(() => propKey(3), TypeError);
    assert.throws(() => propKey("k".repeat(33)), RangeError);
    assert.throws(() => propKey("a\nb"), RangeError);
});

test("holds keyed props side by side and clears only the named one", () => {
    const props = createProps();
    const player = makePlayer();
    assert.strictEqual(props.keyed(player), true);
    assert.strictEqual(props.equip(player, LANTERN, {
        key: "lights:lantern", socket: "SKT_LeftHandSocket",
        offset: { z: 4, scale: { x: 1, y: 1, z: 1.2 } }, materials: { 0: "/Game/M.M" },
    }), true);
    assert.strictEqual(props.equip(player, ROD, { key: "fishing:rod", socket: "SKT_RightHandSocket" }), true);
    assert.deepStrictEqual(player.calls[0], ["equip", LANTERN, {
        key: "lights:lantern", socket: "SKT_LeftHandSocket",
        offset: { z: 4, scale: { x: 1, y: 1, z: 1.2 } }, materials: { 0: "/Game/M.M" },
    }]);
    assert.deepStrictEqual(props.list(player).map((prop) => prop.key), ["lights:lantern", "fishing:rod"]);

    assert.strictEqual(props.clear(player, "fishing:rod"), true);
    assert.deepStrictEqual(props.list(player).map((prop) => prop.key), ["lights:lantern"]);
    assert.deepStrictEqual(player.calls.at(-1), ["clear", "fishing:rod"]);
});

test("keeps the keyless prop as the default for callers without a key", () => {
    const props = createProps();
    const player = makePlayer();
    assert.strictEqual(props.equip(player, LANTERN, { key: "lights:lantern" }), true);
    assert.strictEqual(props.equip(player, ROD), true);
    assert.strictEqual(props.equip(player, LANTERN, { socket: "SKT_RightHandSocket" }), true);
    assert.deepStrictEqual(player.calls[1], ["equip", ROD, {}]);
    assert.deepStrictEqual(props.list(player).map((prop) => [prop.key, prop.path]), [["lights:lantern", LANTERN], ["", LANTERN]]);
    assert.strictEqual(props.clear(player), true);
    assert.deepStrictEqual(player.calls.at(-1), ["clear"]);
    assert.deepStrictEqual(props.list(player).map((prop) => prop.key), ["lights:lantern"]);
});

test("refuses a seventh prop and input the host would refuse", () => {
    const props = createProps();
    const player = makePlayer();
    for (let index = 0; index < 5; index++) assert.strictEqual(props.equip(player, LANTERN, { key: `k${index}` }), true);
    assert.strictEqual(props.equip(player, LANTERN), true);
    assert.strictEqual(props.equip(player, LANTERN, { key: "k6" }), false);
    // Replacing a held key is no new slot.
    assert.strictEqual(props.equip(player, ROD, { key: "k0" }), true);
    assert.strictEqual(player.held.size, 6);

    assert.throws(() => props.equip(player, "Game/NoRoot"), RangeError);
    assert.throws(() => props.equip(player, LANTERN, { socket: "" }), RangeError);
    assert.throws(() => props.equip(player, LANTERN, { key: "k".repeat(33) }), RangeError);
    assert.throws(() => props.equip(player, LANTERN, { materials: { 64: "/Game/M.M" } }), Error);
    assert.throws(() => props.equip(player, LANTERN, "WandSocket" as unknown as HogwartsMpPropOptions), TypeError);
});

test("takes off the props it held as the character unloads", () => {
    const props = createProps();
    const player = makePlayer();
    props.equip(player, LANTERN, { key: "lights:lantern" });
    props.equip(player, ROD);
    // A prop another resource equipped directly is not this API's to take off.
    player.equipProp?.(ROD, { key: "direct" });
    props.release(player);
    assert.deepStrictEqual(props.list(player).map((prop) => prop.key), ["direct"]);
});

test("keeps only the keyless prop on an older host", () => {
    const props = createProps();
    const player = makePlayer("older");
    assert.strictEqual(props.keyed(player), false);
    assert.strictEqual(props.equip(player, LANTERN, { key: "lights:lantern" }), false);
    assert.strictEqual(props.clear(player, "lights:lantern"), false);
    assert.strictEqual(props.equip(player, LANTERN, {
        socket: "SKT_LeftHandSocket", offset: { z: 4, scale: { x: 2 } }, materials: { 0: "/Game/M.M" },
    }), true);
    assert.strictEqual(props.equip(player, ROD, { offset: { scale: 2 } }), true);
    assert.deepStrictEqual(player.calls, [
        ["equip", LANTERN, { socket: "SKT_LeftHandSocket", offset: { z: 4 } }],
        ["equip", ROD, { offset: { scale: 2 } }],
    ]);
    assert.deepStrictEqual(props.list(player), []);
    assert.strictEqual(props.clear(player), true);
    assert.deepStrictEqual(player.calls.at(-1), ["clear"]);

    const bare = makePlayer("none");
    assert.strictEqual(props.equip(bare, LANTERN), false);
    assert.strictEqual(props.clear(bare), false);
});

test("turns keys off in config and leaves the keyless prop whole", () => {
    const props = createProps({ config: { keyedProps: false } });
    const player = makePlayer();
    assert.strictEqual(props.keyed(player), false);
    assert.strictEqual(props.equip(player, LANTERN, { key: "lights:lantern" }), false);
    assert.strictEqual(props.equip(player, LANTERN, { materials: { 0: "/Game/M.M" } }), true);
    assert.deepStrictEqual(player.calls, [["equip", LANTERN, { materials: { 0: "/Game/M.M" } }]]);
});
