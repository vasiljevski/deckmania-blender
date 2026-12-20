// SPDX-License-Identifier: GPL-3.0-or-later
import { EventEmitter } from "node:events";

export function mockStreamDeck(t) {
    const devices = new EventEmitter();
    const system = new EventEmitter();
    const visible = new Map();
    const actions = new Map();
    const switches = t.mock.fn();
    const errors = t.mock.fn();
    const noop = () => {};
    const sdk = {
        connect: noop,
        logger: { info: noop, warn: noop, error: errors, setLevel: noop },
        profiles: { switchToProfile: switches },
        devices: {
            onDeviceDidConnect: cb => devices.on("connect", cb),
            onDeviceDidDisconnect: cb => devices.on("disconnect", cb)
        },
        system: {
            onApplicationDidLaunch: cb => system.on("launch", cb),
            onApplicationDidTerminate: cb => system.on("terminate", cb)
        },
        actions: {
            find: predicate => [...visible.values()].find(predicate),
            registerAction: handler => actions.set(handler.constructor.uuid, handler)
        }
    };
    const exports = {
        default: sdk, SingletonAction: class {},
        LogLevel: { WARN: "warn", INFO: "info", DEBUG: "debug", TRACE: "trace" },
        action: ({ UUID }) => target => { target.uuid = UUID; },
        Target: { HardwareAndSoftware: 0 }
    };

    function button(kind, settings = {}, id = kind) {
        const manifestId = "com.deckmania.blender." + kind;
        const handler = actions.get(manifestId);
        const payload = { settings: structuredClone(settings) };
        const action = {
            device: { id: "deck" }, manifestId, id, coordinates: { column: 1, row: 0 },
            isKey: () => kind !== "dial", isDial: () => kind === "dial",
            setSettings: t.mock.fn(next => { payload.settings = structuredClone(next); }),
            setTitle: t.mock.fn(), setImage: t.mock.fn(), setState: t.mock.fn(),
            setFeedback: t.mock.fn(), showAlert: t.mock.fn(), showOk: t.mock.fn()
        };
        visible.set(id, action);
        async function fire(method, extra = {}) {
            if (method === "onWillDisappear") visible.delete(id);
            if (extra.settings) payload.settings = structuredClone(extra.settings);
            await handler[method]({ action, payload: structuredClone({ ...payload, ...extra }) });
        }
        return { action, fire };
    }

    return {
        sdk: exports, button, switches, errors, system,
        connect: (id, type) => devices.emit("connect", { device: { id, name: id, type, isConnected: true } }),
        disconnect: id => devices.emit("disconnect", { device: { id } })
    };
}
