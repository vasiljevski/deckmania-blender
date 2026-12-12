// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { setup, settle } from "../helpers/setup.mjs";

import { calls } from "../helpers/fixtures.mjs";

const preset = {
    name: "Move", area: "VIEW_3D", icon: "move.svg", if_condition: "is_move", script: "move()"
};

test("a tool starts inactive and assigns the matching icon for each state", async t => {
    const { button } = setup(t);
    const { fire, action } = button("tool", preset);
    await fire("onWillAppear");
    assert.deepEqual(calls(action.setState), [[0]]);
    assert.deepEqual(calls(action.setImage).map(([path, options]) => [path, options.state]), [
        ["./ui/libs/tool/icons/default/move.svg", 0], ["./ui/libs/tool/icons/on/move.svg", 1]
    ]);
});

test("applying a preset replaces stale settings, title and registered condition", async t => {
    const { button, messages } = setup(t);
    const { fire, action } = button("tool");
    await fire("onDidReceiveSettings", { settings: { name: "Old", preset: JSON.stringify(preset) } });
    t.mock.timers.tick(400);
    assert.deepEqual(calls(action.setSettings), [[preset]]);
    assert.deepEqual(calls(action.setTitle), [["Move"]]);
    assert.deepEqual(messages[0].data.tool.settings, { area: "VIEW_3D", if_condition: "is_move" });
});

test("pressing a tool sends its script", async t => {
    const { button, messages } = setup(t);
    await button("tool", preset).fire("onKeyDown");
    assert.deepEqual(messages, [{ event: "tool", id: "tool", data: { script: "move()" } }]);
});

test("tool feedback highlights active IDs, clears inactive tools and leaves other keys alone", async t => {
    const { button, receive } = setup(t);
    const move = button("tool", preset, "move");
    const scale = button("tool", { icon: "scale.svg" }, "scale");
    const other = button("switch");
    for (const key of [move, scale, other]) await key.fire("onWillAppear");
    for (const data of [["move"], ["scale"], []]) {
        receive("updateStreamdeck", [{ event: "update_tool", data }]);
        await settle();
    }
    assert.deepEqual(calls(move.action.setState), [[0], [1], [0], [0]]);
    assert.deepEqual(calls(scale.action.setState), [[0], [0], [1], [0]]);
    assert.deepEqual(calls(other.action.setState), []);
});

test("manual edits after a preset replace both the script and the active tool check", async t => {
    const { button, messages } = setup(t);
    const { fire } = button("tool");
    await fire("onDidReceiveSettings", { settings: { preset: JSON.stringify(preset) } });
    await fire("onDidReceiveSettings", { settings: {
        ...preset, script: "custom_move()", if_condition: "is_custom"
    } });
    await fire("onKeyDown");
    t.mock.timers.tick(400);
    assert.deepEqual(messages[0], { event: "tool", id: "tool", data: { script: "custom_move()" } });
    assert.equal(messages[1].data.tool.settings.if_condition, "is_custom");
});
