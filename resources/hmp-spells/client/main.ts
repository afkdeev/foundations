import castingModule = require("./casting");
import clientModule = require("./service");
import type { HmpLibClient } from "../../hmp-lib/types";

declare const Spells: {
    setPolicy(lockIds: string[], bonusLoadouts?: number): void;
    currentLoadout(): number | null;
    loadout(loadoutIndex?: number): { index: number; current: number; slots: Array<string | null> } | null;
    setLoadoutSlot(slot: number, spellName: string | null, loadoutIndex?: number, emitAssignmentEvent?: boolean): boolean;
    cast(slot: number): { accepted: boolean; slot: number; spellName: string | null; reason: string | null };
    castRecord(recordPath: string, aimMode?: number): { accepted: boolean; slot: number; spellName: string | null; reason: string | null };
    /** Absent on a host older than the cooldown report. */
    cooldowns?(): Array<{ spell: string; remaining: number; total: number; paused: boolean }>;
    /** The game's own failed cast; absent before ArcaneMP 1.16. */
    fizzle?(): boolean;
};

const { createSpellClient } = clientModule;
const { createCastingClient } = castingModule;
const Hmp = Imports.get<HmpLibClient>("hmp-lib");
const logger = Hmp.logger.create("hmp-spells");
// A host before SpellLearning.define runs only the stock lessons, and an offered one fails as unsupported.
const learning = typeof SpellLearning !== "undefined" && SpellLearning !== null
    && (["define", "undefine", "start", "cancel"] as const).every((name) => typeof SpellLearning[name] === "function")
    ? SpellLearning
    : null;
const client = createSpellClient({
    spells: Spells,
    learning,
    events: Events,
    notify: (message: string) => Game.notify(message),
    log: (message: string) => console.info(message),
    debug: (message: string) => logger.debug(message),
});

// The server's casting lock, applied through the host's own holds where it has them.
const casting = createCastingClient({
    player: typeof LocalPlayer !== "undefined" ? LocalPlayer : null,
    spells: Spells,
    log: (message: string) => console.info(message),
});

Exports.register("clientStatus", client.status);
Exports.register("loadout", client.loadout);
Exports.register("cooldowns", client.cooldowns);
Exports.register("setLoadoutSlot", client.setLoadoutSlot);
Exports.register("cast", client.cast);
Exports.register("importNativeAssignments", client.importNativeAssignments);
Exports.register("castingState", casting.state);

Events.on("hmp-spells:policy", client.apply);
Events.on("hmp-spells:assignments-saved", client.acknowledgeAssignments);
Events.on("hmp-spells:diagnostic", client.diagnostic);
Events.on("spellAssignment", client.importNativeAssignments);
Events.on("spellCast", client.reportCast);
Events.on("spellStopped", client.reportStop);
Events.on("hmp-spells:lesson", client.startLesson);
Events.on("hmp-spells:lesson-cancel", client.cancelLesson);
Events.on("spellLearningFinished", client.lessonFinished);
Events.on("hmp-spells:casting", casting.apply);
Events.on("hmp-spells:fizzle", casting.fizzle);
Events.on("resourceStop", (name?: string) => {
    if (name && name !== "hmp-spells") return;
    casting.stop();
    client.stop();
});

console.info("[hmp-spells] client spell policy coordinator ready");
