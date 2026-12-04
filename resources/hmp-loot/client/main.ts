// The game's own chests, coin pouches and loose Knut stacks that suppressGameLoot switches off. ArcaneMP 1.16 removed the server's
// World.suppressLoot, so the client refuses them on worldLootRequest: no prompt, and interact does nothing on them.
// The server names the kinds; an older host never raises the event, and switches them off itself.
const KINDS = new Set<string>(["chest", "pouch", "coins"]);
let refused = new Set<string>();

function refresh(): void {
    try {
        if (typeof WorldLoot !== "undefined" && typeof WorldLoot.refresh === "function") WorldLoot.refresh();
    }
    catch (_) { /* a host without WorldLoot has nothing to ask again */ }
}

function apply(raw: unknown): void {
    let kinds: unknown = [];
    try { kinds = (typeof raw === "string" ? JSON.parse(raw) : raw)?.refuse; }
    catch (_) { /* a malformed payload refuses nothing */ }
    const next = new Set(Array.isArray(kinds) ? kinds.map(String).filter((kind) => KINDS.has(kind)) : []);
    if (next.size === refused.size && [...next].every((kind) => refused.has(kind))) return;
    refused = next;
    refresh();
}

try {
    Events.on("worldLootRequest", (loot: HogwartsMpWorldLootInfo) => !(loot && refused.has(loot.kind)));
}
catch (_) { /* an older host has no such event; the server switched the loot off itself */ }
Events.on("hmp-loot:world-loot", (raw: unknown) => apply(raw));
Events.on("resourceStop", (name?: string) => {
    if (name && name !== "hmp-loot") return;
    refused = new Set();
    refresh();
});
try { Events.emitServer("hmp-loot:ready", "{}"); }
catch (_) { /* the server's broadcast at startup covers this client */ }
