/**
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * DeckMania - Stream Deck integration for Blender
 * Copyright (C) 2024-2026 Igor Kekeljevic, Nikola Vasiljevski
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import streamDeck, { type JsonObject } from "@elgato/streamdeck";
import WebSocket, { WebSocketServer } from "ws";
import { readFileSync } from 'fs';
import { bridge_emitter, logButtons_send } from './shared';
import { isActionUpdate, isRecord } from "./protocol";

const DEFAULT_PORT = 8080;
let _port = DEFAULT_PORT;
const portFile = new URL("../port", import.meta.url);
let isBlenderActive:boolean = false;

export async function isBlenderActive_set(state:boolean){
    /*
    Since messages are sent to Blender only when Blender is active,
    upon Blender startup, state is set to true from plugin.ts.
    */
	streamDeck.logger.info(`\nBridge > Set is Blender Active ${state}\n`);
    isBlenderActive = state;
}

try {
    const data = readFileSync(portFile, "utf-8").trim();
    if (!/^\d+$/.test(data)) {
        throw new Error(`Port must be an integer: ${data}`);
    }
    const parsedPort = Number(data);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
        throw new Error(`Port is out of range: ${data}`);
    }
    _port = parsedPort;
    streamDeck.logger.info(`\nBridge > Get Port: ${_port.toString()}\n`);
} catch (err) {
    streamDeck.logger.warn(`Using default bridge port ${DEFAULT_PORT}`, err);
}

// Server start
const wss = new WebSocketServer({ host: "127.0.0.1", port: _port });

wss.on("error", error => {
    streamDeck.logger.error("Bridge WebSocket server error", error);
});

// Message listener
wss.on('connection', function connection(ws) {

    ws.on('message', function message(msg) {
        streamDeck.logger.info(`%c<<<----- Bridge > Message from Blender:${String(msg)}`, `color:orange;`);
        let payload: unknown;
        try {
            payload = JSON.parse(String(msg));
        } catch (error) {
            streamDeck.logger.warn("Ignoring malformed Blender message", error);
            return;
        }
        if (!isRecord(payload)) return;
        const { event, data } = payload;
        switch (event) {
            case "diagnostic_ping":
                if (!isRecord(data) || typeof data.request_id !== "string") return;
                ws.send(JSON.stringify({
                    event: "diagnostic_pong",
                    data: { request_id: data.request_id, port: _port },
                }), error => {
                    if (error) {
                        streamDeck.logger.error("Failed to reply to diagnostic ping", error);
                    }
                });
                break;
            case "isBlenderActive":
                if (!isRecord(data) || typeof data.state !== "boolean") return;
                bridge_emitter.emit("isBlenderActive", data.state);
                isBlenderActive_set(data.state);
                break;
            case "openPage":
                if (!isRecord(data)) return;
                // Blender returns null when no page rules are configured.
                const page = data.page === null ? 0 : data.page;
                if (typeof page !== "number" || !Number.isInteger(page) || page < 0) return;
                bridge_emitter.emit("update_profile", page);
                isBlenderActive_set(true);
                break;
            case "getButtonsLog":
                isBlenderActive_set(true);
                logButtons_send();
                break;
            case "updateStreamdeck":
                if (!Array.isArray(data)) return;
                for (const item of data) {
                    if (isActionUpdate(item)) bridge_emitter.emit("update_actions", item);
                }
                break;
        }
    });

});

bridge_emitter.on('send_to_blender', (event: string, data: JsonObject, id: string|null) => {
    /*
    Listens for requests to push something to Blender.
    Conditions are that Blender is active and connected.
    */
    streamDeck.logger.info(`%c\n----->>> Bridge > Send to Blender: ${event}`, `color: orange;`);
    if (isBlenderActive == false){
        streamDeck.logger.info(`%cMessage not send, Blender is not active...`, `color: red;`);
        return;
    }
    let count_clients = wss.clients.size;
    streamDeck.logger.info(`%c\nClients Count: ${count_clients}`, `color: orange;`);
    if (count_clients == 0){
        streamDeck.logger.info(`%cMessage not send, there are no clients connected...`, `color: red;`);
        return;
    }
    var json:JsonObject = {
            "event": event,
            "data": data
        }
    json["id"]=null;
    if (id!=null){
        json["id"]=id
    }
    wss.clients.forEach(function each(client) {
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(json));
            streamDeck.logger.info(`%cMessage Send: ${JSON.stringify(json)}`, `color: orange;`);
            streamDeck.logger.info(`-------------------------------------\n`);
        }
    });
});