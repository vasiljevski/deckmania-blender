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
import json
import logging

from .model_actions_dial import ActionDial
from .model_actions_dialog import ActionDialog
from .model_actions_pie import ActionPie, ActionPieGen
from .model_actions_script import ActionScript
from .model_actions_switch import ActionSwitch
from .model_actions_tool import ActionTool, tools_check

logger = logging.getLogger("DeckMania")

STATEFUL_EVENTS = frozenset({"dial", "switch", "dialog", "pie"})
SUPPORTED_EVENTS = frozenset({"script", "tool", "dial", "switch", "dialog", "pie"})


def parse_logged_buttons(buttons_log: dict, pie_manager: ActionPieGen) -> tuple[list, list]:
    """Instantiate action models and register pie menus from Stream Deck log_buttons data."""
    parsed_buttons = []
    parsed_checks = []
    pie_manager.unregister()

    for _button_id, button_payload in buttons_log.items():
        action_type = button_payload.get("type")
        if not action_type:
            continue

        match action_type:
            case "com.deckmania.blender.script":
                parsed_buttons.append(ActionScript(button_payload))

            case "com.deckmania.blender.tool":
                parsed_buttons.append(ActionTool(button_payload))

            case "com.deckmania.blender.dial":
                dial = ActionDial(button_payload)
                parsed_buttons.append(dial)
                if dial.checks:
                    parsed_checks.append(dial)

            case "com.deckmania.blender.switch":
                switch = ActionSwitch(button_payload)
                parsed_buttons.append(switch)
                if switch.stateVar != "":
                    parsed_checks.append(switch)

            case "com.deckmania.blender.dialog":
                dialog_action = ActionDialog(button_payload)
                parsed_buttons.append(dialog_action)
                if dialog_action.prop != "":
                    parsed_checks.append(dialog_action)

            case "com.deckmania.blender.pie":
                pie_action = ActionPie(button_payload)
                parsed_buttons.append(pie_action)
                if pie_action.prop != "":
                    parsed_checks.append(pie_action)
                pie_manager.add_pie(button_payload)

    pie_manager.register()
    return parsed_buttons, parsed_checks


def build_execution_payload(buttons: list | None, btn_id: str, data: dict) -> dict | None:
    """Find matching button by ID and build its execution script payload."""
    if not buttons:
        return None
    for button in buttons:
        if btn_id == button.id:
            return button.execute(data)
    return None


def get_button_check_script(buttons: list | None, btn_id: str) -> dict | None:
    """Return polling checkScript payload for a stateful button if defined."""
    if not buttons:
        return None
    for button in buttons:
        if btn_id == button.id:
            return getattr(button, "checkScript", None)
    return None


def evaluate_tools_update(buttons: list | None) -> dict | None:
    """Evaluate active tool conditions and return update_tool payload on change."""
    return tools_check(buttons)


def evaluate_action_update(checks_list: list | None, data: dict) -> dict | None:
    """Evaluate state change for a polled stateful action (dial/switch/dialog/pie)."""
    logger.info("<<<=== DM > CTRL > CHECK CHANGE FOR ACTION:\n%s", json.dumps(data))
    if not checks_list:
        return None
    target_id = data.get("id")
    for button in checks_list:
        if button.id == target_id:
            return button.check_change(data)
    return None
