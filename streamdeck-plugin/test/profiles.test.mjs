// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { setup, settle } from "./helpers/setup.mjs";

import { calls, profile } from "./helpers/fixtures.mjs";

function withDeck(t, options) {
    const env = setup(t, options);
    env.manifests.set("mini", profile("mini", 2));
    env.manifests.set("xl", profile("xl", 8, "GAT9901"));
    env.connect("deck", 1);
    return env;
}

test("page fallback stays local to the shorter profile", async t => {
    const { connect, profiles, switches } = withDeck(t);
    connect("large", 2);
    await profiles.update_profile(5);
    assert.deepEqual(calls(switches), [["deck", "mini", 0], ["large", "xl", 5]]);
});

test("repeated connections replace devices and disconnects stop switching", async t => {
    const { connect, disconnect, profiles, switches } = withDeck(t);
    connect("deck", 2);
    await profiles.update_profile(1);
    disconnect("deck");
    await profiles.update_profile(1);
    assert.deepEqual(calls(switches), [["deck", "xl", 1]]);
});

test("concurrent refreshes share one scan and later page switches reuse the results", async t => {
    const { profiles, scan, switches } = withDeck(t);
    await Promise.all([profiles.update_profiles_list(), profiles.update_profiles_list(), profiles.update_profile(0)]);
    await profiles.update_profile(1);
    assert.equal(scan.mock.callCount(), 1);
    assert.deepEqual(calls(switches), [["deck", "mini", 0], ["deck", "mini", 1]]);
});

test("refresh publishes modified page counts and names to subsequent switches", async t => {
    const { profiles, switches, manifests, scan } = withDeck(t);
    await profiles.update_profile(2);
    manifests.set("mini", profile("expanded", 3));
    await profiles.update_profiles_list();
    await profiles.update_profile(2);
    assert.equal(scan.mock.callCount(), 2);
    assert.deepEqual(calls(switches), [["deck", "mini", 0], ["deck", "expanded", 2]]);
});

test("refresh discovers added profiles and drops removed ones", async t => {
    const { profiles, switches, manifests } = withDeck(t);
    await profiles.update_profile(1);
    manifests.delete("mini");
    await profiles.update_profiles_list();
    await profiles.update_profile(1);
    assert.equal(switches.mock.callCount(), 1);
    manifests.set("new", profile("replacement"));
    await profiles.update_profiles_list();
    await profiles.update_profile(1);
    assert.deepEqual(calls(switches).at(-1), ["deck", "replacement", 1]);
});

test("connecting a new device invalidates the cache", async t => {
    const { profiles, switches, manifests, connect } = withDeck(t);
    await profiles.update_profile(0);
    manifests.set("xl", profile("new-xl", 8, "GAT9902"));
    connect("large", 2);
    await profiles.update_profile(2);
    assert.deepEqual(calls(switches).at(-1), ["large", "new-xl", 2]);
});

test("failed refresh retains the last complete profile list", async t => {
    const { profiles, switches, scan, errors } = withDeck(t);
    await profiles.update_profile(0);
    scan.mock.mockImplementationOnce(async () => { throw new Error("offline"); });
    await profiles.update_profiles_list();
    await profiles.update_profile(1);
    assert.equal(errors.mock.callCount(), 1);
    assert.equal(scan.mock.callCount(), 2);
    assert.deepEqual(calls(switches).at(-1), ["deck", "mini", 1]);
});

test("missing profile directory is retried on the next page request", async t => {
    const { profiles, scan, switches } = withDeck(t);
    scan.mock.mockImplementationOnce(async () => { throw new Error("ENOENT"); });
    await profiles.update_profile(1);
    assert.equal(switches.mock.callCount(), 0);
    await profiles.update_profile(1);
    assert.deepEqual(calls(switches), [["deck", "mini", 1]]);
});

test("skip malformed and unrelated manifests and prefer the longest matching profile", async t => {
    const { manifests, profiles, switches } = withDeck(t);
    manifests.set("bad", "{");
    manifests.set("other", profile("unrelated", 30, "GAI9901", "other.plugin"));
    manifests.set("long", profile("long", 7));
    manifests.set("short", profile("short", 4));
    await profiles.update_profile(6);
    assert.deepEqual(calls(switches), [["deck", "long", 6]]);
});

test("macOS discovery uses the Stream Deck application support directory", async t => {
    const { scan, switches, profiles } = withDeck(t, { platform: "darwin" });
    await profiles.update_profile(1);
    assert.match(calls(scan)[0][0].replaceAll("\\", "/"), /Library\/Application Support\/com\.elgato\.StreamDeck\/ProfilesV2$/);
    assert.deepEqual(calls(switches), [["deck", "mini", 1]]);
});

test("null page requests from Blender select page zero", async t => {
    const { receive, switches } = withDeck(t);
    receive("openPage", { page: null });
    await settle();
    assert.deepEqual(calls(switches), [["deck", "mini", 0]]);
});

for (const last of [0, 3]) {
    test("a busy switch queues only the latest request, page " + last, async t => {
        const { receive, switches, connect, disconnect } = withDeck(t);
        disconnect("deck");
        connect("large", 2);
        const gate = Promise.withResolvers();
        switches.mock.mockImplementationOnce(() => gate.promise);
        receive("openPage", { page: 1 });
        await settle();
        receive("openPage", { page: 2 });
        receive("openPage", { page: last });
        await settle();
        assert.deepEqual(calls(switches), [["large", "xl", 1]]);
        gate.resolve();
        await settle();
        assert.deepEqual(calls(switches), [["large", "xl", 1], ["large", "xl", last]]);
    });
}

