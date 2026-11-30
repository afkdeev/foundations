import assert = require("node:assert");
import activityModule = require("../../hmp-activities/server/service");
import clashModule = require("../server/clash");
import type { HmpDuelClashEvent, HmpDuelPlayer } from "../types";
import type { ClashView } from "../server/internal";

const { createActivityService } = activityModule;
const { createClashService, clashConfig, CLASH_ACTIVITY } = clashModule;

interface Player extends HmpDuelPlayer { area: string; dead?: boolean }
interface FakeLink { active: boolean; connected: boolean; ratio: number; a: number; b: number; ended: Array<number | null> }
interface Timer { handler: () => void; ms: number; cancelled: boolean }

const makePlayer = (id: number, x = id * 300, area = "Hogwarts"): Player => ({
    id, nickname: `Player ${id}`, virtualWorld: 0, area, position: { x, y: 0, z: 0 }, connected: true, emit() {},
    location() { return { areaId: this.area, regionId: "GreatHall" }; },
});

function harness(options: { host?: boolean; config?: Record<string, unknown> } = {}) {
    // Players 1-3 stand 3 m apart in a row; 4 is in another area, 5 in another world, 6 far away, 7 too close to 1.
    const players = [makePlayer(1), makePlayer(2), makePlayer(3), makePlayer(4, 1200, "Overland"), { ...makePlayer(5), virtualWorld: 2 }, makePlayer(6, 50_000), makePlayer(7, 400)];
    const byId = (id: number) => players.find((entry) => entry.id === id && entry.connected !== false) || null;
    const core = { characters: { active: (player: Player | number) => { const id = typeof player === "number" ? player : player.id; return { id: id * 10, accountId: id, slot: 1, name: `Character ${id}`, status: "active", createdAt: "", updatedAt: "", deletedAt: null }; } } };
    let sequence = 0;
    let clock = 1_000_000;
    const activities = createActivityService<Player>({ core: core as never, config: { command: "activities", enableCommands: false, maxDefinitions: 10, maxSessions: 10, maxMetadataBytes: 1024, maxInvitations: 20, defaultInvitationTtlSeconds: 30, maximumInvitationTtlSeconds: 60, defaultLobbyTtlSeconds: 300, maximumLobbyTtlSeconds: 600, sweepIntervalSeconds: 30, enableTestActivity: false }, id: () => `clash-${++sequence}` });
    const timers: Timer[] = [];
    const links: FakeLink[] = [];
    const emitted: Array<{ player: number; event: string; payload: Record<string, unknown> }> = [];
    const views: Array<{ player: number; view: ClashView | null }> = [];
    const health = new Map<number, { hp: number; max: number }>([[1, { hp: 200, max: 200 }], [2, { hp: 200, max: 200 }], [3, { hp: 200, max: 200 }]]);
    const holds: Array<[number, number]> = [];
    const released: number[] = [];
    const finished: HmpDuelClashEvent[] = [];
    const warnings: string[] = [];
    const config = clashConfig(options.config || {});
    const clashes = createClashService<Player>({
        activities, config, invitationTtlSeconds: 30,
        player: byId,
        startLink: options.host === false ? null : (a, b) => {
            const link: FakeLink = { active: true, connected: false, ratio: 0.5, a: a.id, b: b.id, ended: [] };
            links.push(link); return link;
        },
        pushLink: (raw, member, amount) => {
            const link = raw as FakeLink;
            if (!link.active || (member.id !== link.a && member.id !== link.b)) return null;
            link.ratio = Math.min(1, Math.max(0, link.ratio + (member.id === link.a ? amount : -amount)));
            return link.ratio;
        },
        endLink: (raw, winner) => { const link = raw as FakeLink; link.active = false; link.ended.push(winner ? winner.id : null); },
        position: (player) => player.position || null,
        dead: (player) => player.dead === true,
        vitals: (id) => health.get(id) || null,
        setHealth: (id, hp) => { const entry = health.get(id); if (!entry) return false; entry.hp = hp; return true; },
        hold: (id, ms) => { holds.push([id, ms]); return true; },
        release: (id) => { released.push(id); },
        character: (id) => ({ id: id * 10, name: `Character ${id}` }),
        emit: (player, event, payload) => emitted.push({ player: player.id, event, payload }),
        notify() {},
        view: (player, view) => views.push({ player: player.id, view }),
        finished: (event) => finished.push(event),
        warn: (message) => warnings.push(message),
        now: () => clock,
        setTimer: ((handler: () => void, ms: number) => { const timer = { handler, ms, cancelled: false }; timers.push(timer); return timer as unknown as NodeJS.Timeout; }),
        clearTimer: (timer) => { (timer as unknown as Timer).cancelled = true; },
    });
    const advance = (ms: number) => { clock += ms; };
    // Runs every timer due so far, oldest first, including ones they schedule.
    const runTimers = (predicate: (timer: Timer) => boolean = () => true) => {
        for (let guard = 0; guard < 1000; guard++) {
            const next = timers.find((timer) => !timer.cancelled && predicate(timer));
            if (!next) return;
            next.cancelled = true; next.handler();
        }
    };
    const start = async (a = players[0], b = players[1]) => { await clashes.challenge(a, b); assert.strictEqual(await clashes.accept(b), true); return links.at(-1)!; };
    // Presses spaced past the rate limit.
    const press = (player: Player, count: number) => { let counted = 0; for (let i = 0; i < count; i++) { advance(config.minPushIntervalMs); if (clashes.push(player)) counted++; } return counted; };
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    return { players, activities, clashes, config, timers, links, emitted, views, health, holds, released, finished, warnings, advance, runTimers, start, press, settle };
}

