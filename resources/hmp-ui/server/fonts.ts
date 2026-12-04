import fontsModule = require("../shared/fonts");
import type { HmpLibServer } from "../../hmp-lib/types";
import type { HmpUiPlayer, HmpUiWorldFonts } from "../types";

const { worldFontNames } = fontsModule;

interface HmpUiConfig {
    /** Registers the Arcanum families for world text on each client. */
    worldFonts: boolean;
}

function loadConfig(Hmp: Pick<HmpLibServer, "config">, options: { env?: NodeJS.ProcessEnv; cwd?: string } = {}): HmpUiConfig {
    const env = options.env || process.env;
    const loaded = Hmp.config.load<HmpUiConfig & Record<string, unknown>>(env.HMP_UI_CONFIG || "data/hmp-ui.json", {
        cwd: options.cwd || process.cwd(),
        defaults: { worldFonts: true },
    });
    return {
        worldFonts: env.HMP_UI_WORLD_FONTS === undefined ? loaded.worldFonts !== false : Hmp.config.env.boolean(env.HMP_UI_WORLD_FONTS, true),
    };
}

/** Tells each client whether to register the world fonts: once per connection, when its hmp-ui client is ready. */
function createWorldFontsService<P extends HmpUiPlayer>(options: { enabled: boolean }): {
    fonts(): HmpUiWorldFonts;
    payload(): string;
    ready(player: P): boolean;
    disconnect(player: P): void;
} {
    const answered = new Set<number>();
    const payload = () => JSON.stringify({ enabled: options.enabled });

    function ready(player: P): boolean {
        if (!player || !Number.isSafeInteger(player.id) || answered.has(player.id)) return false;
        answered.add(player.id);
        player.emit("hmp-ui:world-fonts", payload());
        return true;
    }

    return {
        fonts: () => worldFontNames(options.enabled),
        payload,
        ready,
        disconnect: (player) => { if (player) answered.delete(player.id); },
    };
}

export = { loadConfig, createWorldFontsService };
