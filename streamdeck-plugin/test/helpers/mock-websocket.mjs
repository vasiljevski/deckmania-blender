// SPDX-License-Identifier: GPL-3.0-or-later
import { EventEmitter } from "node:events";
import assert from "node:assert/strict";

export function mockWebSocket() {
    const server = new EventEmitter();
    server.clients = new Set();
    const ws = {
        default: { OPEN: 1 },
        WebSocketServer: class { constructor() { return server; } }
    };

    function addClient(readyState = 1) {
        const client = new EventEmitter();
        const messages = [];
        client.readyState = readyState;
        client.send = frame => {
            assert.equal(typeof frame, "string");
            messages.push(JSON.parse(frame));
        };
        server.clients.add(client);
        server.emit("connection", client);
        return {
            messages,
            close: () => server.clients.delete(client),
            raw: text => client.emit("message", Buffer.from(text)),
            receive(event, data) {
                client.emit("message", Buffer.from(JSON.stringify({ event, data })));
            }
        };
    }

    return { ws, addClient };
}
