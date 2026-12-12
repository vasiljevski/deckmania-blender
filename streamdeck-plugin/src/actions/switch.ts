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

import type { Feedback } from "../protocol";
import type { KeyAction } from "@elgato/streamdeck";
import streamDeck, 
	{ 
		action, 
		WillAppearEvent, 
		WillDisappearEvent, 
		KeyDownEvent, 
		DidReceiveSettingsEvent, 
		PropertyInspectorDidAppearEvent,
		SingletonAction
	} from "@elgato/streamdeck";

import { buttons_add, buttons_remove, bridge_emitter } from "./../shared";

export async function update_switch(update_data: Feedback<0 | 1>, action: KeyAction<SwitchSettings>): Promise<void>{
	await action.setState(update_data['value']);
}

@action({ UUID: "com.deckmania.blender.switch" })
export class Switch extends SingletonAction<SwitchSettings> {

	private async registerButton(ev: WillAppearEvent<SwitchSettings> | DidReceiveSettingsEvent<SwitchSettings>): Promise<void> {
		const deviceId:string = ev.action.device.id;
		const id:string = ev.action.id;
		const coords = ev.action.coordinates;
		const type:string = ev.action.manifestId;
		const settings:SwitchSettings = ev.payload.settings;
		const button_settings:SwitchSettings = {};
		button_settings["area"] = settings.area ?? 'CURSOR';
		button_settings["stateScript"] = settings.stateScript ?? '';
		button_settings["stateVar"] = settings.stateVar ?? '';
		buttons_add(deviceId, id, coords, type, button_settings);
		
	}

	override async onWillAppear(ev: WillAppearEvent<SwitchSettings>): Promise<void> {
		await this.registerButton(ev);
	}

	override async onWillDisappear(ev: WillDisappearEvent<SwitchSettings>): Promise<void> {
		const id:string = ev.action.id;
		buttons_remove(id);
	}

	override async onKeyDown(ev: KeyDownEvent<SwitchSettings>): Promise<void> {
		const id:string = ev.action.id;
		const settings:SwitchSettings = ev.payload.settings;
		// Since the default value setting doesn't work, set them here.
		settings.area = settings.area ?? "CURSOR";
		let script: string | undefined;
		if(ev.payload.state === 0){
			script = settings['if_off_code'];
		}else{
			script = settings['if_on_code'];
		}
		bridge_emitter.emit('send_to_blender', 'switch', {'script':script}, id);
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<SwitchSettings>): Promise<void> {
		await this.registerButton(ev);
	}

	

}

type SwitchSettings = {
	area?: string,
	stateScript?: string,
	stateVar?: string,
	if_off_code?: string,
	if_on_code?: string
};