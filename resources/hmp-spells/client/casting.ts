import type { HmpSpellCastingState } from "../types";

// The host's casting and aim holds (ArcaneMP 1.16 or newer); an older host has neither, and the lock is server-side only.
interface CastingHolds {
    setCastingEnabled?(enabled: boolean): void;
    setAimEnabled?(enabled: boolean): void;
}

// The game's own failed cast (ArcaneMP 1.16 or newer).
interface Fizzle {
    fizzle?(): boolean;
}

interface CastingClientDependencies {
    player: CastingHolds | null;
    spells: Fizzle | null;
    log?(message: string): void;
}

function parse(raw: unknown): Record<string, unknown> {
    if (typeof raw === "string") {
        try { return JSON.parse(raw) as Record<string, unknown>; }
        catch (_) { return {}; }
    }
    return raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
}

// The server decides who may cast; this client only applies its word through the host's holds.
function createCastingClient(dependencies: CastingClientDependencies) {
    let state: HmpSpellCastingState = { casting: false, aim: false };
    let stopped = false;

    function hold(name: "setCastingEnabled" | "setAimEnabled", locked: boolean): boolean {
        const host = dependencies.player;
        if (!host || typeof host[name] !== "function") return false;
        try { host[name](!locked); return true; }
        catch (error) {
            dependencies.log?.(`[hmp-spells] ${name} failed: ${error instanceof Error ? error.message : String(error)}`);
            return false;
        }
    }

    function apply(raw: unknown): HmpSpellCastingState {
        if (stopped) return { ...state };
        const value = parse(raw);
        const next = { casting: value.casting === true, aim: value.casting === true && value.aim === true };
        if (next.casting !== state.casting) hold("setCastingEnabled", next.casting);
        if (next.aim !== state.aim) hold("setAimEnabled", next.aim);
        state = next;
        return { ...state };
    }

    function fizzle(): boolean {
        if (stopped || typeof dependencies.spells?.fizzle !== "function") return false;
        try { return dependencies.spells.fizzle() === true; }
        catch (_) { return false; }
    }

    // The host drops a stopping resource's holds too; giving them back first keeps a reload clean.
    function stop(): void {
        if (stopped) return;
        if (state.casting) hold("setCastingEnabled", false);
        if (state.aim) hold("setAimEnabled", false);
        state = { casting: false, aim: false };
        stopped = true;
    }

    return Object.freeze({
        apply, fizzle, stop,
        state: () => ({ ...state }),
        supported: () => typeof dependencies.player?.setCastingEnabled === "function",
    });
}

export = { createCastingClient };
