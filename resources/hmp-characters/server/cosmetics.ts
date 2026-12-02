import type { CharacterEventPayload, CosmeticFlowOptions, Player } from "./internal";

type Cosmetic = HogwartsMpCosmeticOptions;
type CosmeticSet = Record<string, Cosmetic>;

const COSMETICS_KEY = "cosmetics";
/** The host holds at most 8 filled slots, each with 1-4 meshes, 8 hides and 4 materials a mesh. */
const MAX_SLOTS = 8;
const MAX_MESHES = 4;
const MAX_HIDES = 8;
const MAX_MATERIALS = 4;
const SLOT = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
// The game's own gear slots are worn gear, never cosmetic slots.
const GEAR_SLOTS: ReadonlySet<string> = new Set(["head", "face", "neck", "hand", "back", "outfit"]);
const GEAR_ID_REFUSED = /["'`\u0000-\u001f\u007f]/;

function isObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** A cosmetic slot name the host takes: 1-32 letters, digits and underscores from a letter, never a gear slot. */
function slotName(value: unknown): string {
    if (typeof value !== "string") throw new TypeError("cosmetic slot must be a string");
    const name = value.trim();
    if (!SLOT.test(name)) throw new RangeError(`'${name}' is not a cosmetic slot name: use 1-32 letters, digits and underscores, starting with a letter`);
    if (GEAR_SLOTS.has(name.toLowerCase())) throw new RangeError(`'${name}' is a gear slot, not a cosmetic slot`);
    return name;
}

function isSlotName(value: unknown): boolean {
    try { slotName(value); return true; }
    catch (_) { return false; }
}

function assetPath(value: unknown, field: string): string {
    const path = typeof value === "string" ? value.trim() : "";
    if (!path.startsWith("/") || path.length > 256 || path.includes("..")) throw new RangeError(`cosmetic ${field} must be an asset path`);
    return path;
}

function clamp(value: unknown, limit: number): number | undefined {
    const number = Number(value);
    if (value === undefined || value === null || !Number.isFinite(number)) return undefined;
    return Math.min(limit, Math.max(-limit, number));
}

/** A scale the host holds to 0.01-100 in size, where a negative axis mirrors. */
function scaleAxis(value: unknown): number | undefined {
    const number = Number(value);
    if (value === undefined || value === null || !Number.isFinite(number)) return undefined;
    const size = Math.min(100, Math.max(0.01, Math.abs(number)));
    return number < 0 ? -size : size;
}

function normalizeOffset(raw: unknown): HogwartsMpPropOffset | undefined {
    if (raw === undefined || raw === null) return undefined;
    if (!isObject(raw)) throw new TypeError("cosmetic mesh offset must be an object");
    const offset: HogwartsMpPropOffset = {};
    for (const axis of ["pitch", "yaw", "roll"] as const) {
        const value = clamp(raw[axis], 360);
        if (value !== undefined) offset[axis] = value;
    }
    for (const axis of ["x", "y", "z"] as const) {
        const value = clamp(raw[axis], 500);
        if (value !== undefined) offset[axis] = value;
    }
    if (isObject(raw.scale)) {
        const scale: Partial<HogwartsMpVector3> = {};
        for (const axis of ["x", "y", "z"] as const) {
            const value = scaleAxis(raw.scale[axis]);
            if (value !== undefined) scale[axis] = value;
        }
        offset.scale = scale;
    } else {
        const scale = scaleAxis(raw.scale);
        if (scale !== undefined) offset.scale = scale;
    }
    return Object.keys(offset).length ? offset : undefined;
}

function normalizeMaterials(raw: unknown): Record<number, string> | undefined {
    if (raw === undefined || raw === null) return undefined;
    if (!isObject(raw)) throw new Error("cosmetic mesh materials must be an object of slot index to material path");
    const entries = Object.entries(raw);
    if (entries.length > MAX_MATERIALS) throw new Error(`a cosmetic mesh takes at most ${MAX_MATERIALS} materials`);
    const materials: Record<number, string> = {};
    for (const [index, path] of entries) {
        const slot = Number(index);
        if (!Number.isInteger(slot) || slot < 0 || slot > 63 || String(slot) !== index) throw new Error(`cosmetic material slot '${index}' must be 0-63`);
        materials[slot] = assetPath(path, "material");
    }
    return entries.length ? materials : undefined;
}

function normalizeMesh(raw: unknown): HogwartsMpCosmeticMesh {
    if (!isObject(raw) || typeof raw.path !== "string") throw new TypeError("a cosmetic mesh must be an object with a string path");
    const mesh: HogwartsMpCosmeticMesh = { path: assetPath(raw.path, "mesh path") };
    if (raw.socket !== undefined) {
        const socket = typeof raw.socket === "string" ? raw.socket.trim() : "";
        if (!socket || socket.length > 64 || /[\u0000-\u001f\u007f]/.test(socket)) throw new RangeError("a cosmetic mesh socket must be 1-64 characters");
        mesh.socket = socket;
    }
    const offset = normalizeOffset(raw.offset);
    if (offset) mesh.offset = offset;
    const materials = normalizeMaterials(raw.materials);
    if (materials) mesh.materials = materials;
    return mesh;
}

function normalizeHides(slot: string, raw: unknown): string[] | undefined {
    if (raw === undefined || raw === null) return undefined;
    if (!Array.isArray(raw)) throw new TypeError("cosmetic hides must be an array of slot names");
    const hides: string[] = [];
    const seen = new Set<string>();
    for (const entry of raw) {
        const name = slotName(entry);
        if (name.toLowerCase() === slot.toLowerCase()) throw new RangeError(`cosmetic slot '${slot}' cannot hide itself`);
        if (seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        hides.push(name);
    }
    if (hides.length > MAX_HIDES) throw new RangeError(`a cosmetic hides at most ${MAX_HIDES} slots`);
    return hides.length ? hides : undefined;
}

/** The checked copy of what `player.setCosmetic` takes, refused the way the host refuses it. */
function normalizeCosmetic(slot: string, raw: unknown): Cosmetic {
    if (!isObject(raw)) throw new TypeError("a cosmetic is { gear } or { meshes }");
    const hasGear = raw.gear !== undefined;
    const hasMeshes = raw.meshes !== undefined;
    if (hasGear === hasMeshes) throw new TypeError("a cosmetic is { gear } or { meshes }");
    const hides = normalizeHides(slot, raw.hides);
    if (hasGear) {
        if (typeof raw.gear !== "string") throw new TypeError("cosmetic gear must be a GearID string");
        const gear = raw.gear.trim();
        if (!gear || gear.length > 96 || GEAR_ID_REFUSED.test(gear)) throw new RangeError("cosmetic gear must be a GearID of 1-96 characters without quotes");
        return hides ? { gear, hides } : { gear };
    }
    if (!Array.isArray(raw.meshes)) throw new TypeError("cosmetic meshes must be an array");
    if (raw.meshes.length < 1 || raw.meshes.length > MAX_MESHES) throw new RangeError(`a cosmetic holds 1-${MAX_MESHES} meshes`);
    const meshes = raw.meshes.map(normalizeMesh);
    return hides ? { meshes, hides } : { meshes };
}

function findSlot(set: CosmeticSet, slot: string): string | undefined {
    const wanted = slot.toLowerCase();
    return Object.keys(set).find((name) => name.toLowerCase() === wanted);
}

function createCosmetics(options: CosmeticFlowOptions) {
    const core = options.core;
    const logger = options.logger || console;
    const config = options.config || {};
    const enabled = config.cosmetics !== false;
    const allowed = new Set((Array.isArray(config.cosmeticSlots) ? config.cosmeticSlots : []).map((slot) => String(slot).toLowerCase()));
    // The slots this resource filled on each player's body: name by lower-cased name.
    const worn = new Map<number, Map<string, string>>();
    // One change at a time per character, so two callers never write over each other's set.
    const queues = new Map<number, Promise<unknown>>();
    const warned = new Set<number>();

    const playerId = (player: Player) => Number(player?.id);

    function warn(message: string): void {
        if (logger && typeof logger.warn === "function") logger.warn(message);
    }

    function supported(player: Player): boolean {
        return enabled && typeof player?.setCosmetic === "function";
    }

    function track(player: Player, slot: string, filled: boolean): void {
        const id = playerId(player);
        const slots = worn.get(id) || new Map<string, string>();
        if (filled) slots.set(slot.toLowerCase(), slot);
        else slots.delete(slot.toLowerCase());
        if (slots.size) worn.set(id, slots);
        else worn.delete(id);
    }

    function serial<T>(characterId: number, task: () => Promise<T>): Promise<T> {
        const previous = queues.get(characterId) || Promise.resolve();
        const run = previous.then(task, task);
        const settled = run.then(() => undefined, () => undefined);
        queues.set(characterId, settled);
        settled.then(() => { if (queues.get(characterId) === settled) queues.delete(characterId); });
        return run;
    }

    function activeCharacterId(player: Player): number {
        const session = core.sessions.get(player);
        const character = session?.character || core.characters.active(player);
        if (!session || !character) throw new Error("That player has no active character.");
        return character.id;
    }

    function checkAllowed(slot: string): void {
        if (allowed.size && !allowed.has(slot.toLowerCase())) throw new RangeError(`'${slot}' is not one of this server's cosmetic slots`);
    }

    /** The character's saved set, each slot checked again; a slot that no longer passes is left out. */
    async function stored(characterId: number): Promise<CosmeticSet> {
        let raw = await core.metadata.getCharacter(characterId, COSMETICS_KEY);
        if (typeof raw === "string") {
            try { raw = JSON.parse(raw); }
            catch (_) { raw = null; }
        }
        const set: CosmeticSet = {};
        if (!isObject(raw)) return set;
        for (const [slot, value] of Object.entries(raw)) {
            if (Object.keys(set).length >= MAX_SLOTS) break;
            try {
                const name = slotName(slot);
                if (findSlot(set, name)) continue;
                set[name] = normalizeCosmetic(name, value);
            } catch (error) {
                if (!warned.has(characterId)) {
                    warned.add(characterId);
                    warn(`Character ${characterId} has a saved cosmetic '${slot}' that no longer passes: ${error instanceof Error ? error.message : String(error)}`);
                }
            }
        }
        return set;
    }

    async function save(characterId: number, set: CosmeticSet): Promise<void> {
        if (Object.keys(set).length) await core.metadata.setCharacter(characterId, COSMETICS_KEY, set);
        else await core.metadata.deleteCharacter(characterId, COSMETICS_KEY);
    }

    async function get(player: Player): Promise<CosmeticSet> {
        return stored(activeCharacterId(player));
    }

    /** Wears a cosmetic in a slot on the active character and saves it with them; null empties the slot. */
    async function set(player: Player, rawSlot: unknown, rawCosmetic: unknown): Promise<boolean> {
        const slot = slotName(rawSlot);
        checkAllowed(slot);
        const cosmetic = rawCosmetic === null ? null : normalizeCosmetic(slot, rawCosmetic);
        const characterId = activeCharacterId(player);
        if (!supported(player)) return false;
        return serial(characterId, async () => {
            const current = await stored(characterId);
            const existing = findSlot(current, slot);
            const previous = existing ? current[existing] : null;
            const next: CosmeticSet = { ...current };
            if (existing) delete next[existing];
            if (cosmetic) next[slot] = cosmetic;
            if (Object.keys(next).length > MAX_SLOTS) throw new RangeError(`a character wears at most ${MAX_SLOTS} cosmetic slots`);
            player.setCosmetic?.(slot, cosmetic);
            track(player, slot, Boolean(cosmetic));
            try { await save(characterId, next); }
            catch (error) {
                try {
                    player.setCosmetic?.(existing || slot, previous);
                    track(player, existing || slot, Boolean(previous));
                } catch (_) { /* keep the save error */ }
                throw error;
            }
            return true;
        });
    }

    /** Empties every saved cosmetic slot of the active character. */
    async function clear(player: Player): Promise<boolean> {
        const characterId = activeCharacterId(player);
        if (!supported(player)) return false;
        return serial(characterId, async () => {
            const current = await stored(characterId);
            for (const slot of Object.keys(current)) {
                try { player.setCosmetic?.(slot, null); }
                catch (_) { /* a slot the body already dropped */ }
                track(player, slot, false);
            }
            await core.metadata.deleteCharacter(characterId, COSMETICS_KEY);
            return Object.keys(current).length > 0;
        });
    }

    /** Takes off the slots this resource filled, as a character unloads. */
    function release(player: Player): void {
        const slots = worn.get(playerId(player));
        worn.delete(playerId(player));
        if (!slots || typeof player?.setCosmetic !== "function") return;
        for (const slot of slots.values()) {
            try { player.setCosmetic(slot, null); }
            catch (_) { /* the player may be leaving */ }
        }
    }

    /** Wears the loading character's saved cosmetics. Returns how many slots were filled. */
    async function apply(payload: CharacterEventPayload): Promise<number> {
        const player = payload?.session?.player;
        const character = payload?.character;
        if (!player || !character) return 0;
        release(player);
        if (!supported(player)) return 0;
        const set = await stored(character.id);
        let filled = 0;
        for (const [slot, cosmetic] of Object.entries(set)) {
            if (allowed.size && !allowed.has(slot.toLowerCase())) continue;
            try {
                player.setCosmetic?.(slot, cosmetic);
                track(player, slot, true);
                filled++;
            } catch (error) {
                warn(`Could not wear cosmetic '${slot}' on character ${character.id}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
        return filled;
    }

    function forget(player: Player): void {
        worn.delete(playerId(player));
    }

    return Object.freeze({ get, set, clear, apply, release, forget, supported });
}

export = { COSMETICS_KEY, assetPath, createCosmetics, isSlotName, normalizeCosmetic, normalizeMaterials, normalizeOffset };
// TypeScript source.