async function inviteAndRefusals(): Promise<void> {
    const h = harness();
    const [p1, p2, p3, p4, p5, p6, p7] = h.players;
    // The invitation is a private hmp-activities one, as a duel's is.
    const challenge = await h.clashes.challenge(p1, p2);
    const invitations = h.activities.invitations.list();
    assert.strictEqual(invitations.length, 1);
    assert.strictEqual(invitations[0].activityId, CLASH_ACTIVITY);
    assert.strictEqual(h.links.length, 0, "nothing links before the target accepts");
    // One clash at a time: the challenger's session is exclusive.
    await assert.rejects(h.clashes.challenge(p1, p3), /exclusive activity/);
    assert.strictEqual(await h.clashes.accept(p2), true);
    assert.strictEqual(h.activities.sessions.get(challenge.sessionId)?.state, "running");
    assert.strictEqual(h.links.length, 1);
    assert.deepStrictEqual([h.links[0].a, h.links[0].b], [1, 2]);
    assert.ok(h.emitted.some((entry) => entry.player === 2 && entry.event === "hmp-duels:clash:start" && entry.payload.key === "e"));
    // Each player's strip puts themselves on the left.
    assert.deepStrictEqual(h.views.filter((entry) => entry.view).map((entry) => [entry.player, entry.view!.left, entry.view!.right]), [[1, "Character 1", "Character 2"], [2, "Character 2", "Character 1"]]);
    await assert.rejects(h.clashes.challenge(p3, p1), /already in a wand clash/);

    // Range, world and area are checked on the server, before the invitation and again on acceptance.
    await assert.rejects(h.clashes.challenge(p3, p6), /too far away/);
    await assert.rejects(h.clashes.challenge(p3, p5), /another world/);
    await assert.rejects(h.clashes.challenge(p3, p4), /game area/);
    await assert.rejects(h.clashes.challenge(p3, p3), /yourself/);
    h.players[6].position = { x: 3 * 300 + 100, y: 0, z: 0 };
    await assert.rejects(h.clashes.challenge(p3, p7), /at least 1\.5 m/);
    // A target who walks away while the invitation waits is refused at acceptance, and the session is let go.
    const h2 = harness();
    const pending = await h2.clashes.challenge(h2.players[0], h2.players[1]);
    h2.players[1].position = { x: 90_000, y: 0, z: 0 };
    await assert.rejects(h2.clashes.accept(h2.players[1]), /too far away/);
    assert.strictEqual(h2.activities.sessions.get(pending.sessionId), null);
    assert.strictEqual(h2.links.length, 0);
    // A down player cannot clash.
    h2.players[2].dead = true;
    await assert.rejects(h2.clashes.challenge(h2.players[0], h2.players[2]), /is down/);
    // Declining leaves nothing behind.
    h2.players[1].position = { x: 600, y: 0, z: 0 };
    await h2.clashes.challenge(h2.players[0], h2.players[1]);
    assert.strictEqual(await h2.clashes.decline(h2.players[1]), true);
    assert.strictEqual(h2.activities.sessions.forPlayer(h2.players[0]).length, 0);
}

