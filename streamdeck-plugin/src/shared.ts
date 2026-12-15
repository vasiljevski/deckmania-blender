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

import type { BridgeEvents, Feedback } from "./protocol";
import type { JsonObject } from "@elgato/utils";
import { streamDeck,  type Coordinates, type KeyAction, type DialAction } from "@elgato/streamdeck";
import { EventEmitter } from 'events';

type Button = {
	deviceId: string;
	id: string;
	coords: Coordinates | undefined;
	type: string;
	settings: JsonObject;
};

const buttons: Record<string, Button> = {};
export let logButtonsTimer: NodeJS.Timeout | null = null;

/* Event Emitter used to avoid circular dependencies among scripts */
export const bridge_emitter = new EventEmitter<BridgeEvents>();

export function logButtons_send(): void{
	/*Send buttons to Blender*/
	streamDeck.logger.info(`=====> Buttons Send`);
	// Send a message to the server
	bridge_emitter.emit('send_to_blender', 'log_buttons', buttons_get(), null);
}

// Wait for 400 ms of inactivity before publishing the new button collection.
export function logButtons_start(): void {
	if (logButtonsTimer !== null) clearTimeout(logButtonsTimer);
	logButtonsTimer = setTimeout(() => {
		logButtonsTimer = null;
		logButtons_send();
	}, 400);
}

export function buttons_add(
	/*
	Adding a new button or a change to an existing button in buttons.
    */
   	deviceId:string,
	id:string, 
	coords: Coordinates | undefined,
	type:string, 
	settings: JsonObject,
): void{
	let button = {
		"deviceId": deviceId,
		"id": id,
		"coords": coords,
		"type": type,
		"settings": settings
	}
	buttons[id]=button;
	logButtons_start();
}

export function buttons_getById(id:string){
	streamDeck.logger.info(`## Buttons Get By ID: ${id}`);
	if (id in buttons) {
		return buttons[id];
	}else{
		return null;
	}
}

export function buttons_remove(id:string): void{
	/*
	Removing a button from buttons.
    */
	streamDeck.logger.info(`## Buttons Remove: ${id}`);
	if (id in buttons) {
		delete buttons[id];
	}
	logButtons_start();
}

export function buttons_get(){
	return buttons;
}

export async function button_show(update_data: Feedback<"ok" | "alert">, action: DialAction<JsonObject> | KeyAction<JsonObject>): Promise<void>{
	/*
	Handling button feedback, mostly to display an alert for an error.
    */
	switch (update_data["value"]) {
		case 'alert':
			await action.showAlert();
			break;
		case 'ok':
			if (action.isKey()) await action.showOk();
			break;
	}
}

