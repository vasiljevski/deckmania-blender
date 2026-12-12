// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { setup, settle } from "../helpers/setup.mjs";

import { calls } from "../helpers/fixtures.mjs";

for (const [state, script] of [[0, "enable()"], [1, "disable()"]]) {
    test("a switch in state " + state + " runs the matching transition", async t => {
        const { button, messages } = setup(t);
        const settings = { if_off_code: "enable()", if_on_code: "disable()" };
        await button("switch", settings).fire("onKeyDown", { state });
        assert.deepEqual(messages, [{ event: "switch", id: "switch", data: { script } }]);
    });
}

test("switch registration carries the Blender state expression", async t => {
    const { button, messages } = setup(t);
    const settings = { stateScript: "scene = bpy.context.scene", stateVar: "scene.use_nodes" };
    await button("switch", settings).fire("onWillAppear");
    t.mock.timers.tick(400);
    assert.deepEqual(messages[0].data.switch.settings, { area: "CURSOR", ...settings });
});

test("Blender can turn a visible switch on and off", async t => {
    const { button, receive } = setup(t);
    const { action } = button("switch");
    for (const value of [1, 0]) {
        receive("updateStreamdeck", [{ event: "update_switch", data: { id: "switch", value } }]);
    }
    await settle();
    assert.deepEqual(calls(action.setState), [[1], [0]]);
});
