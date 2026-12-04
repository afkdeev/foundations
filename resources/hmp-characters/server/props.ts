import type { PropFlowOptions, Player } from "./internal";
import cosmeticsModule = require("./cosmetics");

const { assetPath, normalizeMaterials, normalizeOffset } = cosmeticsModule;

/** The host holds 6 props on a body, the keyless one included. */
const MAX_PROPS = 6;
const MAX_KEY = 32;

function isObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** A prop key as the host takes one: a string of at most 32 characters, "" for the keyless prop. */
function propKey(value: unknown): string {
    if (value === undefined || value === null) return "";
    if (typeof value !== "string") throw new TypeError("prop key must be a string");
    if (value.length > MAX_KEY) throw new RangeError(`prop key must be at most ${MAX_KEY} characters`);
    if (/[\u0000-\u001f\u007f]/.test(value)) throw new RangeError("prop key must not hold control characters");
    return value;
}

function createProps(options: PropFlowOptions = {}) {
    const keyedOn = options.config?.keyedProps !== false;
    // The keys each player holds a prop under through this API.
    const held = new Map<number, Set<string>>();

    const playerId = (player: Player) => Number(player?.id);

    function track(player: Player, key: string, holding: boolean): void {
        const id = playerId(player);
        const keys = held.get(id) || new Set<string>();
        if (holding) keys.add(key);
        else keys.delete(key);
        if (keys.size) held.set(id, keys);
        else held.delete(id);
    }

    /** Whether this player's host holds props under keys (ArcaneMP 1.16 or newer) and keyed props are on. */
    function keyed(player: Player): boolean {
        return keyedOn && typeof player?.equipProp === "function" && typeof player.getProps === "function";
    }

    function list(player: Player): HogwartsMpHeldProp[] {
        if (typeof player?.getProps !== "function") return [];
        try { return player.getProps(); }
        catch (_) { return []; }
    }

    /**
     * Holds a mesh on the body. Without a key it replaces the keyless prop, as `equipProp` always has; under
     * a key it replaces only what that key held. False when the host cannot hold it.
     */
    function equip(player: Player, rawPath: unknown, rawOptions: unknown = {}): boolean {
        if (rawOptions !== undefined && rawOptions !== null && !isObject(rawOptions)) throw new TypeError("prop options must be an object");
        const raw = (rawOptions || {}) as Record<string, unknown>;
        const path = assetPath(rawPath, "prop path");
        const key = propKey(raw.key);
        let socket: string | undefined;
        if (raw.socket !== undefined) {
            socket = typeof raw.socket === "string" ? raw.socket.trim() : "";
            if (!socket || socket.length > 64 || /[\u0000-\u001f\u007f]/.test(socket)) throw new RangeError("prop socket must be 1-64 characters");
        }
        const offset = normalizeOffset(raw.offset);
        const materials = normalizeMaterials(raw.materials);
        if (typeof player?.equipProp !== "function") return false;

        if (key && !keyed(player)) return false;
        if (typeof player.getProps !== "function") {
            // An older host holds one prop, with one scale and the mesh's own materials.
            const plain: HogwartsMpPropOptions = {};
            if (socket) plain.socket = socket;
            if (offset) {
                const { scale, ...rest } = offset;
                plain.offset = typeof scale === "number" ? { ...rest, scale } : rest;
            }
            player.equipProp(path, plain);
            track(player, key, true);
            return true;
        }

        const keys = new Set(list(player).map((prop) => prop.key));
        for (const tracked of held.get(playerId(player)) || []) keys.add(tracked);
        if (!keys.has(key) && keys.size >= MAX_PROPS) return false;
        const options: HogwartsMpPropOptions = {};
        if (key) options.key = key;
        if (socket) options.socket = socket;
        if (offset) options.offset = offset;
        if (materials) options.materials = materials;
        player.equipProp(path, options);
        track(player, key, true);
        return true;
    }

    /** Takes off the prop held under that key, or the keyless prop; other keys stay. */
    function clear(player: Player, rawKey?: unknown): boolean {
        const key = propKey(rawKey);
        if (typeof player?.clearProp !== "function") return false;
        if (key && !keyed(player)) return false;
        if (key) player.clearProp(key);
        else player.clearProp();
        track(player, key, false);
        return true;
    }

    /** Takes off every prop held through this API, as a character unloads. */
    function release(player: Player): void {
        const keys = held.get(playerId(player));
        held.delete(playerId(player));
        if (!keys || typeof player?.clearProp !== "function") return;
        for (const key of keys) {
            try {
                if (key) player.clearProp(key);
                else player.clearProp();
            } catch (_) { /* the player may be leaving */ }
        }
    }

    function forget(player: Player): void {
        held.delete(playerId(player));
    }

    return Object.freeze({ keyed, equip, clear, list, release, forget });
}

export = { MAX_PROPS, createProps, propKey };
// TypeScript source.
