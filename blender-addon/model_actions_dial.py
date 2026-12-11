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


class ActionDial(Action):
    """Rotary encoder / touch strip action supporting scroll, press, and index touch checks."""

    def __init__(self, button_payload: dict):
        super().__init__(button_payload)
        settings = button_payload.get("settings") or {}
        self.checks = settings.get("checks")
        self.index = int(settings.get("index"))
        self.value = None
        self.checkScript = self.make_check_script()

    def execute(self, data: dict):
        """Handle scroll, onPress, and onTouch dial events from Stream Deck."""
        if "event" not in data:
            return None

        payload = self.attributes_payload()
        payload["undo"] = True
        payload["redraw"] = False
        event_name = data["event"]

        match event_name:
            case "scroll":
                if "script" in data:
                    script_line = data['script']
                    payload["script"] = f"{script_line}\n"
                    return payload
                logger.warning("DM > ACTION DIAL > Action Dial data incomplete: %s", data)

            case "onPress":
                if "onPress" in data:
                    if data["onPress"] != "":
                        press_line = data['onPress']
                        payload["script"] = f"{press_line}\n"
                        return payload
                else:
                    logger.warning("DM > ACTION DIAL > Action Dial data incomplete: %s", data)

            case "onTouch":
                if "index" in data:
                    self.index = data["index"]
                    self.checkScript = self.make_check_script()
                else:
                    logger.warning("DM > ACTION DIAL > Action Dial data incomplete: %s", data)

        return None

    def make_check_script(self):
        """Build polling script for the currently selected dial check slot."""
        if self.checks and self.checks[self.index]:
            check_data = self.checks[self.index]
            check_script = check_data["check"]
            check_value = check_data["checkValue"]
            if check_script or check_value:
                script = (
                    f"{check_script}\n"
                    "data = dict()\n"
                    f"data['id'] = '{self.id}'\n"
                    f"data['value'] = {check_value}\n"
                    "send_to_controller('dial',data)\n"
                )
                payload = self.attributes_payload()
                payload["script"] = script
                payload["undo"] = False
                return payload
        return None

    def check_change(self, data: dict):
        """Return update_dial payload when dial value changes."""
        output = None
        if self.value != data["value"]:
            payload = {
                "deviceId": self.deviceId,
                "id": self.id,
                "type": self.type,
                "value": str(data["value"]),
            }
            output = {"event": "update_dial", "data": payload}
        self.value = data["value"]
        return output


def register():
    logger.info("DM > ACTION DIAL > Model Actions Dial Register")


def unregister():
    logger.info("DM > ACTION DIAL > Model Actions Dial Unregister")
