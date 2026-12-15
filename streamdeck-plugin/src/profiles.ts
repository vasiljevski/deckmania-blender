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

function loadProfiles(refresh = false): Promise<InstalledProfile[]> {
    if (scanning) return scanning;
    if (!refresh && profiles) return Promise.resolve(profiles);

    const scan: Promise<InstalledProfile[]> = get_installed_profiles()
        .then(result => {
            // A device change invalidates both the cache and any outstanding scan.
            if (scanning !== scan) return [];
            profiles = result.length ? result : undefined;
            return result;
        })
        .catch(err => {
            streamDeck.logger.error("Unable to read profiles", err);
            return scanning === scan ? profiles ?? [] : [];
        })
        .finally(() => {
            if (scanning === scan) scanning = undefined;
        });
    scanning = scan;
    return scan;
}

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

function findProfileForDevice(
    candidates: InstalledProfile[],
    deviceId: string,
    deviceType: number
): InstalledProfile | undefined {
    const id = normalizeId(deviceId);
    const models = get_model_codes_for_type(deviceType);
    let best: InstalledProfile | undefined;
    let bestRank = 0;
    for (const profile of candidates) {
        const uuid = normalizeId(profile.deviceUuid);
        let rank: number;
        if (uuid && uuid === id) rank = 3;
        else if (uuid && id && (id.includes(uuid) || uuid.includes(id))) rank = 2;
        else if (models.some(code => profile.model.includes(code))) rank = 1;
        else continue;

        if (!best || rank > bestRank || (rank === bestRank && profile.numPages > best.numPages)) {
            best = profile;
            bestRank = rank;
        }
    }
    return best;
}

// An empty queue and a request to restore automatic switching are distinct.
let pendingProfile: { page?: number; refresh: boolean } | undefined;
let switching: Promise<void> | undefined;

export function update_profile(page?: number, refresh = false): Promise<void> {
    pendingProfile = { page, refresh };
    switching ??= drainProfileQueue();
    return switching;
}

async function drainProfileQueue(): Promise<void> {
    try {
        while (pendingProfile) {
            const { page, refresh } = pendingProfile;
            pendingProfile = undefined;
            await applyProfile(page, refresh);
        }
    } finally {
        switching = undefined;
    }
}

async function applyProfile(page: number | undefined, refresh: boolean): Promise<void> {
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

            const profile = findProfileForDevice(deckmaniaProfiles, deviceId, deviceType);
            if (!profile) {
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

            if (profile.numPages === 0) continue;
            const targetPage = page < 0 || page >= profile.numPages ? 0 : page;

            try {
                const targetProfileName = profile.preconfigured || PRECONFIGURED_NAME;
                await streamDeck.profiles.switchToProfile(deviceId, targetProfileName, targetPage);
                streamDeck.logger.info(
                    `✅ Switched '${profile.name}' (${profile.model}, ${profile.numPages} pages, preconfigured: '${targetProfileName}') on ${deviceName} to page ${targetPage}`
                );
            } catch (err) {
                streamDeck.logger.error(`❌ Failed to switch profile '${profile.name}' for ${deviceName}:`, err);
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
    for (const dir of candidateDirs) {
        try {
            await fs.access(dir);
            baseDir = dir;
            break;
        } catch {
            // Try next directory
        }
    }

    if (!baseDir) {
        throw new Error("Profiles folder not found in " + candidateDirs.join(", "));
    }

    const foundProfiles: InstalledProfile[] = [];
    const folders = await fs.readdir(baseDir, { withFileTypes: true });

    for (const dir of folders) {
        if (!dir.isDirectory()) continue;

        const manifestPath = path.join(baseDir, dir.name, "manifest.json");

        try {
            const manifestData = await fs.readFile(manifestPath, "utf8");
            const data = JSON.parse(manifestData);

            const deviceUuid =
                typeof data.Device?.UUID === "string" && data.Device.UUID.trim().length > 0
                    ? data.Device.UUID
                    : undefined;
            const model = typeof data.Device?.Model === "string" ? data.Device.Model : "Unknown";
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
            // A missing or malformed manifest should not hide other profiles.
        }
    }
    return foundProfiles;
}

export async function update_profiles_list() {
    await loadProfiles(true);
}

export function update_devices(
    id: string,
    isConnected: boolean,
    name: string,
    sizeOrType: any,
    maybeType?: any
) {
    profiles = undefined;
    scanning = undefined;
    if (!isConnected) {
        devices.delete(id);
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
    streamDeck.logger.info("Device EVENT:", JSON.stringify(device, null, 2));
}

bridge_emitter.on("update_profile", (page: number | undefined = undefined, refresh = false) => {
    streamDeck.logger.info(`\n****** Bridge > Update profile:`, page);
    void update_profile(page, refresh);
    logButtons_start();
});
