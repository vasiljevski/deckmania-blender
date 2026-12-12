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
	LogLevel
} from "@elgato/streamdeck";


import * as os from "os";
import * as path from "path";
import * as fs from "fs/promises";
import { bridge_emitter, logButtons_start } from "./shared";

const base_profile_name:string = "DeckMania Blender"
const devices = new Map<string, { id: string; name: string; type: number }>();
type InstalledProfile = {
    folder: string;
    model: string;
    installedBy: string;
    name: string;
    preconfigured: string;
    numPages: number;
};

// Concurrent callers share one scan. Publish only complete, successful results.
let profiles: InstalledProfile[] | undefined;
let scanning: Promise<InstalledProfile[]> | undefined;

function loadProfiles(refresh = false): Promise<InstalledProfile[]> {
    if (scanning) return scanning;
    if (!refresh && profiles) return Promise.resolve(profiles);
    scanning = get_installed_profiles()
        .then(result => {
            profiles = result.length ? result : undefined;
            return result;
        })
        .catch(err => {
            streamDeck.logger.error("Unable to read profiles", err);
            return profiles ?? [];
        })
        .finally(() => { scanning = undefined; });
    return scanning;
}

/*
Maps the device type to its "Model" string from manifest.json
*/
function get_model_codes_for_type(type: number): string[] {
    switch (type) {
        case 0: return ["GBA9901", "GAA9902"]; // 15 button, MK.1, MK.2
        case 1: return ["GAI9901"]; // Mini
        case 2: return ["GAT9901", "GAT9902"]; // XL
        case 3: return ["VSD2/WiFi"]; // Mobile
        case 5: return ["GBF9901"]; // Pedal
        case 7: return ["GBD9901"]; // Plus
        case 9: return ["GBJ9901"]; // Neo
        case 11: return ["UI"]; // Virtual
        default: return []; // unknown
    }
}

/**
 * Finds the most appropriate DeckMania profile for a connected Stream Deck device.
 */
export async function update_profile(page?: number): Promise<void> {

    try {
        const installedProfiles = await loadProfiles();
        
        if (devices.size === 0 || installedProfiles.length === 0) {
            streamDeck.logger.info("No devices or profiles yet, skipping profile switch");
            streamDeck.logger.info(`Devices count: ${devices.size}`);
            streamDeck.logger.info(`Profiles count: ${installedProfiles.length}`);
            return;
        }

        for (const device of devices.values()) {
            const deviceId = device.id;
            const deviceType = device?.type;
            const deviceName = device?.name || "Unknown Device";
            streamDeck.logger.info(`Update profile for ${deviceName}`);

            const modelCodes = get_model_codes_for_type(deviceType);
            if (modelCodes.length === 0) {
                streamDeck.logger.warn(`⚠️ Unknown device type (${deviceType}) for ${deviceName}`);
                continue;
            }

            // Filter DeckMania profiles whose model contains one of the codes
            const profilesForDevice = installedProfiles.filter(p =>
                p.installedBy === "com.deckmania.blender" &&
                modelCodes.some(code => p.model.includes(code))
            );

            if (!profilesForDevice.length) {
                streamDeck.logger.warn(`⚠️ No DeckMania profiles found for ${deviceName} (type ${deviceType})`);
                continue;
            }

            // Select the profile with the most pages
            const bestProfile = profilesForDevice.reduce((a, b) =>
                a.numPages >= b.numPages ? a : b
            );
            if (!bestProfile) {
                streamDeck.logger.warn(`⚠️ No suitable profile for ${deviceName}`);
                continue;
            }

            try {
                if (page === undefined) {
                    await streamDeck.profiles.switchToProfile(deviceId);
                    streamDeck.logger.info(`🔁 Reset profile for ${deviceName}`);
                } else {
                    // Switch to the page if it exists; otherwise, switch to page 0
                    const targetPage = page >= bestProfile.numPages ? 0 : page;
                    await streamDeck.profiles.switchToProfile(deviceId, bestProfile.preconfigured, targetPage);
                    streamDeck.logger.info(
                        `✅ Switched '${bestProfile.name}' (${bestProfile.model}, ${bestProfile.numPages} pages) on ${deviceName} to page ${targetPage}`
                    );
                }
            } catch (err) {
                streamDeck.logger.error(`❌ Failed to switch profile '${bestProfile.name}' for ${deviceName}:`, err);
            }
        }
    } catch (err) {
        streamDeck.logger.error("update_profile() failed:", err);
    }
}


/**
 * Reads all installed Stream Deck profiles and extracts basic info (async version)
 */
async function get_installed_profiles() {
    let baseDir: string;
    
    if (os.platform() === 'win32') {
        baseDir = path.join(
            os.homedir(),
            "AppData",
            "Roaming",
            "Elgato",
            "StreamDeck",
            "ProfilesV3"
        );
    } else if (os.platform() === 'darwin') {
        baseDir = path.join(
            os.homedir(),
            "Library",
            "Application Support",
            "com.elgato.StreamDeck",
            "ProfilesV2"
        );
    } else {
        console.warn("Unsupported operating system.");
        return [];
    }

    const profiles: InstalledProfile[] = [];
    const folders = await fs.readdir(baseDir, { withFileTypes: true });

    for (const dir of folders) {
        if (!dir.isDirectory()) continue;

        const manifestPath = path.join(baseDir, dir.name, "manifest.json");

        try {
            const manifestData = await fs.readFile(manifestPath, "utf8");
            const data = JSON.parse(manifestData);

            const model = data.Device?.Model || "Unknown";
            const installedBy = data.InstalledByPluginUUID || "Unknown";
            const name = data.Name || "Unnamed";
            const preconfigured = data.PreconfiguredName || "—";

            const numPages = Array.isArray(data.Pages?.Pages)
                ? data.Pages.Pages.length
                : 0;

            profiles.push({
                folder: dir.name,
                model,
                installedBy,
                name,
                preconfigured,
                numPages,
            });
        } catch {
            // skip invalid manifests
        }
    }
    streamDeck.logger.info("### Installed profiles:", JSON.stringify(profiles, null, 2));

    return profiles;
}

export async function update_profiles_list() {
    await loadProfiles(true);
    streamDeck.logger.info("Profiles updated");
}

export function update_devices(id: string, isConnected: boolean, name: string, type: number) {
    if (isConnected) {
        devices.set(id, { id, name, type });
        profiles = undefined;
    } else {
        devices.delete(id);
    }
}

// Safe bridge emitter profile update
let updateProfileQueue: number | null = null;
let isUpdatingProfile = false;

async function safeUpdateProfile(page?: number) {
    if (isUpdatingProfile) {
        updateProfileQueue = page ?? null;
        return;
    }

    isUpdatingProfile = true;
    try {
        await update_profile(page);
    } catch (err) {
        streamDeck.logger.error("safeUpdateProfile failed:", err);
    } finally {
        isUpdatingProfile = false;
        if (updateProfileQueue !== null) {
            const queuedPage = updateProfileQueue;
            updateProfileQueue = null;
            safeUpdateProfile(queuedPage);
        }
    }
}

bridge_emitter.on('update_profile', (page:number | undefined = undefined) => {
    streamDeck.logger.info(`\n****** Bridge > Update profile:`, page);
    safeUpdateProfile(page);
    logButtons_start();
});