// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { setup } from "../helpers/setup.mjs";

for (const focus of [undefined, "VIEW_3D"]) {
    test("script press sends " + (focus ?? "default") + " focus and preserves Python text", async t => {
        const { button, messages } = setup(t);
        const script = "import bpy\nbpy.ops.object.select_all()";
        await button("script", { script, focus, area: "CURSOR" }).fire("onKeyDown");
        assert.deepEqual(messages, [{ event: "script", id: "script", data: { script, focus: focus ?? "None" } }]);
    });
}

test("button logs expose the selected area without the executable script", async t => {
    const { button, messages } = setup(t);
    await button("script", { area: "IMAGE_EDITOR", script: "run()" }).fire("onWillAppear");
    t.mock.timers.tick(400);
    assert.deepEqual(messages[0].data.script.settings, { area: "IMAGE_EDITOR" });
});
