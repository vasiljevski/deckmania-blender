// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { isActionUpdate } from "../src/protocol.ts";

const feedback = value => ({ id: "key", value });
for (const [event, valid, invalid] of [
    ["update_tool", [[], ["a", "b"]], [["a", 1], "a", {}]],
    ["update_switch", [feedback(0), feedback(1)], [feedback(2), feedback(true), feedback("1")]],
    ["button_show", [feedback("ok"), feedback("alert")], [feedback("error"), feedback(1)]],
    ["update_pie", [feedback("Mode")], [feedback(null), feedback(1)]],
    ["update_dialog", [feedback("")], [feedback(false), feedback([])]],
    ["update_dial", [feedback("12.5")], [feedback(12.5), feedback({})]]
]) {
    test(event + " accepts Blender payloads", () => {
        for (const data of valid) assert.equal(isActionUpdate({ event, data }), true, JSON.stringify(data));
    });

    test(event + " rejects missing fields and incorrect types", () => {
        for (const data of [...invalid, null, undefined, { id: "key" }, { value: "ok" }, { id: 2, value: "ok" }]) {
            assert.equal(isActionUpdate({ event, data }), false, JSON.stringify(data));
        }
    });
}

test("invalid envelopes and unknown event names are ignored", () => {
    for (const item of [null, 1, [], {}, { data: feedback(1) }, { event: "other", data: feedback("value") }]) {
        assert.equal(isActionUpdate(item), false);
    }
});
