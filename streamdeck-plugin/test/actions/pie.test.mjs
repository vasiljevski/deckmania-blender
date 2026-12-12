// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { setup, settle } from "../helpers/setup.mjs";

import { calls } from "../helpers/fixtures.mjs";

test("pie menu opens with configuration and closes using the same key ID", async t => {
    const { button, messages } = setup(t);
    const settings = { area: "VIEW_3D", name: "Shading", config: "[]" };
    const { fire } = button("pie", settings, "menu");
    await fire("onKeyDown");
    await fire("onKeyUp");
    assert.deepEqual(messages, [
        { event: "pie", id: "menu", data: { ...settings, keyEvent: "keyDown" } },
        { event: "pie", id: "menu", data: { keyEvent: "keyUp" } }
    ]);
});

test("pie defaults to the cursor area and empty menu", async t => {
    const { button, messages } = setup(t);
    await button("pie").fire("onKeyDown");
    assert.deepEqual(messages[0].data, { keyEvent: "keyDown", area: "CURSOR", config: "", name: "" });
});

test("pie configuration is registered for Blender and title tracks feedback", async t => {
    const { button, receive, messages } = setup(t);
    const settings = { name: "Mode", config: "[]", prop: "obj.mode", propScript: "obj = bpy.context.object" };
    const { fire, action } = button("pie", settings);
    await fire("onWillAppear");
    t.mock.timers.tick(400);
    assert.deepEqual(messages[0].data.pie.settings, { area: "CURSOR", ...settings });
    receive("updateStreamdeck", [{ event: "update_pie", data: { id: "pie", value: "Mode EDIT" } }]);
    await settle();
    assert.deepEqual(calls(action.setTitle), [["Mode"], ["Mode EDIT"]]);
});
