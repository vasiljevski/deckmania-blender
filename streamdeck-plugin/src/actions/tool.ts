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
		DidReceiveSettingsEvent, 
		KeyDownEvent, 
		SingletonAction, 
		Target
	} from "@elgato/streamdeck";

import { buttons_add, buttons_remove, buttons_get, bridge_emitter } from "./../shared";

const tools_icons_folder:string = './ui/libs/tool/icons/';

export async function update_tool(update_data: string[]): Promise<void> {
	/*
	Highlights the button with the active tool.
	Iterates through buttons and finds "com.deckmania.blender.tool",
	setting state to 1 if the ID is in update_data (array of IDs received from Blender).
    */
	let buttons = buttons_get()
	for (const b_id in buttons) {
		if (!buttons.hasOwnProperty(b_id)) continue;
		const button = buttons[b_id];
		if (!button) continue;
		// Check if the button has the expected type and settings
		if (button.type === "com.deckmania.blender.tool") {
			// Find the action that corresponds to this button ID
			const action = streamDeck.actions.find((a) => a.id === b_id);
			if (action?.isKey()) {
				const state = (update_data.includes(b_id)) ? 1 : 0;
				await action.setState(state);
			}
		}
	}
}

@action({ UUID: "com.deckmania.blender.tool" })
export class Tool extends SingletonAction<ToolSettings> {

	private async registerButton(ev: WillAppearEvent<ToolSettings> | DidReceiveSettingsEvent<ToolSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		const deviceId:string = ev.action.device.id;
		const id:string = ev.action.id;
		const coords = ev.action.coordinates;
		const type:string = ev.action.manifestId;
		let settings = ev.payload.settings;
		if (settings.preset != null) {
			const preset: ToolSettings = JSON.parse(settings.preset);
			settings = {
				name: preset.name, icon: preset.icon, area: preset.area,
				if_condition: preset.if_condition, script: preset.script
			};
			await ev.action.setSettings(settings);
		}
		await ev.action.setImage(tools_icons_folder+'default/'+settings.icon, {
			target: Target.HardwareAndSoftware,
			state: 0,
		});
		await ev.action.setImage(tools_icons_folder+'on/'+settings.icon, {
			target: Target.HardwareAndSoftware,
			state: 1,
		});
		const name:string = settings.name ?? '';
		await ev.action.setTitle(name);
		const button_settings:ToolSettings = {};
		button_settings["area"] = settings.area ?? 'CURSOR';
		button_settings["if_condition"] = settings.if_condition ?? '';
		buttons_add(deviceId, id, coords, type, button_settings);
	}

	override async onWillAppear(ev: WillAppearEvent<ToolSettings>): Promise<void> {
		await this.registerButton(ev);
		if (ev.action.isKey()) await ev.action.setState(0);
	}

	override async onWillDisappear(ev: WillDisappearEvent<ToolSettings>): Promise<void> {
		const id:string = ev.action.id;
		buttons_remove(id);
	}

	override onKeyDown(ev: KeyDownEvent<ToolSettings>): void | Promise<void> {
		const id:string = ev.action.id;
		const settings:ToolSettings = ev.payload.settings;
		bridge_emitter.emit('send_to_blender', 'tool', {'script':settings.script}, id);
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<ToolSettings>): Promise<void> {
		await this.registerButton(ev);
	}

}

type ToolSettings = {
	preset?: string,
	name?: string,
	icon?: string,
	area?: string,
	if_condition?: string,
	script?: string
}