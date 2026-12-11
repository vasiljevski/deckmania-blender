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

class Action:
    """Base model for Stream Deck buttons and rotary encoders."""

    def __init__(self, button_payload: dict):
        settings = button_payload.get("settings") or {}
        self.deviceId = button_payload.get("deviceId")
        self.id = button_payload.get("id")
        self.coords = button_payload.get("coords")
        self.type = button_payload.get("type")
        self.area = settings.get("area")
        self.undo = False
        self.redraw = False

    def attributes_print(self):
        """Print all instance attributes for inspection."""
        lines = ["------------ Print Action Data"]
        for attribute, value in vars(self).items():
            lines.append(f"{attribute}: {value}")
        print("\n".join(lines))

    def attributes_payload(self) -> dict:
        """Return a dictionary copy of instance attributes for execution payloads."""
        return dict(vars(self).items())
