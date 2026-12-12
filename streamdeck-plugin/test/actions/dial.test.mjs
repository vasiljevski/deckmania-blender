// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { setup, settle } from "../helpers/setup.mjs";

import { calls, dialSettings, slots } from "../helpers/fixtures.mjs";

test("registration publishes both Blender checks and the selected slot", async t => {
    const { button, messages } = setup(t);
    const { action, fire } = button("dial", dialSettings);
    await fire("onWillAppear");
    t.mock.timers.tick(400);
    assert.deepEqual(calls(action.setTitle), [["1|2 X"]]);
    assert.deepEqual(messages[0].data.dial.settings, {
        area: "CURSOR", index: 0,
        checks: slots.map(({ check, checkValue }) => ({ check, checkValue }))
    });
});

for (const index of [undefined, "-1", "2", "invalid"]) {
    test("index " + index + " is normalized to the first slot", async t => {
        const { button } = setup(t);
        const { action, fire } = button("dial", { ...dialSettings, index });
        await fire("onWillAppear");
        assert.deepEqual(calls(action.setSettings), [[dialSettings]]);
        assert.deepEqual(calls(action.setTitle), [["1|2 X"]]);
    });
}

test("a tap immediately notifies Blender and later full logs preserve the selected slot", async t => {
    const { button, messages } = setup(t);
    const { action, fire } = button("dial", dialSettings);
    await fire("onWillAppear");
    await fire("onTouchTap");
    assert.deepEqual(messages, [{ event: "dial", data: { event: "onTouch", index: 1 }, id: "dial" }]);
    assert.equal(calls(action.setSettings)[0][0].index, "1");
    assert.deepEqual(calls(action.setTitle).at(-1), ["2|2 Y"]);
    await button("script").fire("onWillAppear");
    t.mock.timers.tick(400);
    assert.equal(messages[1].event, "log_buttons");
    assert.equal(messages[1].data.dial.settings.index, 1);
    await fire("onTouchTap");
    assert.deepEqual(messages.at(-1).data, { event: "onTouch", index: 0 });
    assert.equal(calls(action.setSettings).at(-1)[0].index, "0");
});

for (const ticks of [1, -1, 4]) {
    test("rotation forwards signed tick count " + ticks + " to the selected script", async t => {
        const { button, messages } = setup(t);
        await button("dial", { ...dialSettings, index: "1" }).fire("onDialRotate", { ticks });
        assert.deepEqual(messages, [{
            id: "dial", event: "dial",
            data: { event: "scroll", script: "ticks = " + ticks + "\nlocation.y += ticks\n" }
        }]);
    });
}

test("a press after a tap uses the new slot's script", async t => {
    const { button, messages } = setup(t);
    const { fire } = button("dial", dialSettings);
    await fire("onWillAppear");
    await fire("onTouchTap");
    await fire("onDialUp");
    assert.deepEqual(messages.at(-1), {
        id: "dial", event: "dial", data: { event: "onPress", onPress: "location.y = 0" }
    });
});

test("reducing the slot count resets the index and removes the title prefix", async t => {
    const { button, messages } = setup(t);
    const { action, fire } = button("dial", { ...dialSettings, index: "1" });
    await fire("onWillAppear");
    await fire("onDidReceiveSettings", { settings: { index: "1", config: JSON.stringify([slots[0]]) } });
    t.mock.timers.tick(400);
    assert.deepEqual(calls(action.setTitle).at(-1), ["X"]);
    assert.equal(messages[0].data.dial.settings.index, 0);
    assert.equal(messages[0].data.dial.settings.checks.length, 1);
});

for (const config of ["", "[]", "{"]) {
    test("no dial commands or registration for config " + JSON.stringify(config), async t => {
        const { button, messages } = setup(t);
        const { fire } = button("dial", { config });
        for (const event of ["onWillAppear", "onDialRotate", "onDialUp", "onTouchTap"]) await fire(event);
        t.mock.timers.tick(400);
        assert.deepEqual(messages, []);
    });
}

test("Blender updates the dial display value", async t => {
    const { button, receive } = setup(t);
    const { action } = button("dial", dialSettings);
    receive("updateStreamdeck", [{ event: "update_dial", data: { id: "dial", value: "12.5" } }]);
    await settle();
    assert.deepEqual(calls(action.setFeedback), [[{ value: "12.5" }]]);
});

test("tapping one dial leaves the other dial's script and displayed slot unchanged", async t => {
    const { button, messages } = setup(t);
    const first = button("dial", dialSettings, "first");
    const second = button("dial", dialSettings, "second");
    await first.fire("onWillAppear");
    await second.fire("onWillAppear");
    await first.fire("onTouchTap");
    await second.fire("onDialUp");
    assert.deepEqual(messages.at(-1), {
        id: "second", event: "dial", data: { event: "onPress", onPress: slots[0].onPress }
    });
    assert.deepEqual(calls(second.action.setTitle), [["1|2 X"]]);
    t.mock.timers.tick(400);
    const log = messages.at(-1).data;
    assert.equal(log.first.settings.index, 1);
    assert.equal(log.second.settings.index, 0);
});

test("a failed settings write leaves the dial on its previous slot and a retry succeeds", async t => {
    const { button, messages } = setup(t);
    const { action, fire } = button("dial", dialSettings);
    await fire("onWillAppear");
    action.setSettings.mock.mockImplementationOnce(async () => { throw new Error("busy"); });
    await fire("onTouchTap");
    assert.deepEqual(messages, []);
    assert.deepEqual(calls(action.setTitle), [["1|2 X"]]);
    t.mock.timers.tick(400);
    assert.equal(messages[0].data.dial.settings.index, 0);
    await fire("onTouchTap");
    assert.deepEqual(messages[1].data, { event: "onTouch", index: 1 });
});

for (const config of ["[]", "", undefined]) {
    test("clearing a registered dial removes its checks with config " + JSON.stringify(config), async t => {
        const { button, messages, receive } = setup(t);
        const { fire } = button("dial", dialSettings);
        await fire("onWillAppear");
        await button("script").fire("onWillAppear");
        t.mock.timers.tick(400);
        const initial = messages[0].data;
        assert.equal(initial.dial.settings.checks.length, 2);

        await fire("onDidReceiveSettings", { settings: { config } });
        t.mock.timers.tick(400);
        assert.deepEqual(messages[1], { event: "log_buttons", id: null, data: { script: initial.script } });
        receive("getButtonsLog", {});
        assert.deepEqual(messages[2], messages[1]);

        await fire("onDidReceiveSettings", { settings: dialSettings });
        t.mock.timers.tick(400);
        assert.deepEqual(messages[3].data, initial);
    });
}
