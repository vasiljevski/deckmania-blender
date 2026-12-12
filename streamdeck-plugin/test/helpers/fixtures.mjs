// SPDX-License-Identifier: GPL-3.0-or-later
export function profile(name, pages = 6, model = "GAI9901", owner = "com.deckmania.blender") {
    return JSON.stringify({
        Device: { Model: model },
        InstalledByPluginUUID: owner,
        PreconfiguredName: name,
        Pages: { Pages: Array(pages).fill("") }
    });
}

export const slots = ["X", "Y"].map(axis => {
    const property = "location." + axis.toLowerCase();
    return {
        title: axis,
        check: "location = bpy.context.object.location",
        checkValue: property,
        onRotate: property + " += ticks",
        onPress: property + " = 0"
    };
});

export const dialSettings = { config: JSON.stringify(slots), index: "0" };
export const calls = fn => fn.mock.calls.map(call => call.arguments);
