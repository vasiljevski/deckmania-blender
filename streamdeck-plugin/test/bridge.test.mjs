// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { setup, settle } from "./helpers/setup.mjs";

test("the WebSocket server binds only to localhost", t => {
    const { server } = setup(t);
    assert.deepEqual(server.options, { host: "127.0.0.1", port: 8080 });
});

test("an inactive Blender receives no key events", async t => {
    const { button, messages } = setup(t, { active: false });
    await button("script", { script: "run()" }).fire("onKeyDown");
    assert.deepEqual(messages, []);
});

test("getButtonsLog activates the connection and returns the entire snapshot", async t => {
    const { button, messages, receive } = setup(t, { active: false });
    await button("script").fire("onWillAppear");
    receive("getButtonsLog", {});
    assert.deepEqual(messages, [{
        event: "log_buttons", id: null, data: { script: {
            id: "script", deviceId: "deck", type: "com.deckmania.blender.script",
            coords: { column: 1, row: 0 }, settings: { area: "CURSOR" }
        } }
    }]);
});

test("diagnostic pings receive a pong with the request ID and listening port", async t => {
    const { receive, messages } = setup(t);
    receive("diagnostic_ping", { request_id: "check-1" });
    assert.deepEqual(messages, [{
        event: "diagnostic_pong",
        data: { request_id: "check-1", port: 8080 },
    }]);
});

test("key presses reach every open client with the correct action ID", async t => {
    const { button, addClient, messages } = setup(t);
    const second = addClient();
    const closing = addClient(2);
    const connecting = addClient(0);
    const data = { script: 'print("mesh")\n', focus: "VIEW_3D" };
    await button("script", data, "key-7").fire("onKeyDown");
    assert.deepEqual(messages, [{ event: "script", id: "key-7", data }]);
    assert.deepEqual(second.messages, messages);
    assert.deepEqual(closing.messages, []);
    assert.deepEqual(connecting.messages, []);
});

test("presses while disconnected are dropped and a new client gets only new events", async t => {
    const { button, close, addClient, messages } = setup(t);
    const key = button("script", { script: "run()" });
    close();
    await key.fire("onKeyDown");
    const replacement = addClient();
    await key.fire("onKeyDown");
    assert.deepEqual(messages, []);
    assert.equal(replacement.messages.length, 1);
    assert.equal(replacement.messages[0].data.script, "run()");
});

test("losing focus suppresses actions until Blender becomes active", async t => {
    const { button, receive, messages } = setup(t);
    const key = button("script");
    receive("isBlenderActive", { state: false });
    await key.fire("onKeyDown");
    assert.deepEqual(messages, []);
    receive("isBlenderActive", { state: true });
    await key.fire("onKeyDown");
    assert.equal(messages.length, 1);
});

test("bad JSON, unknown events and invalid payloads do not break subsequent feedback", async t => {
    const { raw, receive, button } = setup(t);
    const { action } = button("switch");
    raw("{");
    raw("null");
    receive("unknown", {});
    receive("updateStreamdeck", {});
    receive("updateStreamdeck", [null, { event: "update_switch", data: { id: "switch", value: 1 } }]);
    await settle();
    assert.deepEqual(action.setState.mock.calls.map(c => c.arguments), [[1]]);
});

test("stale actions and invalid states are skipped, rejected SDK updates are logged", async t => {
    const { receive, button, errors } = setup(t);
    const { action } = button("switch");
    action.setState.mock.mockImplementation(async () => { throw new Error("gone"); });
    receive("updateStreamdeck", [
        { event: "update_switch", data: { id: "gone", value: 1 } },
        { event: "update_switch", data: { id: "switch", value: 3 } },
        { event: "update_switch", data: { id: "switch", value: 0 } }
    ]);
    await settle();
    assert.deepEqual(action.setState.mock.calls.map(c => c.arguments), [[0]]);
    assert.equal(errors.mock.callCount(), 1);
    assert.equal(errors.mock.calls[0].arguments.at(-1).message, "gone");
});

test("feedback for the wrong controller is ignored", async t => {
    const { receive, button } = setup(t);
    const dial = button("dial").action;
    const key = button("switch").action;
    receive("updateStreamdeck", [
        { event: "update_switch", data: { id: "dial", value: 1 } },
        { event: "update_dial", data: { id: "switch", value: "30" } }
    ]);
    await settle();
    assert.equal(dial.setState.mock.callCount(), 0);
    assert.equal(key.setFeedback.mock.callCount(), 0);
});

test("alerts reach both controller types, OK only reaches keys", async t => {
    const { receive, button } = setup(t);
    const dial = button("dial").action;
    const key = button("script").action;
    for (const value of ["alert", "ok"]) {
        receive("updateStreamdeck", [dial, key].map(({ id }) => ({ event: "button_show", data: { id, value } })));
    }
    await settle();
    assert.equal(dial.showAlert.mock.callCount(), 1);
    assert.equal(key.showAlert.mock.callCount(), 1);
    assert.equal(key.showOk.mock.callCount(), 1);
    assert.equal(dial.showOk.mock.callCount(), 0);
});

test("invalid focus or page requests cannot activate an idle connection", async t => {
    const { receive, button, messages, scan } = setup(t, { active: false });
    receive("isBlenderActive", { state: "false" });
    for (const page of [-1, 0.5, "1", undefined]) receive("openPage", { page });
    await button("script").fire("onKeyDown");
    assert.deepEqual(messages, []);
    assert.equal(scan.mock.callCount(), 0);
});

test("openPage reactivates Blender and schedules a fresh button log", async t => {
    const { receive, messages } = setup(t, { active: false });
    receive("openPage", { page: 0 });
    await settle();
    t.mock.timers.tick(400);
    assert.deepEqual(messages, [{ event: "log_buttons", data: {}, id: null }]);
});

test("a failed feedback update does not suppress later updates in the same frame", async t => {
    const { button, receive, errors } = setup(t);
    const broken = button("switch", {}, "broken").action;
    const healthy = button("switch", {}, "healthy").action;
    broken.setState.mock.mockImplementationOnce(async () => { throw new Error("gone"); });
    receive("updateStreamdeck", [
        { event: "update_switch", data: { id: "broken", value: 1 } },
        { event: "update_switch", data: { id: "healthy", value: 0 } }
    ]);
    await settle();
    assert.equal(errors.mock.callCount(), 1);
    assert.deepEqual(healthy.setState.mock.calls.map(c => c.arguments), [[0]]);
});

test("focus loss drops pending logs and a new connection can request the latest settings", async t => {
    const { button, receive, messages, close, addClient } = setup(t);
    const key = button("script");
    await key.fire("onWillAppear");
    receive("isBlenderActive", { state: false });
    await key.fire("onDidReceiveSettings", { settings: { area: "IMAGE_EDITOR" } });
    t.mock.timers.tick(400);
    assert.deepEqual(messages, []);
    close();
    const next = addClient();
    next.receive("getButtonsLog", {});
    assert.equal(next.messages.length, 1);
    assert.equal(next.messages[0].event, "log_buttons");
    assert.deepEqual(next.messages[0].data.script.settings, { area: "IMAGE_EDITOR" });
});

test("late feedback cannot update a key after it disappears", async t => {
    const { button, receive, errors } = setup(t);
    const key = button("switch");
    await key.fire("onWillAppear");
    await key.fire("onWillDisappear");
    receive("updateStreamdeck", [{ event: "update_switch", data: { id: "switch", value: 1 } }]);
    await settle();
    assert.equal(key.action.setState.mock.callCount(), 0);
    assert.equal(errors.mock.callCount(), 0);
});
