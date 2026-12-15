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

import streamDeck, {
	LogLevel,
	ApplicationDidLaunchEvent,
	ApplicationDidTerminateEvent
} from "@elgato/streamdeck";
import { Script } from "./actions/script";
import { Tool, update_tool } from "./actions/tool";
import { Dial, update_dial } from "./actions/dial";
import { Switch, update_switch } from "./actions/switch";
import { Dialog, update_dialog } from "./actions/dialog";
import { Pie, update_pie } from "./actions/pie";
import type { ActionUpdate } from "./protocol";
import { bridge_emitter, button_show } from "./shared";
import { isBlenderActive_set } from "./bridge";
import { update_devices, update_profiles_list, update_profile } from "./profiles";

const levelMap: Record<string, LogLevel> = {
	error: LogLevel.WARN,
	warn: LogLevel.WARN,
	info: LogLevel.INFO,
	debug: LogLevel.DEBUG,
	trace: LogLevel.TRACE,
};

const configuredLevel = process.env.DECKMANIA_LOG_LEVEL?.trim().toLowerCase();
const logLevel: LogLevel =
	configuredLevel && Object.prototype.hasOwnProperty.call(levelMap, configuredLevel)
		? levelMap[configuredLevel]
		: LogLevel.WARN; // Use DEBUG when debugging, or WARN for production

streamDeck.logger.setLevel(logLevel);

// Registracija akcija
streamDeck.actions.registerAction(new Script());
streamDeck.actions.registerAction(new Tool());
streamDeck.actions.registerAction(new Dial());
streamDeck.actions.registerAction(new Switch());
streamDeck.actions.registerAction(new Dialog());
streamDeck.actions.registerAction(new Pie());


async function updateAction(update: ActionUpdate): Promise<void> {
    if (update.event === "update_tool") return update_tool(update.data);
    const action = streamDeck.actions.find(candidate => candidate.id === update.data.id);
    if (!action) return;

    switch (update.event) {
        case "update_dial":
            if (action.isDial()) await update_dial(update.data, action);
            break;
        case "update_switch":
            if (action.isKey()) await update_switch(update.data, action);
            break;
        case "update_dialog":
            if (action.isKey()) await update_dialog(update.data, action);
            break;
        case "update_pie":
            if (action.isKey()) await update_pie(update.data, action);
            break;
        case "button_show":
            if (action.isKey() || action.isDial()) await button_show(update.data, action);
            break;
    }
}

bridge_emitter.on("update_actions", update => {
    updateAction(update).catch(err => {
        streamDeck.logger.error("Failed to apply Blender update", update.event, err);
    });
});

bridge_emitter.on('isBlenderActive', (state:boolean | undefined = undefined) => {
    (async () => {
        if (state === true) {
            await update_profiles_list();
        }else{
            await update_profile(); // Enable Stream Deck automatic profile switching
        }
    })().catch(err => {
        streamDeck.logger.error("Error handling isBlenderActive:", err);
    });
});

streamDeck.system.onApplicationDidLaunch((ev: ApplicationDidLaunchEvent) => {
    streamDeck.logger.info("Blender did started...");
    // Queue the launch before scanning so a later focus reset takes precedence.
    update_profile(0, true).catch(err => {
        streamDeck.logger.error("Error handling onApplicationDidLaunch:", err);
    });
    isBlenderActive_set(true);
});

streamDeck.system.onApplicationDidTerminate((ev: ApplicationDidTerminateEvent) => {
	/*When Blender terminates, reset the profile*/
    streamDeck.logger.info("Blender did terminated, reset profile...");
    (async () => {
        await update_profile(); // Enable Stream Deck automatic profile switching
    })().catch(err => {
        streamDeck.logger.error("Error handling onApplicationDidTerminate:", err);
    });
});


streamDeck.devices.onDeviceDidConnect(({ device }) => {
    update_devices(device.id, device.isConnected, device.name, device.type);
});

streamDeck.devices.onDeviceDidDisconnect(({ device }) => {
    update_devices(device.id, false, device.name, device.type);
});

streamDeck.connect();