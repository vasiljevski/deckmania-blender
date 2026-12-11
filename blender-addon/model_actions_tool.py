# SPDX-License-Identifier: GPL-3.0-or-later
#
# DeckMania - Stream Deck integration for Blender
# Copyright (C) 2024-2026 Igor Kekeljevic, Nikola Vasiljevski
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.
import logging
import bpy  # Required for eval() conditions inside check_change()

from .model_actions import Action

logger = logging.getLogger("DeckMania")

active_tools = None


def active_tools_reset():
    """Clear cached active tool list on page transitions."""
    global active_tools
    active_tools = None


def tools_check(buttons):
    """Compare active tool condition results and emit update_tool payload on change."""
    if not buttons:
        return None

    global active_tools
    current_active_tools = [
        button.id
        for button in buttons
        if button.type == "com.deckmania.blender.tool" and button.check_change()
    ]

    if active_tools != current_active_tools:
        active_tools = current_active_tools
        return {"event": "update_tool", "data": active_tools}

    return None


class ActionTool(Action):
    """Tool state indicator action whose active state is evaluated via Python condition."""

    def __init__(self, button_payload: dict):
        super().__init__(button_payload)
        settings = button_payload.get("settings") or {}
        self.if_condition = settings.get("if_condition")

    def execute(self, data: dict):
        """Build script payload that runs action script and notifies controller of tool change."""
        if "script" in data:
            script = data["script"] + "\n" + "send_to_controller('tool', {})"
            payload = self.attributes_payload()
            payload["script"] = script
            payload["redraw"] = True
            return payload

        logger.warning("DM > ACTION TOOL > Action Tool data incomplete: %s", data)
        return None

    def check_change(self):
        """Evaluate if_condition expression in current Blender context."""
        try:
            condition = self.if_condition
            if condition is None:
                return False
            return bool(eval(condition))
        except Exception as e:
            logger.error(
                "DM > ACTION TOOL > Action Tool Check Error for %s, %s: %s",
                self.id,
                self.coords,
                e,
            )
            return None


def register():
    logger.info("DM > ACTION TOOL > Model Actions Tool Register")


def unregister():
    logger.info("DM > ACTION TOOL > Model Actions Tool Unregister")
