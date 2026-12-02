import type { HmpLibServer } from "../../hmp-lib/types";
import type { HmpNpcCatalogEntry } from "../types";
import type { NpcsConfig } from "./internal";

/** A mod's own Blueprint enemy class, rooted at its plugin rather than the game's /Game: /MyMod/Enemies/BP_Ghoul.BP_Ghoul_C. */
const MODDED_CLASS_PATH = /^\/(?!(?:Game|Script|Engine)\/)[A-Za-z0-9_]+(?:\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*\/([A-Za-z0-9_]+)\.\1_C$/;
const MAXIMUM_MODDED_ENEMIES = 128;

function limit(value: unknown, label: string): number {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 10_000) {
        throw new TypeError(`${label} must be an integer from 1 to 10000`);
    }
    return parsed;
}

function moddedEnemies(value: unknown): HmpNpcCatalogEntry[] {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw new TypeError("hmp-npcs moddedEnemies must be an array");
    if (value.length > MAXIMUM_MODDED_ENEMIES) throw new TypeError(`hmp-npcs moddedEnemies may list at most ${MAXIMUM_MODDED_ENEMIES} enemies`);
    const seen = new Set<string>();
    return value.map((raw: unknown, index) => {
        const label = `hmp-npcs moddedEnemies[${index}]`;
        const entry = typeof raw === "string" ? { id: raw } : raw;
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new TypeError(`${label} must be a class path or { id, label }`);
        const { id, label: name } = entry as Record<string, unknown>;
        if (typeof id !== "string" || id.length > 256 || !MODDED_CLASS_PATH.test(id)) {
            throw new TypeError(`${label}.id must be a mod's Blueprint class path, such as /MyMod/Enemies/BP_Ghoul.BP_Ghoul_C`);
        }
        if (seen.has(id)) throw new TypeError(`${label}.id '${id}' is listed twice`);
        seen.add(id);
        if (name !== undefined && (typeof name !== "string" || !name.trim() || name.length > 64 || /[\u0000-\u001f\u007f]/.test(name))) {
            throw new TypeError(`${label}.label must be a non-empty string up to 64 characters`);
        }
        // Left out, the label is the class's asset name: BP_Ghoul for /MyMod/Enemies/BP_Ghoul.BP_Ghoul_C.
        return { id, label: typeof name === "string" ? name.trim() : id.slice(id.lastIndexOf(".") + 1, -2) };
    });
}

export function normalizeConfig(raw: unknown): NpcsConfig {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("hmp-npcs configuration must be an object");
    const value = raw as Record<string, unknown>;
    const maximumManagedNpcs = limit(value.maximumManagedNpcs, "hmp-npcs maximumManagedNpcs");
    const maximumPerResource = limit(value.maximumPerResource, "hmp-npcs maximumPerResource");
    if (maximumPerResource > maximumManagedNpcs) {
        throw new TypeError("hmp-npcs maximumPerResource cannot exceed maximumManagedNpcs");
    }
    return { maximumManagedNpcs, maximumPerResource, moddedEnemies: moddedEnemies(value.moddedEnemies) };
}

export function loadConfig(Hmp: HmpLibServer, options: { env?: NodeJS.ProcessEnv; cwd?: string } = {}): NpcsConfig {
    const env = options.env || process.env;
    const defaults: NpcsConfig = { maximumManagedNpcs: 512, maximumPerResource: 256, moddedEnemies: [] };
    const loaded = Hmp.config.load<NpcsConfig & Record<string, unknown>>(env.HMP_NPCS_CONFIG || "data/hmp-npcs.json", {
        cwd: options.cwd || process.cwd(),
        defaults: defaults as NpcsConfig & Record<string, unknown>,
    });
    return normalizeConfig(loaded);
}
