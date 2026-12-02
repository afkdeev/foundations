import type { HmpSpellCastingLockInfo, HmpSpellCastingLockOptions, HmpSpellCastingState, HmpSpellPlayer } from "../types";

interface CastingLock {
    resource: string;
    id: string;
    aim: boolean;
    reason: string;
    since: number;
}

interface CastingDependencies<P extends HmpSpellPlayer> {
    /** False switches the whole lock off: nothing is held and every lock call is refused. */
    enabled: boolean;
    /** Tells one client what it holds now; the client applies it through the host's own holds. */
    send(player: P, state: HmpSpellCastingState): void;
    now?: () => number;
}

const UNLOCKED: HmpSpellCastingState = Object.freeze({ casting: false, aim: false });

function cleanKey(value: unknown, label: string): string {
    const result = String(value ?? "").trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9:_.-]{0,99}$/.test(result)) throw new TypeError(`${label} is invalid`);
    return result;
}

// Every lock has an owner key (resource + id), so one resource releasing its own lock never lifts another's.
function createCastingLocks<P extends HmpSpellPlayer>(dependencies: CastingDependencies<P>) {
    const now = dependencies.now || Date.now;
    const locks = new Map<number, Map<string, CastingLock>>();
    const players = new Map<number, P>();
    const sent = new Map<number, string>();
    let stopped = false;

    function stateOf(id: number): HmpSpellCastingState {
        const held = locks.get(id);
        if (!held || !held.size) return UNLOCKED;
        return { casting: true, aim: [...held.values()].some((lock) => lock.aim) };
    }

    function push(player: P, force = false): void {
        const id = Number(player.id);
        const state = stateOf(id);
        const encoded = `${state.casting}:${state.aim}`;
        if (!force && (sent.get(id) ?? "false:false") === encoded) return;
        sent.set(id, encoded);
        dependencies.send(player, state);
    }

    function lock(player: P, options: HmpSpellCastingLockOptions): boolean {
        if (stopped || !dependencies.enabled || !player) return false;
        const resource = cleanKey(options?.resource, "casting lock resource");
        const id = cleanKey(options?.id ?? "default", "casting lock id");
        const key = `${resource}:${id}`;
        const playerId = Number(player.id);
        const held = locks.get(playerId) ?? new Map<string, CastingLock>();
        const previous = held.get(key);
        const next: CastingLock = {
            resource, id, aim: options.aim !== false,
            reason: String(options.reason ?? "").slice(0, 300), since: previous?.since ?? now(),
        };
        if (previous && previous.aim === next.aim && previous.reason === next.reason) return false;
        held.set(key, next);
        locks.set(playerId, held);
        players.set(playerId, player);
        push(player);
        return true;
    }

    function unlock(player: P, resource: string, id = "default"): boolean {
        if (!player) return false;
        const playerId = Number(player.id);
        const held = locks.get(playerId);
        if (!held?.delete(`${cleanKey(resource, "casting lock resource")}:${cleanKey(id, "casting lock id")}`)) return false;
        if (!held.size) locks.delete(playerId);
        push(player);
        return true;
    }

    // Every lock a resource holds, on every player: its resourceStop.
    function clear(resource: string): number {
        const owner = String(resource ?? "").trim().toLowerCase();
        let count = 0;
        for (const [playerId, held] of locks) {
            for (const [key, entry] of held) if (entry.resource === owner) { held.delete(key); count++; }
            if (!held.size) locks.delete(playerId);
            const player = players.get(playerId);
            if (player) push(player);
        }
        return count;
    }

    const list = (player: P): HmpSpellCastingLockInfo[] => [...(locks.get(Number(player?.id))?.values() ?? [])]
        .map((entry) => ({ resource: entry.resource, id: entry.id, aim: entry.aim, reason: entry.reason, since: new Date(entry.since).toISOString() }));

    // A client that (re)started its resource holds nothing; tell it what the server still holds.
    function sync(player: P): void {
        if (stopped || !player) return;
        players.set(Number(player.id), player);
        sent.delete(Number(player.id));
        if (stateOf(Number(player.id)).casting) push(player, true);
    }

    // The host drops a disconnected client's holds itself.
    function forget(player: P): void {
        const id = Number(player?.id);
        locks.delete(id);
        players.delete(id);
        sent.delete(id);
    }

    // The host drops every hold of a stopping resource on its clients; nothing to send.
    function stop(): void {
        stopped = true;
        locks.clear();
        players.clear();
        sent.clear();
    }

    return Object.freeze({
        lock, unlock, clear, list, sync, forget, stop,
        isLocked: (player: P) => stateOf(Number(player?.id)).casting,
        state: (player: P) => ({ ...stateOf(Number(player?.id)) }),
        enabled: () => dependencies.enabled && !stopped,
        count: () => [...locks.values()].reduce((total, held) => total + held.size, 0),
    });
}

export = { createCastingLocks };
