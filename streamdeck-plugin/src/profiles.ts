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

import streamDeck from "@elgato/streamdeck";

import * as os from "os";
import * as path from "path";
import * as fs from "fs/promises";
import { bridge_emitter, logButtons_start } from "./shared";

const PLUGIN_UUID = "com.deckmania.blender";
const PRECONFIGURED_NAME = "DeckMania Blender";

type ConnectedDevice = {
    id: string;
    name: string;
    type: number;
};

type InstalledProfile = {
    folder: string;
    deviceUuid?: string;
    model: string;
    installedBy: string;
    name: string;
    preconfigured?: string;
    numPages: number;
};

const devices = new Map<string, ConnectedDevice>();
let profiles: InstalledProfile[] | undefined;
let scanning: Promise<InstalledProfile[]> | undefined;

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

function normalizeId(value?: string): string {
    return (value ?? "").trim().toLowerCase();
}

/**
 * Finds the last matching DeckMania profile for a specific device.
 */
function findLastProfileForDevice(
    deckmaniaProfiles: InstalledProfile[],
    deviceId: string,
    deviceType: number
): InstalledProfile | undefined {
    const normDeviceId = normalizeId(deviceId);

    const byDeviceUuid = deckmaniaProfiles.filter(p => {
        const normProfileUuid = normalizeId(p.deviceUuid);
        return normProfileUuid.length > 0 && (
            normProfileUuid === normDeviceId ||
            normDeviceId.includes(normProfileUuid) ||
            normProfileUuid.includes(normDeviceId)
        );
    });
    if (byDeviceUuid.length > 0) {
        return byDeviceUuid.reduce((best, profile) =>
            profile.numPages > best.numPages ? profile : best
        );
    }

    const modelCodes = get_model_codes_for_type(deviceType);
    if (modelCodes.length === 0) {
        return undefined;
    }

    const byModel = deckmaniaProfiles.filter(p =>
        modelCodes.some(code => p.model.includes(code))
    );
    if (byModel.length > 0) {
        return byModel.reduce((best, profile) =>
            profile.numPages > best.numPages ? profile : best
        );
    }

    return undefined;
}

function loadProfiles(refresh = false): Promise<InstalledProfile[]> {
    if (scanning) return scanning;
    if (!refresh && profiles) return Promise.resolve(profiles);

    scanning = get_installed_profiles()
        .then(result => {
            profiles = result.length > 0 ? result : undefined;
            return result;
        })
        .catch(error => {
            streamDeck.logger.error("Unable to read profiles", error);
            return profiles ?? [];
        })
        .finally(() => { scanning = undefined; });

    return scanning;
}

async function apply_profile(page?: number, refresh = false): Promise<void> {
    try {
        const installedProfiles = await loadProfiles(refresh);

        if (devices.size === 0 || installedProfiles.length === 0) {
            streamDeck.logger.info("No devices or profiles yet, skipping profile switch");
            streamDeck.logger.info(`Devices count: ${devices.size}`);
            streamDeck.logger.info(`Profiles count: ${installedProfiles.length}`);
            return;
        }

        const deckmaniaProfiles = installedProfiles.filter(
            p => p.installedBy === PLUGIN_UUID
        );

        for (const device of devices.values()) {
            if (pendingProfile && pendingProfile.page === undefined) return;

            const deviceId = device.id;
            const deviceType = device.type;
            const deviceName = device.name || "Unknown Device";
            streamDeck.logger.info(`Update profile for ${deviceName} (id: ${deviceId}, type: ${deviceType})`);

            const lastProfile = findLastProfileForDevice(deckmaniaProfiles, deviceId, deviceType);
            if (!lastProfile) {
                streamDeck.logger.warn(`⚠️ No DeckMania profile found for ${deviceName}, moving to next device`);
                continue;
            }

            if (page === undefined) {
                try {
                    await streamDeck.profiles.switchToProfile(deviceId);
                    streamDeck.logger.info(`🔁 Reset profile for ${deviceName}`);
                } catch (err) {
                    streamDeck.logger.error(`❌ Failed to reset profile for ${deviceName}:`, err);
                }
                continue;
            }

            if (lastProfile.numPages <= 0) {
                streamDeck.logger.warn(
                    `⚠️ Profile '${lastProfile.name}' has no pages on ${deviceName}, moving to next device`
                );
                continue;
            }

            const targetPage = page >= 0 && page < lastProfile.numPages ? page : 0;
            try {
                const targetProfileName = lastProfile.preconfigured || PRECONFIGURED_NAME;
                await streamDeck.profiles.switchToProfile(deviceId, targetProfileName, targetPage);
                streamDeck.logger.info(
                    `✅ Switched '${lastProfile.name}' (${lastProfile.model}, ${lastProfile.numPages} pages, preconfigured: '${targetProfileName}') on ${deviceName} to page ${targetPage}`
                );
            } catch (err) {
                streamDeck.logger.error(`❌ Failed to switch profile '${lastProfile.name}' for ${deviceName}:`, err);
            }
        }
    } catch (err) {
        streamDeck.logger.error("update_profile() failed:", err);
    }
}

