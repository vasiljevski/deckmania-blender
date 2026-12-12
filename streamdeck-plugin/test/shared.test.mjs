// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { setup } from "./helpers/setup.mjs";

import { dialSettings } from "./helpers/fixtures.mjs";

test("button logs wait until 400 ms after the last change", async t => {
    const { button, messages } = setup(t);
    const { fire } = button("script");
    await fire("onWillAppear");
    t.mock.timers.tick(300);
    await fire("onWillDisappear");
    t.mock.timers.tick(399);
    assert.deepEqual(messages, []);
    t.mock.timers.tick(1);
    assert.deepEqual(messages, [{ event: "log_buttons", id: null, data: {} }]);
    t.mock.timers.tick(400);
    assert.equal(messages.length, 1);
});

test("a burst across keys sends only the final collection", async t => {
    const { button, messages } = setup(t);
    const old = button("script");
    await old.fire("onWillAppear");
    t.mock.timers.tick(200);
    await button("switch").fire("onWillAppear");
    await old.fire("onWillDisappear");
    await button("dialog").fire("onWillAppear");
    t.mock.timers.tick(400);
    assert.equal(messages.length, 1);
    assert.deepEqual(Object.keys(messages[0].data).sort(), ["dialog", "switch"]);
});

for (const kind of ["script", "tool", "switch", "dial", "dialog", "pie"]) {
    test(kind + " registers, updates in place and unregisters on disappearance", async t => {
        const { button, messages } = setup(t);
        const settings = kind === "dial" ? dialSettings : {};
        const { fire } = button(kind, settings, "key");
        await fire("onWillAppear");
        t.mock.timers.tick(400);
        assert.equal(messages[0].data.key.type, "com.deckmania.blender." + kind);
        assert.equal(messages[0].data.key.settings.area, "CURSOR");
        await fire("onDidReceiveSettings", { settings: { ...settings, area: "VIEW_3D" } });
        t.mock.timers.tick(400);
        assert.deepEqual(Object.keys(messages[1].data), ["key"]);
        assert.equal(messages[1].data.key.settings.area, "VIEW_3D");
        await fire("onWillDisappear");
        t.mock.timers.tick(400);
        assert.deepEqual(messages[2].data, {});
    });
}