async function serverDecides(): Promise<void> {
    const h = harness();
    const [p1, p2, p3] = h.players;
    const link = await h.start();
    // Presses before the beams meet count for nothing.
    assert.strictEqual(h.press(p1, 3), 0);
    assert.strictEqual(link.ratio, 0.5);
    link.connected = true;
    // The strip shows "reaching out" until a tick sees the beams meet, then the push key.
    assert.strictEqual(h.views.at(-1)?.view?.connected, false);
    const tick = h.timers.find((timer) => !timer.cancelled && timer.ms === 500)!;
    tick.cancelled = true; tick.handler();
    assert.deepStrictEqual(h.views.slice(-2).map((entry) => [entry.view?.connected, entry.view?.key]), [[true, "e"], [true, "e"]]);
    // Presses closer together than minPushIntervalMs are dropped, however fast a client sends them.
    h.advance(1000);
    assert.strictEqual(h.clashes.push(p1), true);
    for (let i = 0; i < 50; i++) assert.strictEqual(h.clashes.push(p1), false);
    assert.ok(Math.abs(link.ratio - (0.5 + 0.5 / 30)) < 1e-9);
    // Someone outside the clash pushes nothing.
    assert.strictEqual(h.clashes.push(p3), false);
    // A forged "win" is only ever one more press: the server reads the winner off the link's ratio.
    h.press(p2, 10);
    assert.ok(link.ratio < 0.5);
    assert.strictEqual(h.finished.length, 0);
    assert.strictEqual(link.active, true);
    // The strip follows the ratio, at most every 100 ms.
    h.runTimers((timer) => timer.ms <= 100);
    const latest = h.views.filter((entry) => entry.player === 2 && entry.view && !entry.view.result).at(-1)!.view!;
    assert.ok(latest.value > 0.5, "player 2 sees themselves ahead");
    const pressesA = h.press(p1, 39);
    assert.strictEqual(pressesA, 39);
    await h.settle();
    assert.deepStrictEqual(link.ended, [1], "the server ends the link in the winner's favour");
    assert.strictEqual(h.finished.length, 1);
    const result = h.finished[0];
    assert.deepStrictEqual([result.winnerPlayerId, result.loserPlayerId, result.reason, result.winnerCharacterId, result.loserCharacterId], [1, 2, "push", 10, 20]);
    assert.deepStrictEqual(result.presses, { winner: 40, loser: 10 });
    // The loser loses a quarter of their maximum health.
    assert.strictEqual(h.health.get(2)!.hp, 150);
    assert.strictEqual(result.healthLost, 50);
    assert.strictEqual(h.health.get(1)!.hp, 200);
    assert.ok(h.emitted.some((entry) => entry.player === 2 && entry.event === "hmp-duels:clash:end" && entry.payload.result === "lost" && entry.payload.healthLost === 50));
    assert.deepStrictEqual(h.views.filter((entry) => entry.view?.result).map((entry) => [entry.player, entry.view!.result, entry.view!.detail]), [[1, "won", undefined], [2, "lost", "50 health lost"]]);
    // The session is completed with the server's result, and presses after the end do nothing.
    assert.strictEqual(h.activities.sessions.forPlayer(p1).length, 0);
    assert.strictEqual(h.press(p2, 5), 0);
    // Both players are stunned: held where they stand, and told to hold their input, until the stun ends.
    assert.deepStrictEqual(h.holds, [[1, 4000], [2, 4000]]);
    assert.deepStrictEqual(h.emitted.filter((entry) => entry.event === "hmp-duels:clash:stun").map((entry) => [entry.player, entry.payload.seconds]), [[1, 4], [2, 4]]);
    h.runTimers((timer) => timer.ms === 4000);
    assert.deepStrictEqual(h.released, [1, 2]);
    assert.deepStrictEqual(h.emitted.filter((entry) => entry.event === "hmp-duels:clash:stun").slice(2).map((entry) => [entry.player, entry.payload.seconds]), [[1, 0], [2, 0]]);
    assert.strictEqual(h.clashes.status().stunned, 0);
}

