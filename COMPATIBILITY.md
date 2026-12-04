# HMP Foundations compatibility

This matrix describes Foundations `0.12.0`. “Supported” means the combination is an intended release
target.

| Component | Supported baseline | Status | Notes |
|---|---|---|---|
| HMP Foundations | `0.12.0` pack and resources | Supported | All thirty resources must use the same version. |
| HMP Gamemodes | `0.12.0` | Supported | Optional; each gamemode must match the core pack's version. |
| HogwartsMP scripting host | `1.11` or newer | Supported | Provides the scripting capabilities listed below. |
| ArcaneMP scripting host | `1.16` (`@hogwartsmp/types` `1.16.2`) | Supported | Every call Foundations makes is in the `1.16.2` contract. `1.16` removed `World.suppressLoot`; see [ArcaneMP 1.16](#arcanemp-116) for what changes and what an older host still gets. |
| MafiaHub Framework | `16.2.0` or newer | Supported | Required for the `fw://` local resource scheme. On `16.1.x` and older every resource-served page, font, and icon fails to load. |
| Hogwarts Legacy client data | Steam build ID `20773316` | Supported baseline | The native inventory catalog declares this game-data build. Other builds require revalidation. |
| Hogwarts Legacy, Epic Games copy | Epic Games account ID | Experimental | `hmp-core` picks the account by the host's proven `player.accountId` (`host-account`, verified) where the host supplies it, and links the client-reported Epic Games account ID (`client-epic`) below `hardwareId`. Whether a client runs on an Epic Games copy is up to the HogwartsMP launcher, and its game data needs the same revalidation as any other build. |
| Dedicated-server JavaScript | Embedded Node.js 22 runtime | Supported | Release resources contain bundled dependencies. |
| Source build | Node.js 22 or newer and npm | Supported | `npm ci` followed by `npm run verify`. |
| Database | MySQL 8.x | Supported | `utf8mb4`, UTC, transactional InnoDB tables recommended. |
| Database | MariaDB 10.6 or newer | Supported | Validate a production replica before changing database families. |
| Dedicated server OS | Windows x64 | Supported | Use the Windows server archive and `HogwartsMPServer.exe`. |
| Dedicated server OS | Linux x86-64 | Supported | Use the native Linux server archive and `HogwartsMPServer`; do not use the Windows binary through Wine. |
| Client OS | Windows x64 | Supported | Matches the current Hogwarts Legacy/HogwartsMP client. |

## Required scripting capabilities

HogwartsMP `1.11` provides the required scripting capabilities below. Compatible newer releases must
preserve them:

- manifest resource dependencies, priorities, exports, and `Imports.get()`;
- ordered `serverScripts`, `clientScripts`, and `sharedScripts` manifest roles, explicit `files`
  asset selection, and resource-container streaming and mounting;
- the `fw://resources/<resource>/<file>` local resource scheme, and client asset streaming of the
  pages, fonts, and icons that resource web views load from it;
- server and client events, player connect/disconnect, UI messaging, and correlated teleport completion;
- `Player.location()` and `playerLocationChanged` for coordinate-space-safe spawns, interactions, and administrative teleports;
- player appearance capture/apply completion for character switching;
- client `Portrait` capture/result/image access and the packaged off-screen avatar proxy used by the
  default character-card renderer;
- server-owned hold/release and player visibility primitives used by administration;
- `InventoryCatalog` schema version 1 and the server-authoritative player inventory surface, including
  replace, grant/remove, use, persistence control, revision acknowledgement, and each worn gear row's
  `appearanceOverride` (a host without it still works; gear then restores in its own look) and each gear
  row's `stats` roll (a host without it still works; gear the client recreates then comes back blank);
- the current native Galleons definition (with `native:knuts` retained only as a Foundations alias);
- the server-authoritative `player.house` property, including deferred world-ready application and the
  native robe/crest character rebuild;
- client `Doors` logical-lock, Alohomora, physical-door diagnostic, and streaming-aware policy builtins;
- client `Breakables` repairable-object watch, listing, and streaming-aware state apply builtins with the native `breakableState` event (HogwartsMP `1.9` or newer);
- server `World.setEncounterPolicy` (`"suppressed"` or `"server"`), the server-owned enemy encounter policy used by `hmp-world` (HogwartsMP `1.9` or newer);
- synchronized `LocalPlayer.playClip`, ability playback/cancellation, emote preview/placement, and
  prop/sound animation-notify replay;
- client key binding, controls, position, browser UI, and resource HTTP assets.
- server/client Wwise playback with automatic required-bank loading, authored stop-event discovery,
  positional range, player-attached/private/global scopes, sound handles, and bank load/unload.
- client `Blips` marker/circle creation, removal, replay clearing, circle pulse, remote-player tracking,
  per-player colors, house tint, scale, and base-icon controls.
- client `Spells` streaming-aware lock policy, exact bonus-loadout management, four-diamond loadout
  read/write, production slot casting, and native `spellCast` events.
- client `Progression` absolute point reconciliation and level-bound lookup, plus native `Talents`
  availability, point, purchase, grant, level, removal, refund, and reset operations.
- server-owned `Pvp` relations: rules (`configure`, `getRules`, `pvpRulesChanged`), pair overrides
  (`setPair`) and the `pvpDefeat` event; the hit policy with live-health `minHp` floors and the vitals
  view; `Player.setHealthRecovery`; and the client opponent meter (HogwartsMP `1.9` or newer).
- server `NPC.create`, NPC mutation/destruction, `NPCManager`, and `npcDied` events using the verified
  enemy identifiers documented by `hmp-npcs`, and from ArcaneMP `1.16` the mod enemy class paths its
  `moddedEnemies` lists; an older host leaves those out.
- server `Lootables` placement, contents, per-player views and the `lootableTaken` event, used by
  `hmp-loot`; a build without them leaves `hmp-loot` degraded with nothing placed. To switch the game's
  own loot off it uses `World.setLootPolicy` for moonstones and foragables (HogwartsMP `1.11` or newer),
  and for chests and coin pouches `World.suppressLoot` up to HogwartsMP `1.15` or the client
  `worldLootRequest` event and `WorldLoot.refresh` from ArcaneMP `1.16`.
- server beast capture: `Beast.bagOf`, `Beast.giveCaptured`, `Beast.takeCaptured` and the
  `beastCaptured` / `beastReleased` events (HogwartsMP `1.9` or newer), used by `hmp-beasts`; a
  build without them leaves `hmp-beasts` degraded with no bags kept.
- server `WandLink` (`start`, `of`, `push`, `end`, `ratio`, `connected`, `active`) and the
  `wandLinkEnded` event (HogwartsMP `1.9` or newer), with `player.setHealth`, `player.hold` and client
  `LocalPlayer.stopPlayerInput` and `Key.getLabel`, used by the `hmp-duels` wand clash; a build without
  `WandLink` keeps the clash mode off with one warning, and duels work as before.

The current PvP host has one presentation caveat: relayed Killing Curse hits do not reproduce the
victim-side green-bolt cosmetic. It does not weaken server arbitration or the duel health floor.

Asynchronous resource lifecycle is not a requirement for Foundations `0.12.0`. The current pack still
uses the existing synchronous lifecycle and will adopt the asynchronous contract after upstream
support lands.

## ArcaneMP 1.16

Foundations is checked against the ArcaneMP `1.16.2` contract: no resource calls a builtin it does not
declare. The debug builtins `1.16` renamed with a `_` prefix and left out of the contract (in `Blips`,
`Races`, `Portrait`, `Spells` and `World`) were never used.

Every call new in `1.16` is feature-detected, so a HogwartsMP `1.11` to `1.15` host runs the same pack
and keeps the behaviour it had. What each resource uses on `1.16`, and what an older host keeps:

- `hmp-loot`: `1.16` removed `World.suppressLoot` and `World.lootSuppressed`. Moonstones and foragables
  go off through `World.setLootPolicy` as before. The game's chests and coin pouches can no longer be
  taken out of the world: the `hmp-loot` client refuses them on `worldLootRequest`, so they stay visible
  but offer no prompt. Loose Knut stacks stay collectable unless `suppressGameLoot.coins` is set. An older
  host hides chests and pouches with `World.suppressLoot`, its client refuses nothing, and `coins`
  changes nothing there.
- `hmp-admin`: silence mode mutes the configured ambience events with the server's
  `Audio.setMutedEvents`, so `/silence off` plays them again at once, and the server scope of `/silence`
  calls `Audio.stopAll()` (the new name of `stopAllSounds()`). On an older host silence mode stops every
  sound on each client in each room it enters with the client's `Audio.stopAll()`, and the server scope
  calls `Audio.stopAllSounds()`.
- `hmp-blips`: player blips are sized with `Blips.setPlayerBlipScale`, `1.16`'s name for the deprecated
  `setBlipScale`. Markers are sent unchanged, and `1.16` shows them on the game's Overland, castle and
  Hogsmeade maps with their labels. An older host sizes player blips with `setBlipScale`.
- `hmp-interact`: moving interactions draw their prompt over the followed body with the client's
  `Hud.showPromptOn`; the server finds the entities through `PlayerManager`, `NPCManager`,
  `BeastManager`, `WorldObjectManager` and `CharacterManager`, which HogwartsMP `1.15` already has.
  While one of its prompts shows, the client takes F from the game with `Game.setKeySwallowed`, and seats
  anchor with `LocalPlayer.anchor`'s `seated: true`. An older client shows no prompt for moving
  interactions and shares F with the game, so one press near a game chair can still run both, and its
  seated players can cast.
- `hmp-spells`: the casting lock holds casting and aim off with `LocalPlayer.setCastingEnabled` and
  `setAimEnabled`, `castTargets` (off by default) checks a defined spell's target from `cast.target` of
  `playerSpellCast`, a refused cast fizzles with `Spells.fizzle()`, and spoken incantations (off by
  default) listen through `Speech.listen` and the client `incantation` event. On an older host the server
  keeps its casting locks and refuses casts reported under one, but the client holds nothing and plays no
  fizzle, no cast target is checked, and no incantation is heard.
- `hmp-worldstate`: `/worldstate commonroom` holds the house common-room entrances open or closed with
  `World.setCommonRoomEntrance`, and stored holds are applied at every start. An older host leaves every
  entrance to the game and keeps any stored hold for a later host.
- `hmp-world`: `policy.sanctuaryStations` takes the game's own prompt off the Room of Requirement's
  potting tables, potion stations or looms with `Sanctuary.setNativeStations`. An older host leaves every
  station to the game.
- `hmp-npcs`: `moddedEnemies` lists a mod's enemy classes, which `1.16`'s `NPC.create` takes as an
  `enemyId`. An older host leaves the list out with one warning, and the catalog and `spawn` stay as
  before.
- `hmp-characters`: saved cosmetics are worn with `player.setCosmetic`, and the `props` export holds
  keyed props with `player.equipProp`'s `key` and reads them with `player.getProps`. An older host wears
  no cosmetics (the cosmetics API resolves `false` and keeps what is saved) and holds the keyless prop
  only.

## Identity compatibility

A host that supplies `player.accountId` gives `hmp-core` a proven identity with `verified` trust, and
that ID alone picks the player's account. Steam, Epic Games, Discord and hardware IDs are client-reported
and stay `asserted`, linked identifiers only; on a host without `accountId` they are the only identity.
Do not treat them as proof of identity. The default admin policy requires verified identity for durable
bans and keeps unsafe asserted-identity bans disabled. A later provider should change the trust source
without changing Foundations account or character ownership APIs.

## Version policy

Foundations follows Semantic Versioning at the pack boundary with these pre-`1.0.0` rules:

- The root package, every first-party resource manifest, internal dependency pins, release tag, ZIP,
  and container tag share one exact version.
- The supported installation and rollback unit is the complete pack. Individually adopting a resource
  is possible for developers, but that combination is outside the official compatibility matrix.
- While the major version is zero, a minor release may break resource APIs, configuration, or database
  schemas. Its changelog must call out the migration.
- Patch releases contain fixes and compatible additions whenever practical. Database changes in a
  patch must be forward-compatible within that minor line.
- Release tags use `v<version>`; for example, pack `0.1.0` is tag `v0.1.0`.
- `1.0.0` will begin the normal SemVer contract: breaking changes require a major release, compatible
  features a minor release, and fixes a patch release.

`npm run release:check` enforces lockstep resource versions, internal pins, dependency ordering,
configuration examples, package-lock metadata, and the matching changelog entry. The current
HogwartsMP loader parses dependency version fields but does not yet enforce them at runtime, so this
release check and installing the pack atomically are the safeguards against mixed versions.