async function get_installed_profiles(): Promise<InstalledProfile[]> {
    const candidateDirs: string[] = [];

    if (os.platform() === "win32") {
        candidateDirs.push(
            path.join(os.homedir(), "AppData", "Roaming", "Elgato", "StreamDeck", "ProfilesV3"),
            path.join(os.homedir(), "AppData", "Roaming", "Elgato", "StreamDeck", "ProfilesV2")
        );
    } else if (os.platform() === "darwin") {
        const sdSupportDir = path.join(
            os.homedir(),
            "Library",
            "Application Support",
            "com.elgato.StreamDeck"
        );
        candidateDirs.push(
            path.join(sdSupportDir, "ProfilesV3"),
            path.join(sdSupportDir, "ProfilesV2")
        );
    } else {
        streamDeck.logger.warn("Unsupported operating system.");
        return [];
    }

    let baseDir: string | undefined;
    let folders;
    for (const dir of candidateDirs) {
        try {
            folders = await fs.readdir(dir, { withFileTypes: true });
            baseDir = dir;
            break;
        } catch (error) {
            if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
                continue;
            }
            throw error;
        }
    }

    if (!baseDir) {
        streamDeck.logger.warn("Profiles folder not found in:", candidateDirs.join(", "));
        return [];
    }

    const foundProfiles: InstalledProfile[] = [];

    for (const dir of folders ?? []) {
        if (!dir.isDirectory()) continue;

        const manifestPath = path.join(baseDir, dir.name, "manifest.json");

        try {
            const manifestData = await fs.readFile(manifestPath, "utf8");
            const data = JSON.parse(manifestData);

            const deviceUuid =
                typeof data.Device?.UUID === "string" && data.Device.UUID.trim().length > 0
                    ? data.Device.UUID
                    : undefined;
            const model = data.Device?.Model || "Unknown";
            const installedBy = data.InstalledByPluginUUID || "Unknown";
            const name = data.Name || "Unnamed";
            const preconfigured =
                typeof data.PreconfiguredName === "string" && data.PreconfiguredName.trim().length > 0
                    ? data.PreconfiguredName
                    : undefined;

            const numPages = Array.isArray(data.Pages?.Pages)
                ? data.Pages.Pages.length
                : 0;

            foundProfiles.push({
                folder: dir.name,
                deviceUuid,
                model,
                installedBy,
                name,
                preconfigured,
                numPages,
            });
        } catch {
            // Skip invalid manifests and continue scanning the remaining profiles.
        }
    }

    streamDeck.logger.info("### Installed profiles:", JSON.stringify(foundProfiles, null, 2));
    return foundProfiles;
}

export async function update_profiles_list() {
    await loadProfiles(true);
    streamDeck.logger.info("Profiles updated");
}

export function update_devices(
    id: string,
    isConnected: boolean,
    name: string,
    sizeOrType: any,
    maybeType?: any
) {
    if (!isConnected) {
        devices.delete(id);
        profiles = undefined;
        return;
    }

    const resolvedType = typeof maybeType === "number"
        ? maybeType
        : typeof sizeOrType === "number"
            ? sizeOrType
            : -1;

    const device: ConnectedDevice = {
        id,
        type: resolvedType,
        name: name ?? "Unknown",
    };

    devices.set(id, device);
    profiles = undefined;
    streamDeck.logger.info("Device EVENT:", JSON.stringify(device, null, 2));
}

let pendingProfile: { page?: number; refresh: boolean } | undefined;
let profileUpdateTask: Promise<void> | undefined;

async function drainProfileQueue(): Promise<void> {
    while (pendingProfile) {
        const request = pendingProfile;
        pendingProfile = undefined;
        await apply_profile(request.page, request.refresh);
    }
}

function queueProfileUpdate(page?: number, refresh = false): Promise<void> {
    pendingProfile = { page, refresh };
    if (profileUpdateTask) return profileUpdateTask;

    profileUpdateTask = drainProfileQueue().finally(() => {
        profileUpdateTask = undefined;
        if (pendingProfile) {
            const next = pendingProfile;
            pendingProfile = undefined;
            queueProfileUpdate(next.page, next.refresh);
        }
    });
    return profileUpdateTask;
}

export function update_profile(page?: number, refresh = false): Promise<void> {
    return queueProfileUpdate(page, refresh);
}

bridge_emitter.on("update_profile", (page: number | undefined = undefined, refresh = false) => {
    streamDeck.logger.info(`\n****** Bridge > Update profile:`, page);
    void update_profile(page, refresh);
    logButtons_start();
});