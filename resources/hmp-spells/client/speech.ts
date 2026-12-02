import catalogModule = require("../shared/catalog");

const { catalog } = catalogModule;

// The host's spoken incantations (ArcaneMP 1.16 or newer): a fixed list of gameplay names heard on the voice
// chat microphone. Nothing is cast by the host; this resource decides.
interface NativeSpeech {
    listen(ids: string[]): void;
    stop(): void;
    isAvailable(): boolean;
    incantations(): string[];
}

interface SpeechClientDependencies {
    speech: NativeSpeech | null;
    events: { emitServer(eventName: string, payload?: unknown): void };
    /** Casts the slot of the active set holding this gameplay name, through Foundations' own checks. */
    castSpell(spell: string): boolean;
    log?(message: string): void;
}

function parse(raw: unknown): Record<string, unknown> {
    if (typeof raw === "string") {
        try { return JSON.parse(raw) as Record<string, unknown>; }
        catch (_) { return {}; }
    }
    return raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
}

const ID = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

// Listens only for the incantations of spells the server's policy unlocks; what it hears is only a claim, which
// the server checks before it tells this client to cast.
function createSpeechClient(dependencies: SpeechClientDependencies) {
    let listening: string[] = [];
    let stopped = false;

    function setList(ids: string[]): void {
        const speech = dependencies.speech;
        if (!speech) return;
        const same = ids.length === listening.length && ids.every((id, index) => id === listening[index]);
        if (same) return;
        try {
            if (ids.length) speech.listen(ids);
            else speech.stop();
            listening = ids;
        }
        catch (error) {
            listening = [];
            dependencies.log?.(`[hmp-spells] could not listen for incantations: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    // Each policy sync says whether the server listens, and which locks it unlocks.
    function applyPolicy(enabled: boolean, unlockSpells: readonly string[]): string[] {
        if (stopped) return [];
        const speech = dependencies.speech;
        if (!enabled || !speech) { setList([]); return []; }
        let known: string[] = [];
        try { known = speech.incantations(); }
        catch (_) { known = []; }
        const unlocked = new Set(unlockSpells);
        const ids = [...new Set(known.filter((id) => typeof id === "string" && ID.test(id)))]
            .filter((id) => { const lockId = catalog.resolve(id); return !!lockId && unlocked.has(lockId); })
            .sort();
        setList(ids);
        return [...listening];
    }

    function heard(raw: unknown): boolean {
        const id = String(parse(raw).id ?? "");
        if (stopped || !listening.includes(id)) return false;
        dependencies.events.emitServer("hmp-spells:incantation", JSON.stringify({ id }));
        return true;
    }

    // The server agreed: cast it from the active set, if it is slotted there.
    function cast(raw: unknown): boolean {
        const id = String(parse(raw).id ?? "");
        if (stopped || !ID.test(id)) return false;
        return dependencies.castSpell(id);
    }

    function stop(): void {
        if (stopped) return;
        setList([]);
        stopped = true;
    }

    return Object.freeze({
        applyPolicy, heard, cast, stop,
        status: () => {
            let available = false;
            try { available = !!dependencies.speech?.isAvailable(); }
            catch (_) { available = false; }
            return { supported: !!dependencies.speech, available, listening: [...listening] };
        },
    });
}

export = { createSpeechClient };
