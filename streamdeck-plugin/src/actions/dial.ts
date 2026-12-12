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


@action({ UUID: "com.deckmania.blender.dial" })
export class Dial extends SingletonAction<DialSettings> {

	override async onWillAppear(ev: WillAppearEvent<DialSettings>): Promise<void> {
		const deviceId:string = ev.action.device.id;
		const id:string = ev.action.id;
		const coords:any = ev.action.coordinates;
		const type:string = ev.action.manifestId;	
		const settings:DialSettings = ev.payload.settings;
		if (settings.config) {
			try {
				const parsedConfig: any[] = JSON.parse(settings.config);
				const count:number = parsedConfig.length;
				if (settings.index){
					const index = parseInt(settings.index, 10);
					// UPDATE title
					if (count>1){
						await ev.action.setTitle(`${index+1}|${count} ${parsedConfig[index].title}`);
					}else{
						await ev.action.setTitle(`${parsedConfig[index].title}`);
					}
					
					let checks:any[] = [];
					parsedConfig.forEach((item) => {
						const item_data: { [key: string]: string } = {};
						item_data["check"] = item.check;
						item_data["checkValue"] = item.checkValue;
						checks.push(item_data);
					});
					const button_settings:any = {};
					button_settings["area"] = settings.area ?? 'CURSOR';
					button_settings["checks"] = checks;
					button_settings["index"] = settings.index ?? 0;
					buttons_add(deviceId, id, coords, type, button_settings);
				}
			} catch (error) {
				streamDeck.logger.info("Error parsing JSON:", error);
			}
		}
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
		/*
		On touch, update the index in settings.
        When modifying settings, make sure not to do this inside onDidReceiveSettings,
        otherwise we will trigger an infinite loop!
        After the change, update the title as well.
        Also, send the new index to Blender to generate a new check script.
		*/
		const deviceId:string = ev.action.device.id;
		const id:string = ev.action.id;
		const coords:any = ev.action.coordinates;
		const type:string = ev.action.manifestId;
		const settings:DialSettings = ev.payload.settings;
		if (settings.config) {
			try {
				const parsedConfig: any[] = JSON.parse(settings.config);
				const count:number = parsedConfig.length;
				let index:number = 0;
				if(settings.index){
					index = parseInt(settings.index);
				}
				index = (index+1) % parsedConfig.length;
				await ev.action.setSettings({
					area: settings.area,
					config: settings.config,
					index: index.toString()
				});
				// Full button logs must preserve the slot selected by this tap.
				const button = buttons_getById(id);
				if (button) button.settings.index = index;

				// UPDATE title
				if (count>1){
					await ev.action.setTitle(`${index+1}|${count} ${parsedConfig[index].title}`);
				}else{
					await ev.action.setTitle(`${parsedConfig[index].title}`);
				}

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

		const deviceId:string = ev.action.device.id;
		const id:string = ev.action.id;
		const coords:any = ev.action.coordinates;
		const type:string = ev.action.manifestId;	
		const settings:DialSettings = ev.payload.settings;
		if (settings.config) {
			try {
				const parsedConfig: any[] = JSON.parse(settings.config);
				const count:number = parsedConfig.length;
				let index:number = 0;
				if (settings.index !== null && settings.index !== undefined){
					index = parseInt(settings.index);
				}
				if (index >= parsedConfig.length) {
					index = 0;
				}
				if (index.toString() !== settings.index){
					await ev.action.setSettings({
						area: settings.area,
						config: settings.config,
						index: index.toString()
					});
				}
				// UPDATE title
				if (count>1){
					await ev.action.setTitle(`${index+1}|${count} ${parsedConfig[index].title}`);
				}else{
					await ev.action.setTitle(`${parsedConfig[index].title}`);
				}

				let checks:any[] = [];
				parsedConfig.forEach((item) => {
					const item_data: { [key: string]: string } = {};
					item_data["check"] = item.check;
					item_data["checkValue"] = item.checkValue;
					checks.push(item_data);
				});
				const button_settings:any = {};
				button_settings["area"] = settings.area ?? 'CURSOR';
				button_settings["checks"] = checks;
				button_settings["index"] = index ?? 0;
				buttons_add(deviceId, id, coords, type, button_settings);
			} catch (error) {
				streamDeck.logger.info("Error parsing JSON:", error);
			}
		}
	}
}

type DialSettings = {
	area?: string,
	config?: string,
	index?: string
};