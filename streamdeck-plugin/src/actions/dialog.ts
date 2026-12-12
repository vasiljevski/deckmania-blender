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

import streamDeck, 
	{ 
		action, 
		WillAppearEvent, 
		WillDisappearEvent,
		KeyDownEvent, 
		DidReceiveSettingsEvent, 
		SingletonAction 
	} from "@elgato/streamdeck";

import { buttons_add, buttons_remove, bridge_emitter } from "./../shared";

export async function update_dialog(update_data:any, action:any): Promise<void>{
	await action.setTitle(update_data['value']);
}

@action({ UUID: "com.deckmania.blender.dialog" })
export class Dialog extends SingletonAction<DialogSettings> {

	override async onWillAppear(ev: WillAppearEvent<DialogSettings>): Promise<void> {
		const deviceId:string = ev.action.device.id;
		const id:string = ev.action.id;
		const coords:any = ev.action.coordinates;
		const type:string = ev.action.manifestId;	
		const settings:DialogSettings = ev.payload.settings;
		const name:string = settings.name ?? '';
		await ev.action.setTitle(name);
		const button_settings:any = {};
		button_settings["area"] = settings.area ?? 'CURSOR';
		button_settings["name"] = name;
		button_settings["propScript"] = settings.propScript ?? '';
		button_settings["prop"] = settings.prop ?? '';
		buttons_add(deviceId, id, coords, type, button_settings);
	}

	override async onWillDisappear(ev: WillDisappearEvent<DialogSettings>): Promise<void> {
		const id:string = ev.action.id;
		buttons_remove(id);
	}

	override async onKeyDown(ev: KeyDownEvent<DialogSettings>): Promise<void> {
		const id:string = ev.action.id;
		const settings:DialogSettings = ev.payload.settings;
		// Since the default value setting doesn't work, set them here.
		settings.close = settings.close ?? false;
		settings.width = settings.width ?? 300;
		settings.area = settings.area ?? "CURSOR";
		settings.config = settings.config ?? "";
		settings.pre_script = settings.pre_script ?? "";
		settings.post_script = settings.post_script ?? "";
		bridge_emitter.emit('send_to_blender', 'dialog', settings, id);
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<DialogSettings>): Promise<void> {
		/*Koristi se samo da updejtuje buttons*/
		const deviceId:string = ev.action.device.id;
		const id:string = ev.action.id;
		const coords:any = ev.action.coordinates;
		const type:string = ev.action.manifestId;	
		const settings:DialogSettings = ev.payload.settings;
		const name:string = settings.name ?? '';
		await ev.action.setTitle(name);
		const button_settings:any = {};
		button_settings["area"] = settings.area ?? 'CURSOR';
		button_settings["name"] = name;
		button_settings["propScript"] = settings.propScript ?? '';
		button_settings["prop"] = settings.prop ?? '';
		buttons_add(deviceId, id, coords, type, button_settings);
	}

}

type DialogSettings = {
	area?: string,
	name?: string,
	propScript?: string,
	prop?: string,
	close?: boolean,
	width?: number,
	config?: string,
	pre_script?: string,
	post_script?: string
};