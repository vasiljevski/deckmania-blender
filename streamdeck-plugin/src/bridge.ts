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

import streamDeck, { JsonObject } from "@elgato/streamdeck";
import WebSocket, { WebSocketServer } from "ws";
import { readFileSync } from 'fs';

import { bridge_emitter, logButtons_send } from './shared';

/*
The bridge is a WebSocket client.
When Blender starts, it calls connectWebSocket from ./bridge,
trying multiple times to connect because the Blender server isn't ready immediately.
Upon connection, it sends 'connectionStart', {} to Blender.
When Blender shuts down, the server stops, and the connection closes...

On 'connectionStart', {}, Blender requests to open the appropriate page via openPage.
Opening the page triggers willAppear, which initiates button logging into buttons.
When the logging interval expires, it sends the logButtons JSON to Blender.
*/

// let deviceId:string = "";
let _port:number = 8080
const path:string = './port';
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
    const data = readFileSync(path, 'utf-8');
    _port = parseInt(data)
    streamDeck.logger.info(`\nBridge > Get Port: ${_port.toString()}\n`);
} catch (err:any) {
    streamDeck.logger.info('Error reading file:', err.message);
    // Check if it's a file not found error
    if (err.code === 'ENOENT') {
        streamDeck.logger.info('File does not exist');
    }
}

// Server start
const wss = new WebSocketServer({ port: _port });

wss.on('error', console.error);

// Message listener
wss.on('connection', function connection(ws) {

    ws.on('message', function message(msg) {
        streamDeck.logger.info(`%c<<<----- Bridge > Message from Blender:${String(msg)}`, `color:orange;`);
        // MSG must be converted to a string, otherwise it receives garbage data
        let payload;
        let event;
        let data;
        let timestamp;
        payload = JSON.parse( String(msg) );
        event = payload["event"];
        data = payload["data"];
        if (payload.hasOwnProperty("timestamp")) {
            let ms = Date.now()-parseInt(payload["timestamp"]);
            streamDeck.logger.info(`<<<----- Bridge > Received after ${ms}ms.`)
        }
        switch (event) {
            case "isBlenderActive":
                streamDeck.logger.info("isBlenderActive", data['state']);
                bridge_emitter.emit('isBlenderActive', data['state']);
                isBlenderActive_set(data['state']);
                break;
            case "openPage":
                streamDeck.logger.info("Open Page", data['page']);
                bridge_emitter.emit('update_profile', data['page']);
                /*
                When Blender comes back into focus after a pause,
                it sends an openPage request, serving as an indicator
                that Blender is active again.
                */
                isBlenderActive_set(true);
                break;
            case "getButtonsLog":
                streamDeck.logger.info("Get Buttons Log", data['page']);
                /*
                This is used if someone really doesn't want to change pages, 
                but it is still needed to collect the button log for checks to work.
                */
                isBlenderActive_set(true);
                logButtons_send();
                break;
            case "updateStreamdeck":
                streamDeck.logger.info("Update StreamDeck", data);
                for (const item of data) {
                    const button_id:string = item['data']['id'];
                    const action:any = streamDeck.actions.find((a: any) => a.id === button_id);
                    const update_events:string[] = ['update_tool', 'update_dial', 'update_switch', 'update_dialog', 'update_pie', 'button_show'];
                    if ( update_events.includes(item['event']) ) {
                        streamDeck.logger.info(`BRIDGE > Update: ${item['event']}`);
                        switch (item['event']) {
                            case 'update_tool':
                                bridge_emitter.emit('update_actions', item['event'], item['data']);
                                break;
                            default:
                                if (action){
                                    bridge_emitter.emit('update_actions', item['event'], item['data'], action);
                                }
                                break;
                        }
                    }
                }
                break;
        }
        streamDeck.logger.info(`-------------------------------------\n`);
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