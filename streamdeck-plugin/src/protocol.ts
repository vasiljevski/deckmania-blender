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

import type { JsonObject } from "@elgato/streamdeck";

export type Feedback<T> = { id: string; value: T };
export type ActionUpdate =
    | { event: "update_tool"; data: string[] }
    | { event: "update_switch"; data: Feedback<0 | 1> }
    | { event: "update_dial" | "update_pie" | "update_dialog"; data: Feedback<string> }
    | { event: "button_show"; data: Feedback<"ok" | "alert"> };

export type BridgeEvents = {
    update_actions: [update: ActionUpdate];
    isBlenderActive: [state: boolean];
    update_profile: [page?: number, refresh?: boolean];
    send_to_blender: [
        event: "script" | "tool" | "dial" | "switch" | "dialog" | "pie" | "log_buttons",
        data: JsonObject,
        id: string | null
    ];
};

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isActionUpdate(item: unknown): item is ActionUpdate {
    if (!isRecord(item)) return false;
    const { event, data } = item;
    if (event === "update_tool") {
        return Array.isArray(data) && data.every(id => typeof id === "string");
    }
    if (!isRecord(data) || typeof data.id !== "string") return false;
    switch (event) {
        case "update_switch": return data.value === 0 || data.value === 1;
        case "button_show": return data.value === "ok" || data.value === "alert";
        case "update_pie":
        case "update_dialog":
        case "update_dial": return typeof data.value === "string";
        default: return false;
    }
}
