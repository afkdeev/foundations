import type { HmpUiWorldFonts } from "../types";

// The Arcanum families hmp-ui names on each client for world text, from the copies its build puts in
// dist/arcanum/fonts. Spectral's SemiBold is its {b} face; Cinzel's bold is synthesized.
const WORLD_FONTS = [
    { name: "display", family: "arcanum-display", faces: "dist/arcanum/fonts/Cinzel-Variable.ttf" },
    { name: "body", family: "arcanum-body", faces: { regular: "dist/arcanum/fonts/Spectral-Regular.ttf", bold: "dist/arcanum/fonts/Spectral-SemiBold.ttf" } },
] as const;

/** The families a TextLabel's `font` asks for; "" (the game's font) for both when world fonts are off. */
function worldFontNames(enabled: boolean): HmpUiWorldFonts {
    return enabled ? { display: "arcanum-display", body: "arcanum-body" } : { display: "", body: "" };
}

export = { WORLD_FONTS, worldFontNames };