async function healthAndCooldown(): Promise<void> {
    const h = harness({ config: { loserHealthShare: 0.5, cooldownSeconds: 60 } });
    const [p1, p2, p3] = h.players;
    // Health never reaches zero: a loser on 30 of 200 is left on 1.
    h.health.set(2, { hp: 30, max: 200 });
    let link = await h.start();
    link.connected = true;
    await h.clashes.forfeit(p2);
    await h.settle();
    assert.strictEqual(h.health.get(2)!.hp, 1);
    assert.strictEqual(h.finished[0].healthLost, 29);
    assert.strictEqual(h.finished[0].reason, "forfeit");
    // ...and one already on 1 loses nothing more.
    // Both players rest before another clash, each against anyone.
    await assert.rejects(h.clashes.challenge(p1, p3), /Your wand needs 60 s/);
    await assert.rejects(h.clashes.challenge(p3, p2), /Player 2 needs 60 s/);
    assert.strictEqual(h.clashes.cooldown(p1), 60);
    h.advance(61_000);
    assert.strictEqual(h.clashes.cooldown(p1), 0);
    link = await h.start();
    link.connected = true;
    await h.clashes.forfeit(p2);
    assert.strictEqual(h.health.get(2)!.hp, 1);
    assert.strictEqual(h.finished[1].healthLost, 0);

    // Beams that never meet: the clash is called off with no winner, no health lost and no rest.
    const quiet = harness();
    const idle = await quiet.start();
    quiet.advance(11_000);
    quiet.runTimers((timer) => timer.ms === 500);
    await quiet.settle();
    assert.deepStrictEqual(idle.ended, [null]);
    assert.strictEqual(quiet.finished.length, 0);
    assert.strictEqual(quiet.clashes.cooldown(quiet.players[0]), 0);
    assert.deepStrictEqual(quiet.holds, []);
    assert.ok(quiet.views.some((entry) => entry.view?.result === "draw" && entry.view.detail === "The beams never met"));
    // A clash still undecided at maxSeconds is a draw.
    const long = harness();
    const stalled = await long.start();
    stalled.connected = true;
    long.runTimers((timer) => timer.ms === 500 && (long.advance(500), true));
    await long.settle();
    assert.deepStrictEqual(stalled.ended, [null]);
    assert.strictEqual(long.finished.length, 0);
    assert.ok(long.clashes.cooldown(long.players[0]) > 0, "a clash that met costs its rest even as a draw");
}

async function departures(): Promise<void> {
    // A player who leaves mid-clash loses it; the one who stays takes no stun, and nobody is hurt.
    const h = harness();
    const [p1, p2] = h.players;
    let link = await h.start();
    link.connected = true;
    h.press(p1, 3);
    p2.connected = false;
    await h.clashes.disconnected(p2);
    await h.settle();
    assert.deepStrictEqual([h.finished[0].winnerPlayerId, h.finished[0].loserPlayerId, h.finished[0].reason, h.finished[0].healthLost], [1, 2, "disconnect", 0]);
    assert.deepStrictEqual(link.ended, [1]);
    assert.deepStrictEqual(h.holds, []);
    assert.strictEqual(h.clashes.status().live, 0);
    assert.strictEqual(h.activities.sessions.forPlayer(p1).length, 0);
    assert.strictEqual(h.timers.filter((timer) => !timer.cancelled).length, 0, "no clash timer outlives it");
    p2.connected = true;

    // The game ending the link because a member fell decides it for the other, without ending it twice.
    const fell = harness();
    link = await fell.start();
    link.connected = true;
    fell.players[0].dead = true;
    link.active = false;
    fell.clashes.linkEnded(link, "playerDied");
    await fell.settle();
    assert.deepStrictEqual([fell.finished[0].winnerPlayerId, fell.finished[0].reason], [2, "died"]);
    assert.deepStrictEqual(link.ended, []);

    // Stopping the resource lets every link go and stands every stunned player up.
    const stopping = harness();
    link = await stopping.start();
    link.connected = true;
    await stopping.clashes.forfeit(stopping.players[1]);
    const running = await stopping.start(stopping.players[2], stopping.players[6]);
    await stopping.clashes.stop();
    assert.deepStrictEqual(running.ended, [null]);
    assert.deepStrictEqual(stopping.released.sort(), [1, 2]);
    assert.strictEqual(stopping.clashes.status().stunned, 0);
    assert.strictEqual(stopping.clashes.status().state, "stopped");
    await assert.rejects(stopping.clashes.challenge(stopping.players[0], stopping.players[1]), /stopped/);
}

async function olderHostAndConfig(): Promise<void> {
    // Without the host's WandLink the mode is off: no link, a clear refusal, nothing else touched.
    const h = harness({ host: false });
    assert.strictEqual(h.clashes.status().state, "off");
    await assert.rejects(h.clashes.challenge(h.players[0], h.players[1]), /HogwartsMP 1\.9/);
    assert.strictEqual(h.activities.invitations.list().length, 0);
    const off = harness({ config: { enabled: false } });
    await assert.rejects(off.clashes.challenge(off.players[0], off.players[1]), /turned off/);
    assert.deepStrictEqual(clashConfig({}).loserHealthShare, 0.25);
    assert.throws(() => clashConfig({ loserHealthShare: 1.5 }), /loserHealthShare/);
    assert.throws(() => clashConfig({ pushesToWin: 2 }), /pushesToWin/);
    assert.throws(() => clashConfig({ command: "two words" }), /command/);
    assert.strictEqual(clashConfig({ stunSeconds: 0 }).stunSeconds, 0);
}

inviteAndRefusals().then(serverDecides).then(healthAndCooldown).then(departures).then(olderHostAndConfig).then(() => console.log("hmp-duels clash tests passed"));
