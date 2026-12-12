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


class ActionSwitch(Action):
    """Toggle/switch action polling a Blender variable/script and syncing state to Stream Deck."""

    def __init__(self, button_payload: dict):
        super().__init__(button_payload)
        settings = button_payload.get("settings") or {}
        self.stateScript = settings.get("stateScript")
        self.stateVar = settings.get("stateVar")
        self.value = None
        self.checkScript = self.make_check_script()

    def execute(self, data: dict):
        """Build script payload for switch press."""
        if "script" in data:
            payload = self.attributes_payload()
            payload["script"] = data["script"]
            payload["redraw"] = True
            return payload

        logger.warning("DM > ACTION SWITCH > Action Switch data incomplete: %s", data)
        return None

    def make_check_script(self):
        """Build polling script that evaluates stateVar and sends value back to controller."""
        if self.stateScript or self.stateVar:
            script = (
                f"{self.stateScript}\n"
                "data = dict()\n"
                f"data['id'] = '{self.id}'\n"
                f"data['value'] = {self.stateVar}\n"
                "send_to_controller('switch',data)\n"
            )
            payload = self.attributes_payload()
            payload["script"] = script
            payload["undo"] = False
            return payload
        return None

    def check_change(self, data: dict):
        """Return update_switch event when polled switch value changes."""
        output = None
        if self.value != data["value"]:
            payload = {
                "deviceId": self.deviceId,
                "id": self.id,
                "type": self.type,
                "value": 1 if data["value"] is True else 0,
            }
            output = {"event": "update_switch", "data": payload}
        self.value = data["value"]
        return output


def register():
    logger.info("DM > ACTION SWITCH > Model Actions Switch Register")


def unregister():
    logger.info("DM > ACTION SWITCH > Model Actions Switch Unregister")
