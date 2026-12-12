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
bl_info = {
    "name": "DeckMania for Blender",
    "author": "Kekeljevic Igor, Vasiljevski Nikola",
    "version": (2, 0, 1, 0),
    "blender": (4, 3, 0),
    "location": "Edit > Preferences > Add-ons > DeckMania for Blender",
    "warning": "",
    "description": "Connect Blender with DeckMania Streamdeck Blender Plugin",
    "doc_url": "https://deckmania.com",
    "category": "System",
}

from . import logging_setup  # noqa: F401 - ensure handlers are configured first
from . import preferences
from . import controller


def register():
    """Register Preferences and Controller modules."""
    preferences.register()
    controller.register()


def unregister():
    """Unregister Controller and Preferences modules."""
    preferences.unregister()
    controller.unregister()


if __name__ == "__main__":
    register()
