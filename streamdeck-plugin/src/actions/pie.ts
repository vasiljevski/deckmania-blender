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
		KeyUpEvent,
		DidReceiveSettingsEvent,
		SingletonAction 
	} from "@elgato/streamdeck";

import { buttons_add, buttons_remove, bridge_emitter } from "../shared";

export async function update_pie(update_data: Feedback<string>, action: KeyAction<PieSettings>): Promise<void>{
	await action.setTitle(update_data['value']);
}

@action({ UUID: "com.deckmania.blender.pie" })
export class Pie extends SingletonAction<PieSettings> {

	override async onKeyDown(ev: KeyDownEvent<PieSettings>): Promise<void> {
		const id:string = ev.action.id;
		const settings:PieSettings = ev.payload.settings;
		const data: PieSettings = {};
		data["area"] = settings.area ?? 'CURSOR';
		data["name"] = settings.name ?? "";
		data["config"] = settings.config ?? "";
		data["keyEvent"] = "keyDown";
		bridge_emitter.emit('send_to_blender', 'pie', data, id);
	}

	override async onKeyUp(ev: KeyUpEvent<PieSettings>): Promise<void> {
		const id:string = ev.action.id;
		const data: PieSettings = {};
		data["keyEvent"] = "keyUp";
		bridge_emitter.emit('send_to_blender', 'pie', data, id);
	}

	private async registerButton(ev: WillAppearEvent<PieSettings> | DidReceiveSettingsEvent<PieSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		const deviceId:string = ev.action.device.id;
		const id:string = ev.action.id;
		const coords = ev.action.coordinates;
		const type:string = ev.action.manifestId;
		const settings:PieSettings = ev.payload.settings;
		const name:string = settings.name ?? '';
		await ev.action.setTitle(name);
		const button_settings:PieSettings = {};
		button_settings["area"] = settings.area ?? 'CURSOR';
		button_settings["name"] = settings.name ?? "";
		button_settings["propScript"] = settings.propScript ?? '';
		button_settings["prop"] = settings.prop ?? '';
		button_settings["config"] = settings.config ?? "";
		buttons_add(deviceId, id, coords, type, button_settings);
	}

	override async onWillAppear(ev: WillAppearEvent<PieSettings>): Promise<void> {
		await this.registerButton(ev);
	}

	override async onWillDisappear(ev: WillDisappearEvent<PieSettings>): Promise<void> {
		const id:string = ev.action.id;
		buttons_remove(id);
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<PieSettings>): Promise<void> {
		await this.registerButton(ev);
	}

}

type PieSettings = {
	area?: string,
	name?: string,
	propScript?: string,
	prop?: string,
	config?: string,
	keyEvent?: string,
};