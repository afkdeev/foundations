import uiModule = require("./ui");
import fontsModule = require("./fonts");
import type { HmpUiPlayer } from "../types";

const { createUiService } = uiModule;
const { loadConfig, createWorldFontsService } = fontsModule;
const Hmp = Imports.get("hmp-lib");
const logger = Hmp.logger.create("hmp-ui");
const config = loadConfig(Hmp);
const ui = createUiService<HmpUiPlayer>({ logger });
const worldFonts = createWorldFontsService<HmpUiPlayer>({ enabled: config.worldFonts });

for (const name of ["notify", "alert", "input", "context", "progress", "contest", "close", "status"] as const) Exports.register(name, ui[name]);
Exports.register("fonts", worldFonts.fonts);

Events.onClient("hmp-ui:response", (player, payload) => ui.onResponse(player, payload));
Events.onClient("hmp-ui:change", (player, payload) => ui.onChange(player, payload));
// Each client asks once its script runs; clients already in when hmp-ui starts are told at once too.
Events.onClient("hmp-ui:ready", (player) => worldFonts.ready(player));
Events.emitAllClients("hmp-ui:world-fonts", worldFonts.payload());
Events.on("playerDisconnect", (player: HmpUiPlayer) => {
    ui.disconnect(player);
    worldFonts.disconnect(player);
});
Events.on("resourceStop", (name?: string) => {
    if (!name || name === "hmp-ui") ui.stop();
});

logger.info(`UI primitives ready; world fonts=${config.worldFonts}`);
