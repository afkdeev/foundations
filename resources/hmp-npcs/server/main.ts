import { loadConfig } from "./config";
import { createNpcsService } from "./service";
import type { HmpLibServer } from "../../hmp-lib/types";
import type { HmpNpcMoveEndReason } from "../types";
import type { NativeNpcs } from "./internal";

declare const NPC: NativeNpcs;
declare const Audio: Partial<HogwartsMpServerAudioMuting> | undefined;

const RESOURCE = "hmp-npcs";
const Hmp = Imports.get<HmpLibServer>("hmp-lib");
const logger = Hmp.logger.create(RESOURCE);
const config = loadConfig(Hmp);
// NPC.create took a mod's enemy class from ArcaneMP 1.16, which has no member of its own to test for; the server's
// Audio.setMutedEvents arrived in the same release.
const moddedEnemies = typeof Audio !== "undefined" && typeof Audio.setMutedEvents === "function";
const service = createNpcsService({ config, native: NPC, moddedEnemies, emit: (eventName, payload) => { Events.emit(eventName, payload); } });

Exports.register("catalog", service.catalog);
Exports.register("spawn", service.spawn);
Exports.register("destroy", service.destroy);
Exports.register("clear", service.clear);
Exports.register("get", service.get);
Exports.register("list", service.list);
Exports.register("status", service.status);
Exports.register("movement", service.movement);
Exports.register("setVirtualWorld", service.setVirtualWorld);

Events.on("npcDied", (id: number) => service.died(id));
// A host without NPC paths never raises these.
Events.on("npcWaypoint", (npc: { id: number }, index: number, lap: number) => service.waypoint(Number(npc?.id), index, lap));
Events.on("npcMoveEnded", (npc: { id: number }, reason: HmpNpcMoveEndReason) => service.moveEnded(Number(npc?.id), reason));
Events.on("resourceStop", (name?: string) => {
    if (!name || name === RESOURCE) service.stop();
    else service.clear(name);
});

const status = service.status();
if (config.moddedEnemies?.length && !moddedEnemies) {
    logger.warn(`moddedEnemies needs ArcaneMP 1.16 or newer; this host spawns only the verified catalog, leaving out ${config.moddedEnemies.length} modded enemies`);
}
logger.info(`NPC service ready: ${status.catalogSize} verified enemy definitions${status.moddedEnemies ? `, ${status.moddedEnemies} modded` : ""}`);
