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

import streamDeck, {} from "@elgato/streamdeck";
import { EventEmitter } from 'events';

export let buttons: { [key: string]: any } = {};
export let logButtonsTimer: NodeJS.Timeout | null = null;

/* Event Emitter used to avoid circular dependencies among scripts */
export const bridge_emitter:EventEmitter = new EventEmitter();

export function logButtons_send(): void{
	/*Da posalje buttos u Blender*/
	streamDeck.logger.info(`=====> Buttons Send`);
	// Send a message to the server
	bridge_emitter.emit('send_to_blender', 'log_buttons', buttons_get(), null);
}

function logButtons_stop(): void{
	/* 
	Upon timer expiration, clear the timeout and initiate sending the buttons to Blender 
    */
	if (logButtonsTimer !== null) {
		streamDeck.logger.info(`Log Buttons > Stop`);
		clearTimeout(logButtonsTimer);
		logButtonsTimer = null;
		logButtons_send();
	}
}

export async function logButtons_start(): Promise<void>{
	/*
	When buttons change, it initiates sending the buttons to Blender.
	I couldn't find a mechanism to determine when the process
	of new buttons appearing started and when it finished,
	so when any button appears, changes, or disappears, I activate
	a 400-millisecond timer, after which it sends the change to Blender.
    */
	streamDeck.logger.info(`Log Buttons > Start`);
	if (logButtonsTimer === null) {
		streamDeck.logger.info(`Log Buttons > Start`);
		logButtonsTimer = setTimeout(logButtons_stop, 400);
	}
}   

export function buttons_add(
	/*
	Adding a new button or a change to an existing button in buttons.
    */
   	deviceId:string,
	id:string, 
	coords:any, 
	type:string, 
	settings:any, 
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

export async function button_show(update_data:any, action:any): Promise<void>{
	/*
	Handling button feedback, mostly to display an alert for an error.
    */
	switch (update_data["value"]) {
		case 'alert':
			await action.showAlert();
			break;
		case 'ok':
			await action.showOk();
			break;
	}
}

