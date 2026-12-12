// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { setup, settle } from "../helpers/setup.mjs";

import { calls } from "../helpers/fixtures.mjs";

test("dialog defaults are supplied for a new key", async t => {
    const { button, messages } = setup(t);
    await button("dialog").fire("onKeyDown");
    assert.deepEqual(messages, [{ event: "dialog", id: "dialog", data: {
        close: false, width: 300, area: "CURSOR", config: "", pre_script: "", post_script: ""
    } }]);
});

test("custom width, close policy, layout and scripts reach Blender unchanged", async t => {
    const { button, messages } = setup(t);
    const settings = {
        width: 450, close: true, area: "VIEW_3D", config: "[]", pre_script: "start()", post_script: "end()"
    };
    await button("dialog", settings).fire("onKeyDown");
    assert.deepEqual(messages[0].data, settings);
});

test("dialog registration keeps property checks and feedback replaces the initial title", async t => {
    const { button, messages, receive } = setup(t);
    const settings = { name: "Frame", propScript: "s = bpy.context.scene", prop: "s.frame_current" };
    const { action, fire } = button("dialog", settings);
    await fire("onWillAppear");
    t.mock.timers.tick(400);
    assert.deepEqual(messages[0].data.dialog.settings, { area: "CURSOR", ...settings });
    receive("updateStreamdeck", [{ event: "update_dialog", data: { id: "dialog", value: "Frame 7" } }]);
    await settle();
    assert.deepEqual(calls(action.setTitle), [["Frame"], ["Frame 7"]]);
});
