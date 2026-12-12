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
import type { DialAction } from "@elgato/streamdeck";
import streamDeck, 
	{ 
		action,
		WillAppearEvent,
		WillDisappearEvent,
		DialRotateEvent,
		DialUpEvent,
		TouchTapEvent,
		DidReceiveSettingsEvent,
		SingletonAction
	} from "@elgato/streamdeck";

import { buttons_add, buttons_remove, buttons_getById, bridge_emitter } from "../shared";

export async function update_dial(update_data: Feedback<string>, action: DialAction<DialSettings>): Promise<void>{
	streamDeck.logger.info('update_dial :', update_data);
	await action.setFeedback({
		value: update_data['value'],
	});
}


type DialSlot = {
	title: string;
	check: string;
	checkValue: string;
	onRotate?: string;
	onPress?: string;
};

function selectedIndex(settings: DialSettings, count: number): number {
	const index = Number(settings.index);
	return Number.isInteger(index) && index >= 0 && index < count ? index : 0;
}

function slotTitle(items: DialSlot[], index: number): string {
	const prefix = items.length > 1 ? (index + 1) + '|' + items.length + ' ' : '';
	return prefix + items[index].title;
}

@action({ UUID: "com.deckmania.blender.dial" })
export class Dial extends SingletonAction<DialSettings> {

	private async registerButton(ev: WillAppearEvent<DialSettings> | DidReceiveSettingsEvent<DialSettings>): Promise<void> {
		if (!ev.action.isDial()) return;
		const { action, payload: { settings } } = ev;
		try {
			const items: DialSlot[] = settings.config ? JSON.parse(settings.config) : [];
			if (!items.length) {
				// Only publish a removal if Blender previously had checks for this dial.
				if (buttons_getById(action.id)) buttons_remove(action.id);
				return;
			}
			const index = selectedIndex(settings, items.length);
			if (String(index) !== settings.index) {
				await action.setSettings({ ...settings, index: String(index) });
			}
			await action.setTitle(slotTitle(items, index));
			const checks = items.map(({ check, checkValue }) => ({ check, checkValue }));
			buttons_add(action.device.id, action.id, action.coordinates, action.manifestId, {
				area: settings.area ?? 'CURSOR', checks, index
			});
		} catch (error) {
			streamDeck.logger.error('Failed to register dial', error);
		}
	}

	override async onWillAppear(ev: WillAppearEvent<DialSettings>): Promise<void> {
		await this.registerButton(ev);
	}

	override async onWillDisappear(ev: WillDisappearEvent<DialSettings>): Promise<void> {
		const id:string = ev.action.id;
		buttons_remove(id);
	}
	
	override async onDialRotate(ev: DialRotateEvent<DialSettings>): Promise<void> {
		const item = this.selectedSlot(ev.payload.settings);
		if (!item?.onRotate) return;
		const script = 'ticks = ' + ev.payload.ticks + '\n' + item.onRotate + '\n';
		bridge_emitter.emit('send_to_blender', 'dial', { event: 'scroll', script }, ev.action.id);
	}

	override async onDialUp(ev: DialUpEvent<DialSettings>): Promise<void> {
		const item = this.selectedSlot(ev.payload.settings);
		if (!item?.onPress) return;
		bridge_emitter.emit('send_to_blender', 'dial', { event: 'onPress', onPress: item.onPress }, ev.action.id);
	}

	private selectedSlot(settings: DialSettings): DialSlot | undefined {
		if (!settings.config) return;
		try {
			const items: DialSlot[] = JSON.parse(settings.config);
			return items[selectedIndex(settings, items.length)];
		} catch (error) {
			streamDeck.logger.error('Invalid dial configuration', error);
		}
	}

	override async onTouchTap(ev: TouchTapEvent<DialSettings>): Promise<void> {
		const id = ev.action.id;
		const settings:DialSettings = ev.payload.settings;
		if (settings.config) {
			try {
				const parsedConfig: DialSlot[] = JSON.parse(settings.config);
				if (!parsedConfig.length) return;
				const index = (selectedIndex(settings, parsedConfig.length) + 1) % parsedConfig.length;
				await ev.action.setSettings({
					area: settings.area,
					config: settings.config,
					index: index.toString()
				});
				// Full button logs must preserve the slot selected by this tap.
				const button = buttons_getById(id);
				if (button) button.settings.index = index;

				await ev.action.setTitle(slotTitle(parsedConfig, index));

				bridge_emitter.emit('send_to_blender', 'dial', { event: 'onTouch', index }, id);
			} catch (error) {
				streamDeck.logger.info("Error parsing JSON:", error);
			}
		}
		
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<DialSettings>): Promise<void> {
		await this.registerButton(ev);
	}
}

type DialSettings = {
	area?: string,
	config?: string,
	index?: string
};