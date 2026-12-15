// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire, registerHooks } from "node:module";
import { EventEmitter } from "node:events";
import * as path from "node:path";
import ts from "typescript";
import { mockStreamDeck } from "./mock-streamdeck.mjs";
import { mockWebSocket } from "./mock-websocket.mjs";

const sourceURL = new URL("../../src/", import.meta.url);
const source = fileURLToPath(sourceURL);
const require = createRequire(import.meta.url);

// Compile decorators once per test file. Each fixture runs those functions with
// its own module exports, so no event listeners or plugin state cross tests.
registerHooks({
    load(url, context, next) {
        if (!url.startsWith(sourceURL.href) || !url.endsWith(".ts")) return next(url, context);
        const file = fileURLToPath(url);
        const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
            fileName: basename(file),
            compilerOptions: {
                module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
                inlineSourceMap: true, inlineSources: true
            }
        });
        // Keep the wrapper on the first line so V8 can use the original line mappings.
        return {
            format: "module", shortCircuit: true,
            source: "export default function(exports, require) {" + outputText + "\n}"
        };
    }
});

function loadPlugin(dependencies) {
    const modules = new Map(Object.entries(dependencies));
    function load(file) {
        if (modules.has(file)) return modules.get(file);
        const exports = {};
        modules.set(file, exports);
        require(file).default(exports, name => {
            if (name.startsWith(".")) return load(resolve(dirname(file), name + ".ts"));
            if (!modules.has(name)) throw new Error("Missing test dependency: " + name);
            return modules.get(name);
        });
        return exports;
    }
    load(resolve(source, "plugin.ts"));
    return load(resolve(source, "profiles.ts"));
}

export const settle = () => new Promise(resolve => setImmediate(resolve));

export function setup(t, { active = true, platform = "win32" } = {}) {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { sdk, ...deck } = mockStreamDeck(t);
    const { ws, addClient } = mockWebSocket();
    const manifests = new Map();
    const access = t.mock.fn(async () => {});
    const readManifest = t.mock.fn(async file => manifests.get(basename(dirname(file))));
    const scan = t.mock.fn(async () => Array.from(manifests.keys(), name => ({
        name, isDirectory: () => true
    })));
    const profiles = loadPlugin({
        "@elgato/streamdeck": sdk, ws, path,
        events: { EventEmitter },
        os: { platform: () => platform, homedir: () => "/test" },
        fs: { readFileSync: () => "8080" },
        "fs/promises": {
            access,
            readdir: scan,
            readFile: readManifest
        }
    });
    const socket = addClient();
    if (active) {
        socket.receive("getButtonsLog", {});
        socket.messages.length = 0;
    }
    return { ...deck, addClient, ...socket, manifests, access, readManifest, scan, profiles };
}
