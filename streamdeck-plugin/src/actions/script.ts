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

@action({ UUID: "com.deckmania.blender.script" })
export class Script extends SingletonAction<ScriptSettings> {

	override async onKeyDown(ev: KeyDownEvent<ScriptSettings>): Promise<void> {
		const id:string = ev.action.id;
		const settings:ScriptSettings = ev.payload.settings;
		const data: ScriptSettings = {};
		data["script"] = settings.script;
		data["focus"] = settings.focus ?? "None";
		bridge_emitter.emit('send_to_blender', 'script', data, id);
	}

	private async registerButton(ev: WillAppearEvent<ScriptSettings> | DidReceiveSettingsEvent<ScriptSettings>): Promise<void> {
		const deviceId:string = ev.action.device.id;
		const id:string = ev.action.id;
		const coords = ev.action.coordinates;
		const type:string = ev.action.manifestId;
		const settings:ScriptSettings = ev.payload.settings;
		const button_settings:ScriptSettings = {};
		button_settings["area"] = settings.area ?? 'CURSOR';
		buttons_add(deviceId, id, coords, type, button_settings);
	}

	override async onWillAppear(ev: WillAppearEvent<ScriptSettings>): Promise<void> {
		await this.registerButton(ev);
	}

	override async onWillDisappear(ev: WillDisappearEvent<ScriptSettings>): Promise<void> {
		const id:string = ev.action.id;
		buttons_remove(id);
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<ScriptSettings>): Promise<void> {
		await this.registerButton(ev);
	}

}

type ScriptSettings = {
	area?: string,
	script?: string,
	focus?: string
};