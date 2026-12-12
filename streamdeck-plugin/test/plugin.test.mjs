// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { mock, test } from "node:test";
import ts from "typescript";

// The plugin uses decorators and extensionless imports. Compile only its source.
const source = new URL("../src/", import.meta.url).href;
registerHooks({
    resolve(specifier, context, next) {
        if (context.parentURL?.startsWith(source) && specifier.startsWith(".")) {
            return next(specifier + ".ts", context);
        }
        return next(specifier, context);
    },
    load(url, context, next) {
        if (!url.startsWith(source) || !url.endsWith(".ts")) return next(url, context);
        const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
            compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
        });
        return { shortCircuit: true, source: outputText, format: "module" };
    }
});

const noop = () => {};
const devices = new EventEmitter();
const server = new EventEmitter();
const visible = [];
const switches = mock.fn();
const errors = mock.fn();
const actions = new Map();
const sdk = {
    connect: noop,
    logger: { info: noop, warn: noop, error: errors, setLevel: noop },
    profiles: { switchToProfile: switches },
    devices: {
        onDeviceDidConnect: cb => devices.on("connect", cb),
        onDeviceDidDisconnect: cb => devices.on("disconnect", cb)
    },
    system: { onApplicationDidLaunch: noop, onApplicationDidTerminate: noop },
    actions: {
        find: predicate => visible.find(predicate),
        registerAction: action => actions.set(action.constructor.name, action)
    }
};
mock.module("@elgato/streamdeck", {
    defaultExport: sdk,
    namedExports: { SingletonAction: class {}, action: () => noop, Target: {}, LogLevel: {} }
});
mock.module("ws", {
    defaultExport: {},
    namedExports: { WebSocketServer: class { constructor() { return server; } } }
});

const models = { mini: "GAI9901", xl: "GAT9901" };
const scan = mock.fn(async () => Object.keys(models).map(name => ({ name, isDirectory: () => true })));
mock.module("os", { namedExports: { platform: () => "win32", homedir: () => "/test" } });
mock.module("fs/promises", { namedExports: {
    readdir: scan,
    readFile: async path => {
        const name = path.includes("mini") ? "mini" : "xl";
        return JSON.stringify({
            Device: { Model: models[name] },
            InstalledByPluginUUID: "com.deckmania.blender",
            PreconfiguredName: name,
            Pages: { Pages: Array(name === "mini" ? 2 : 8).fill("") }
        });
    }
} });

await import("../src/plugin.ts");
const { update_profile, update_profiles_list } = await import("../src/profiles.ts");
const { bridge_emitter, buttons_add, buttons_remove, buttons_get } = await import("../src/shared.ts");
const connect = (id, type) => devices.emit("connect", { device: { id, name: id, type, isConnected: true } });
const disconnect = id => devices.emit("disconnect", { device: { id } });

test("page fallback stays local to the shorter profile", async () => {
    switches.mock.resetCalls();
    connect("mini", 1);
    connect("xl", 2);
    await update_profile(5);
    assert.deepEqual(switches.mock.calls.map(c => c.arguments), [["mini", "mini", 0], ["xl", "xl", 5]]);
    disconnect("mini");
    disconnect("xl");
});

test("repeated connections replace devices and disconnects stop switching", async () => {
    switches.mock.resetCalls();
    connect("deck", 1);
    connect("deck", 2);
    await update_profile(1);
    disconnect("deck");
    await update_profile(1);
    assert.deepEqual(switches.mock.calls.map(c => c.arguments), [["deck", "xl", 1]]);
});

test("concurrent refreshes share a scan and page changes reuse it", async () => {
    connect("deck", 1);
    scan.mock.resetCalls();
    await Promise.all([update_profiles_list(), update_profiles_list(), update_profile(0)]);
    await update_profile(1);
    assert.equal(scan.mock.callCount(), 1);
    await update_profiles_list();
    assert.equal(scan.mock.callCount(), 2);
    disconnect("deck");
});

test("stale and malformed feedback is skipped and SDK rejections are logged", async () => {
    const client = new EventEmitter();
    server.emit("connection", client);
    const setState = mock.fn(async () => { throw new Error("gone"); });
    visible.push({ id: "key", isKey: () => true, setState });
    errors.mock.resetCalls();
    client.emit("message", JSON.stringify({ event: "updateStreamdeck", data: [
        { event: "update_switch", data: { id: "gone", value: 1 } },
        { event: "update_switch", data: { id: "key", value: 3 } },
        { event: "update_switch", data: { id: "key", value: 0 } }
    ] }));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(setState.mock.calls.map(c => c.arguments), [[0]]);
    assert.equal(errors.mock.callCount(), 1);
    assert.equal(errors.mock.calls[0].arguments.at(-1).message, "gone");
    visible.length = 0;
});

test("button logs wait until 400 ms after the last change", t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const logs = [];
    const capture = (event, data) => logs.push([event, Object.keys(data)]);
    bridge_emitter.on("send_to_blender", capture);
    t.after(() => bridge_emitter.off("send_to_blender", capture));
    buttons_add("deck", "old", undefined, "script", {});
    t.mock.timers.tick(300);
    buttons_remove("old");
    t.mock.timers.tick(399);
    assert.deepEqual(logs, []);
    t.mock.timers.tick(1);
    assert.deepEqual(logs, [["log_buttons", []]]);
});

test("dial taps survive subsequent full button logs and wrap to zero", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const dial = actions.get("Dial");
    const payload = { settings: { index: "0", config: JSON.stringify([{ title: "X" }, { title: "Y" }]) } };
    const action = {
        device: { id: "deck" }, manifestId: "com.deckmania.blender.dial", id: "dial",
        setTitle: noop, setSettings: settings => { payload.settings = settings; }
    };
    const ev = { action, payload };
    await dial.onWillAppear(ev);
    await dial.onTouchTap(ev);
    const logs = [];
    const capture = (event, data) => {
        if (event === "log_buttons") logs.push(data.dial.settings.index);
    };
    bridge_emitter.on("send_to_blender", capture);
    t.after(() => bridge_emitter.off("send_to_blender", capture));
    buttons_add("deck", "other", undefined, "script", {});
    t.mock.timers.tick(400);
    assert.deepEqual(logs, [1]);
    assert.equal(payload.settings.index, "1");
    await dial.onTouchTap(ev);
    assert.equal(buttons_get().dial.settings.index, 0);
    bridge_emitter.off("send_to_blender", capture);
    buttons_remove("dial");
    buttons_remove("other");
    t.mock.timers.tick(400);
});
