import type { HmpCommonRoomEntrance, HmpCommonRoomHouse, HmpCommonRoomsApi, HmpWorldStatePlayer, HmpWorldStateWriteOptions } from "../types";
import type { WorldStateService } from "./internal";

/**
 * House common-room entrances held open or closed through the host's `World.setCommonRoomEntrance`
 * (ArcaneMP 1.16). Key = lowercase house, value = open | closed; a house with no row is "game", the
 * entrance's own trigger. The host replicates a hold to every client, late joiners included, so the
 * system is server-side only and nothing is pushed to clients.
 */
const SYSTEM = "commonrooms";
const HOUSES: readonly HmpCommonRoomHouse[] = Object.freeze(["Gryffindor", "Hufflepuff", "Ravenclaw", "Slytherin"]);
const HELD: ReadonlySet<string> = new Set(["open", "closed"]);

type NativeCommonRooms = Pick<HogwartsMpServerCommonRoomEntrances, "setCommonRoomEntrance">;

interface CommonRoomsLogger {
    warn(message: string): void;
}

/** The canonical house name for any case, or null for anything else. */
function houseOf(value: unknown): HmpCommonRoomHouse | null {
    const name = String(value ?? "").trim().toLowerCase();
    return HOUSES.find((house) => house.toLowerCase() === name) ?? null;
}

function stateOf(value: unknown): HmpCommonRoomEntrance | null {
    const state = String(value ?? "").trim().toLowerCase();
    return state === "game" || HELD.has(state) ? state as HmpCommonRoomEntrance : null;
}

function validateKey(key: string): true | string {
    return houseOf(key) && key === key.toLowerCase() ? true : "common room key must be gryffindor, hufflepuff, ravenclaw or slytherin";
}

function validateValue(_key: string, value: string): true | string {
    return HELD.has(value) ? true : "common room entrance must be 'open' or 'closed'; delete the key to hand it back to the game";
}

/** The host's setter, or null on a host older than ArcaneMP 1.16. */
function nativeOf(world: unknown): NativeCommonRooms | null {
    if (!world || typeof world !== "object") return null;
    const candidate = world as Partial<NativeCommonRooms>;
    return typeof candidate.setCommonRoomEntrance === "function" ? candidate as NativeCommonRooms : null;
}

interface CommonRoomsController<P> {
    api: HmpCommonRoomsApi<P>;
    /** Applies every stored hold to the host; returns how many were applied. Call once the store has loaded. */
    apply(): number;
    /** Hands every entrance this resource holds back to the game, as on resource stop. */
    release(): number;
}

function attach<P extends HmpWorldStatePlayer>(service: WorldStateService<P>, native: NativeCommonRooms | null, logger?: CommonRoomsLogger): CommonRoomsController<P> {
    service.systems.register(SYSTEM, { validateKey, validateValue, maxEntries: HOUSES.length, broadcast: false });
    const applied = new Set<HmpCommonRoomHouse>();

    function push(house: HmpCommonRoomHouse, state: HmpCommonRoomEntrance): void {
        if (!native) return;
        let accepted = false;
        try { accepted = native.setCommonRoomEntrance(house, state); }
        catch (error) { logger?.warn(`World.setCommonRoomEntrance(${house}, ${state}) threw: ${error instanceof Error ? error.message : String(error)}`); return; }
        if (!accepted) { logger?.warn(`The host refused the ${house} common room entrance '${state}'`); return; }
        if (state === "game") applied.delete(house);
        else applied.add(house);
    }

    // Every write reaches the host, the generic `/worldstate set|delete|clear commonrooms` ones included.
    service.state.subscribe(SYSTEM, (change) => {
        const house = houseOf(change.key);
        if (house) push(house, change.deleted ? "game" : change.value as HmpCommonRoomEntrance);
    });

    function get(house: unknown): HmpCommonRoomEntrance {
        const name = houseOf(house);
        if (!name) throw new TypeError("house must be Gryffindor, Hufflepuff, Ravenclaw or Slytherin");
        const value = service.state.get(SYSTEM, name.toLowerCase());
        return value && HELD.has(value) ? value as HmpCommonRoomEntrance : "game";
    }

    const api: HmpCommonRoomsApi<P> = Object.freeze({
        available: () => native !== null,
        get,
        list(): Record<HmpCommonRoomHouse, HmpCommonRoomEntrance> {
            const out = {} as Record<HmpCommonRoomHouse, HmpCommonRoomEntrance>;
            for (const house of HOUSES) out[house] = get(house);
            return out;
        },
        async set(house: unknown, state: unknown, options?: HmpWorldStateWriteOptions<P>): Promise<boolean> {
            const name = houseOf(house);
            if (!name) throw new TypeError("house must be Gryffindor, Hufflepuff, Ravenclaw or Slytherin");
            const next = stateOf(state);
            if (!next) throw new TypeError("state must be 'game', 'open' or 'closed'");
            if (!native) return false; // a host older than ArcaneMP 1.16 cannot hold an entrance
            const key = name.toLowerCase();
            return next === "game" ? service.state.delete(SYSTEM, key, options) : service.state.set(SYSTEM, key, next, options);
        },
    });

    return {
        api,
        apply(): number {
            if (!native) return 0;
            let count = 0;
            for (const house of HOUSES) {
                const state = get(house);
                if (state === "game") continue;
                push(house, state);
                count += 1;
            }
            return count;
        },
        release(): number {
            const held = [...applied];
            for (const house of held) push(house, "game");
            return held.length;
        },
    };
}

/** The API with `commonRooms.enabled: false`: nothing registered, every entrance left to the game. */
function disabled<P extends HmpWorldStatePlayer>(): CommonRoomsController<P> {
    const api: HmpCommonRoomsApi<P> = Object.freeze({
        available: () => false,
        get(house: unknown): HmpCommonRoomEntrance {
            if (!houseOf(house)) throw new TypeError("house must be Gryffindor, Hufflepuff, Ravenclaw or Slytherin");
            return "game";
        },
        list: () => ({ Gryffindor: "game", Hufflepuff: "game", Ravenclaw: "game", Slytherin: "game" }) as Record<HmpCommonRoomHouse, HmpCommonRoomEntrance>,
        set: async () => false,
    });
    return { api, apply: () => 0, release: () => 0 };
}

export = { attach, disabled, houseOf, stateOf, nativeOf, validateKey, validateValue, SYSTEM, HOUSES };
