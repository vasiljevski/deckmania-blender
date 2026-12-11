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
import bpy

logger = logging.getLogger("DeckMania")


def get_prefs():
    """Return add-on preferences instance."""
    return bpy.context.preferences.addons[__package__].preferences


def get_page():
    """Evaluate page rules in order and return target 0-based Stream Deck page index."""
    logger.info("DM > PAGES > GET PAGE")
    prefs = get_prefs()

    if not prefs.pages:
        logger.warning("DM > PAGES > GET PAGE > Pages definition is empty or not found.")
        return None

    active_obj = bpy.context.object
    obj_type = active_obj.type if active_obj else None
    obj_mode = active_obj.mode if active_obj else None
    workspace = bpy.context.workspace.name

    page = 0

    for rule in prefs.pages:
        if rule.type == "OBJECT":
            if not active_obj:
                continue

            match_type = rule.obj_type == "ANY" or rule.obj_type == obj_type
            match_mode = rule.obj_mode == "ANY" or rule.obj_mode == obj_mode

            if match_type and match_mode:
                page = rule.page - 1

        elif rule.type == "WORKSPACE":
            if rule.workspace_name == workspace:
                page = rule.page - 1

        elif rule.type == "CUSTOM":
            if rule.custom_criteria:
                try:
                    eval_context = {"bpy": bpy, "context": bpy.context}
                    if eval(rule.custom_criteria, eval_context):
                        page = rule.page - 1
                except Exception as e:
                    logger.error("DM > PAGES > GET PAGE > Custom criteria error: %s", e)

    return page


def register():
    logger.info("DM > PAGES > Model Pages Register")


def unregister():
    logger.info("DM > PAGES > Model Pages Unregister")
