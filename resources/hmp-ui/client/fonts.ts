import fontsModule = require("../shared/fonts");

const { WORLD_FONTS } = fontsModule;

/** The client `Fonts` builtin (HogwartsMP 1.14 or newer). */
interface NativeFonts {
    register(family: string, faces: string | { regular: string; bold?: string; italic?: string; boldItalic?: string }): void;
}

interface Logger {
    warn(...args: unknown[]): unknown;
}

function enabledIn(payload: unknown): boolean {
    try {
        const value = typeof payload === "string" ? JSON.parse(payload) as unknown : payload;
        return Boolean(value && typeof value === "object" && (value as Record<string, unknown>).enabled === true);
    } catch (_) { return false; }
}

/**
 * Names the Arcanum families on this client once the server allows it. A family stays registered for the
 * rest of the session, so it is registered at most once. A host without `Fonts` registers none.
 */
function createWorldFonts(options: { fonts: NativeFonts | null; logger: Logger }): {
    apply(payload: unknown): boolean;
    registered(): string[];
} {
    const registered: string[] = [];
    let applied = false;

    function apply(payload: unknown): boolean {
        if (applied || !enabledIn(payload)) return false;
        applied = true;
        if (!options.fonts) return false;
        for (const font of WORLD_FONTS) {
            try {
                options.fonts.register(font.family, font.faces);
                registered.push(font.family);
            } catch (error) {
                options.logger.warn(`[hmp-ui] could not register the world font '${font.family}'`, error);
            }
        }
        return registered.length > 0;
    }

    return { apply, registered: () => [...registered] };
}

export = { createWorldFonts };