test("a rejected SDK switch releases the queue for the next page", async t => {
    const { receive, errors, switches } = withDeck(t);
    switches.mock.mockImplementationOnce(async () => { throw new Error("disconnected"); });
    receive("openPage", { page: 1 });
    receive("openPage", { page: 0 });
    await settle();
    assert.equal(errors.mock.callCount(), 1);
    assert.deepEqual(calls(switches), [["deck", "mini", 1], ["deck", "mini", 0]]);
});

test("losing Blender focus restores automatic profile selection", async t => {
    const { receive, switches } = withDeck(t);
    receive("isBlenderActive", { state: false });
    await settle();
    assert.deepEqual(calls(switches), [["deck"]]);
});

test("application launch selects page zero and termination restores automatic switching", async t => {
    const { system, switches } = withDeck(t);
    system.emit("launch");
    await settle();
    system.emit("terminate");
    await settle();
    assert.deepEqual(calls(switches), [["deck", "mini", 0], ["deck"]]);
});

test("a device that disconnects during profile discovery receives no switch", async t => {
    const { scan, disconnect, switches, receive } = withDeck(t);
    const discovery = Promise.withResolvers();
    scan.mock.mockImplementationOnce(() => discovery.promise);
    receive("openPage", { page: 1 });
    await settle();
    assert.equal(scan.mock.callCount(), 1);
    disconnect("deck");
    discovery.resolve([{ name: "mini", isDirectory: () => true }]);
    await settle();
    assert.deepEqual(calls(switches), []);
});

test("a failed switch on one device does not block the other device", async t => {
    const { switches, connect, receive, errors } = withDeck(t);
    connect("large", 2);
    switches.mock.mockImplementationOnce(async () => { throw new Error("offline"); });
    receive("openPage", { page: 4 });
    await settle();
    assert.deepEqual(calls(switches), [["deck", "mini", 0], ["large", "xl", 4]]);
    assert.equal(errors.mock.callCount(), 1);
});

test("reconnecting the same device ID picks up profiles installed while disconnected", async t => {
    const { switches, connect, disconnect, manifests, receive } = withDeck(t);
    receive("openPage", { page: 3 });
    await settle();
    disconnect("deck");
    manifests.set("mini", profile("expanded", 5));
    connect("deck", 1);
    receive("openPage", { page: 3 });
    await settle();
    assert.deepEqual(calls(switches), [["deck", "mini", 0], ["deck", "expanded", 3]]);
});

test("Mobile restores the page missed offline without switching other decks again", async t => {
    const { switches, connect, disconnect, manifests, receive } = withDeck(t);
    manifests.set("phone", profile("DeckMania Blender Mobile", 5, "VSD2/WiFi"));
    manifests.set("mini-copy", profile("DeckMania Blender Mini", 8, "VSD2/WiFi"));
    connect("phone", 3);
    receive("openPage", { page: 1 });
    await settle();
    disconnect("phone");
    receive("openPage", { page: 3 });
    await settle();
    connect("phone", 3);
    await settle();
    assert.deepEqual(calls(switches), [
        ["deck", "mini", 1], ["phone", "DeckMania Blender Mobile", 1],
        ["deck", "mini", 0], ["phone", "DeckMania Blender Mobile", 3]
    ]);
});

test("Mobile skips the Mini preset and restores page zero on a custom profile until focus loss", async t => {
    const { switches, connect, disconnect, manifests, receive } = setup(t);
    manifests.set("mini", profile("DeckMania Blender Mini", 8, "VSD2/WiFi"));
    connect("phone", 3);
    receive("openPage", { page: 0 });
    await settle();
    assert.deepEqual(calls(switches), []);
    disconnect("phone");
    manifests.set("custom", profile("custom", 4, "VSD2/WiFi"));
    connect("phone", 3);
    await settle();
    receive("isBlenderActive", { state: false });
    await settle();
    disconnect("phone");
    connect("phone", 3);
    await settle();
    assert.deepEqual(calls(switches), [["phone", "custom", 0], ["phone"]]);
});

test("losing focus cancels a queued page before the busy switch finishes", async t => {
    const { switches, receive } = withDeck(t);
    const busy = Promise.withResolvers();
    switches.mock.mockImplementationOnce(() => busy.promise);
    receive("openPage", { page: 1 });
    await settle();
    assert.deepEqual(calls(switches), [["deck", "mini", 1]]);
    receive("openPage", { page: 0 });
    receive("isBlenderActive", { state: false });
    await settle();
    assert.deepEqual(calls(switches), [["deck", "mini", 1]]);
    busy.resolve();
    await settle();
    assert.deepEqual(calls(switches), [["deck", "mini", 1], ["deck"]]);
});

test("losing focus during launch prevents a delayed switch back to page zero", async t => {
    const { system, scan, receive, switches } = withDeck(t);
    const discovery = Promise.withResolvers();
    scan.mock.mockImplementationOnce(() => discovery.promise);
    system.emit("launch");
    await settle();
    receive("isBlenderActive", { state: false });
    discovery.resolve([{ name: "mini", isDirectory: () => true }]);
    await settle();
    assert.deepEqual(calls(switches), [["deck"]]);
});
