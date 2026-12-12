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

from .model_actions import Action

logger = logging.getLogger("DeckMania")


class ActionScript(Action):
    """Standard script action with optional Properties editor context focus."""

    def __init__(self, button_payload: dict):
        super().__init__(button_payload)

    def execute(self, data: dict):
        """Build script payload for execution when button is pressed."""
        if "script" in data and "focus" in data:
            script = data["script"] + "\n"
            focus = data["focus"]
            if focus != "None":
                script += (
                    "bpy.ops.wm.redraw_timer(type='DRAW_WIN_SWAP', iterations=1)\n"
                    "for area in bpy.context.screen.areas:\n"
                    "    if area.type == 'PROPERTIES':\n"
                    f"        area.spaces.active.context = '{focus}'\n"
                )
            payload = self.attributes_payload()
            payload["script"] = script
            payload["undo"] = True
            payload["redraw"] = False
            return payload

        logger.warning("DM > ACTION SCRIPT > Action Script data incomplete: %s", data)
        return None


def register():
    logger.info("DM > ACTION SCRIPT > Model Actions Script Register")


def unregister():
    logger.info("DM > ACTION SCRIPT > Model Actions Script Unregister")
