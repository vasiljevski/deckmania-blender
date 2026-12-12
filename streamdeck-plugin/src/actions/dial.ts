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
		DialRotateEvent,
		DialUpEvent,
		TouchTapEvent,
		DidReceiveSettingsEvent,
		SingletonAction
	} from "@elgato/streamdeck";

import { buttons_add, buttons_remove, buttons_getById, bridge_emitter } from "../shared";

export async function update_dial(update_data:any, action:any): Promise<void>{
	streamDeck.logger.info('update_dial :', update_data);
	await action.setFeedback({
		value: update_data['value'],
	});
}


function selectedIndex(settings: DialSettings, count: number): number {
	const index = Number(settings.index);
	return Number.isInteger(index) && index >= 0 && index < count ? index : 0;
}

function slotTitle(items: any[], index: number): string {
	const prefix = items.length > 1 ? (index + 1) + '|' + items.length + ' ' : '';
	return prefix + items[index].title;
}

@action({ UUID: "com.deckmania.blender.dial" })
export class Dial extends SingletonAction<DialSettings> {

	private async registerButton(ev: WillAppearEvent<DialSettings> | DidReceiveSettingsEvent<DialSettings>): Promise<void> {
		const { action, payload: { settings } } = ev;
		if (!settings.config) return;
		try {
			const items: any[] = JSON.parse(settings.config);
			if (!items.length) return;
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
		/*
		When spinning the dial, ticks are -1, 1, 2...
		Sends scroll event, property, and value to Blender.
		*/
		const id:string = ev.action.id;
		const settings:DialSettings = ev.payload.settings;
		const ticks:number = ev.payload.ticks;
		if (settings.config) {
			try {
				const parsedConfig: any[] = JSON.parse(settings.config);
				let index:number = 0;
				if(settings.index){
					index = parseInt(settings.index);
					const item = parsedConfig[index];
					if(item.onRotate && item.onRotate !== undefined){
						const data: any = {};
						data["event"] = "scroll";
						data["script"] = `ticks = ${ticks}\n`;
						data["script"] += `${item.onRotate}\n`;
						streamDeck.logger.info('onDialRotate :', data);
						bridge_emitter.emit('send_to_blender', 'dial', data, id);
					}
				}
			} catch (error) {
				streamDeck.logger.info("Error parsing JSON:", error);
			}
		}
	}

	override async onDialUp(ev: DialUpEvent<DialSettings>): Promise<void> {
		const id:string = ev.action.id;
		const settings:DialSettings = ev.payload.settings;
		if (settings.config) {
			try {
				const parsedConfig: any[] = JSON.parse(settings.config);
				let index:number = 0;
				if(settings.index){
					index = parseInt(settings.index);
					const item = parsedConfig[index];
					if(item.onPress){
						const data: any = {};
						data["event"] = "onPress";
						data["onPress"] = item.onPress;
						streamDeck.logger.info('onDialUp :', data);
						bridge_emitter.emit('send_to_blender', 'dial', data, id);
					}
				}
			} catch (error) {
				streamDeck.logger.info("Error parsing JSON:", error);
			}
		}
	}

	override async onTouchTap(ev: TouchTapEvent<DialSettings>): Promise<void> {
		const id = ev.action.id;
		const settings:DialSettings = ev.payload.settings;
		if (settings.config) {
			try {
				const parsedConfig: any[] = JSON.parse(settings.config);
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

				const data: any = {};
				data["event"] = "onTouch";
				data["index"] = index;
				streamDeck.logger.info('onTouchTap :', data);
				bridge_emitter.emit('send_to_blender', 'dial', data, id);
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