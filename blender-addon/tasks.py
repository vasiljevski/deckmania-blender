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
"""
Phase tasks track execution progress and state transitions for the controller loop.
Phases:
    - register
    - connect
    - init_page_checks
    - open_page
    - log_buttons
    - page_ready
    - sleep
    - reconnect

Statuses:
    - STARTING
    - RUNNING
    - FINISHED
"""

import logging
import sys

logger = logging.getLogger("DeckMania")

REQUIRED_SUBMODULES = (
    "preferences",
    "logging_setup",
    "window_monitor",
    "action_dispatcher",
    "controller",
    "tasks",
    "view_blender",
    "view_streamdeck",
    "model_pages",
    "model_actions",
    "model_actions_script",
    "model_actions_tool",
    "model_actions_dial",
    "model_actions_switch",
    "model_actions_dialog",
    "model_actions_pie",
)

REQUIRED_MODULES = tuple(f"{__package__}.{sub}" for sub in REQUIRED_SUBMODULES)

NEXT_TASK = {
    "register": "connect",
    "connect": "init_page_checks",
    "init_page_checks": "open_page",
    "open_page": "log_buttons",
    "log_buttons": "page_ready",
    "page_ready": "sleep",
    "sleep": "open_page",
    "reconnect": "connect",
}

task = {
    name: {"name": name, "state": None, "next": next_name, "data": {}}
    for name, next_name in NEXT_TASK.items()
}
task["register"]["data"] = list(REQUIRED_MODULES)

task_active = task["register"]


def register_check() -> bool:
    """Verify that all required DeckMania submodules are present in sys.modules."""
    for module_name in REQUIRED_MODULES:
        logger.info("DM > TASKS > REGISTER CHECK > Module: %s", module_name)
        if module_name not in sys.modules:
            return False
    return True


def set_active_task(task_name: str | bool = False):
    """Switch active task and reset its status to STARTING."""
    global task_active
    logger.info('DM > TASKS > SET ACTIVE TASK > Task: "%s"', task_name)
    if task_name:
        task_active = task[task_name]
        task_active["state"] = "STARTING"


def get_active_task() -> dict:
    """Return the currently active task dictionary."""
    return task_active


def set_task_state(state: str) -> dict:
    """Update active task state; advance to next task when FINISHED."""
    global task_active
    task_active["state"] = state
    if state == "FINISHED":
        set_active_task(task_active["next"])
    return get_active_task()


def register():
    logger.info("DM > TASKS > Tasks Register")


def unregister():
    logger.info("DM > TASKS > Tasks Unregister")
