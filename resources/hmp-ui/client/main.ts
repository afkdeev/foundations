import uiModule = require("./ui");
import fontsModule = require("./fonts");
import type { HmpLibClient } from "../../hmp-lib/types";

const { createUiClient } = uiModule;
const { createWorldFonts } = fontsModule;
const Hmp = Imports.get<HmpLibClient>("hmp-lib");
// The contest strip names its key by the player's own keyboard layout.
const keyLabel = (key: string) => { try { return Key.getLabel(key); } catch (_) { return key.toUpperCase(); } };
const ui = createUiClient({ web: Web, events: Events, game: Game, input: Hmp.input, keyLabel });

// The Arcanum families for world text, registered when the server allows it. A host before Fonts has none.
const worldFonts = createWorldFonts({ fonts: typeof Fonts === "undefined" || typeof Fonts.register !== "function" ? null : Fonts, logger: console });

for (const name of ["notify", "alert", "input", "context", "progress", "contest", "close"] as const) Exports.register(name, ui[name]);
Exports.register("status", () => ({ ...ui.status(), worldFonts: worldFonts.registered() }));

Events.on("hmp-ui:request", (payload) => ui.receiveRequest(payload));
Events.on("hmp-ui:notify", (payload) => ui.receiveNotification(payload));
Events.on("hmp-ui:contest", (payload) => ui.receiveContest(payload));
Events.on("hmp-ui:close", (payload) => ui.receiveClose(payload));
Events.on("hmp-ui:world-fonts", (payload) => worldFonts.apply(payload));
Events.on("resourceStop", (name?: string) => {
    if (!name || name === "hmp-ui") ui.stop();
});

Events.emitServer("hmp-ui:ready", "{}");

console.info("[hmp-ui] client primitives ready");
