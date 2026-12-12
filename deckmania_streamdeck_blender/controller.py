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
from dataclasses import dataclass, field
import json
import queue
import time
import bpy
from bpy.app.handlers import persistent

from . import (
    action_dispatcher,
    model_pages,
    tasks,
    view_blender,
    view_streamdeck,
)
from .logging_setup import DEBUG_INTERVAL_MULTIPLIER, IS_DEBUG, logger
from .model_actions_dialog import (
    register as register_action_dialog,
    unregister as unregister_action_dialog,
)
from .model_actions_pie import (
    ActionPieGen,
    register as register_action_pie,
    unregister as unregister_action_pie,
)
from .model_actions_tool import active_tools_reset
from .window_monitor import WindowFocusMonitor

logger.warning("DeckMania Logger initialized and console output active.")


###############################################################################
# CONTROLLER STATE & QUEUES
###############################################################################

@dataclass
class ControllerState:
    """Grouped runtime state for Stream Deck pages, polling, and Blender flags."""

    interval: float = 0.5
    instant_interval: float = 0.05
    page: int | None = None
    page_new: int = 0
    buttons: list | None = None
    action_checks: list | None = None
    action_checks_i: int = 0
    action_check_counter: int = 0
    action_checks_chunk: int = 0
    action_checks_frequency: int = 0
    action_checks_force_all: bool = False
    page_check_counter: int = 0
    auto_page_switch: bool = True
    update_streamdeck_data: list = field(default_factory=list)
    is_active: bool = True
    is_rendering: bool = False
    is_playback: bool = False
    is_subscribed: bool = False
    len_windows: int = 1
    open_page_timestamp: int = 0
    interval_timestamp: int = field(default_factory=lambda: int(time.time()))


state = ControllerState()
pie_manager = ActionPieGen()
focus_monitor: WindowFocusMonitor | None = None

exec_queue: queue.Queue = queue.Queue()
checks_queue: queue.Queue = queue.Queue()
instant_queue: queue.Queue = queue.Queue()


def get_prefs():
    """Return add-on preferences instance."""
    return bpy.context.preferences.addons[__package__].preferences


def _drain_queue(q: queue.Queue):
    """Drain all pending items from a queue safely."""
    while not q.empty():
        try:
            q.get_nowait()
        except queue.Empty:
            break


def queue_clear():
    """Clear pending execution, polling, and instant queues."""
    _drain_queue(exec_queue)
    _drain_queue(checks_queue)
    _drain_queue(instant_queue)


def clear_page_vars():
    """Reset page-scoped state before loading a new Stream Deck page."""
    state.buttons = None
    active_tools_reset()
    state.action_checks = None
    state.action_checks_i = 0
    state.update_streamdeck_data = []
    queue_clear()


###############################################################################
# INBOUND DISPATCH (STREAM DECK & BLENDER)
###############################################################################

def view_streamdeck_receive(payload: dict):
    """
    Handle incoming messages from the Stream Deck WebSocket thread.
    Runs on a background thread; never call bpy APIs directly here.
    """
    btn_id = payload.get("id")
    event = payload.get("event")
    data = payload.get("data")

    logger.info(
        "<<<=== DM > CTRL > RECEIVED FROM STREAMDECK: \n\tID: %s\n\tEvent: %s\n\tData: %s\n",
        btn_id,
        event,
        data,
    )

    match event:
        case "conn_close":
            tasks.set_active_task("reconnect")

        case "log_buttons":
            if IS_DEBUG:
                ms = int(time.time() * 1000) - state.open_page_timestamp
                logger.debug("<<<=== DM > RECEIVED FROM STREAMDECK > Buttons received in %dms.", ms)
            state.buttons, state.action_checks = action_dispatcher.parse_logged_buttons(
                data, pie_manager
            )

        case _ if event in action_dispatcher.SUPPORTED_EVENTS:
            is_stateful = event in action_dispatcher.STATEFUL_EVENTS
            if is_stateful:
                state.action_checks_force_all = True

            execute_script = action_dispatcher.build_execution_payload(
                state.buttons, btn_id, data
            )
            if execute_script:
                exec_queue.put(execute_script)
                if is_stateful:
                    check_script = action_dispatcher.get_button_check_script(
                        state.buttons, btn_id
                    )
                    if check_script:
                        checks_queue.put(check_script)


def check_change_for_tools():
    """Poll active tools and queue Stream Deck update payload if changed."""
    output = action_dispatcher.evaluate_tools_update(state.buttons)
    if output:
        state.update_streamdeck_data.append(output)


def view_blender_receive(payload: dict):
    """Handle state/error reports emitted from Blender script execution."""
    task_active = tasks.get_active_task()
    if view_streamdeck.SERVER is None or task_active["name"] != "page_ready":
        return

    logger.info("<<<=== DM > CTRL > RECEIVED FROM BLENDER:\n%s", json.dumps(payload))
    event = payload.get("event")
    data = payload.get("data")

    match event:
        case "tool":
            check_change_for_tools()

        case _ if event in action_dispatcher.STATEFUL_EVENTS:
            output = action_dispatcher.evaluate_action_update(state.action_checks, data)
            if output:
                state.update_streamdeck_data.append(output)

        case "button_show":
            state.update_streamdeck_data.append({"event": "button_show", "data": data})


###############################################################################
# INTERVAL & PHASE EXECUTION
###############################################################################

def _flush_script_queue(q: queue.Queue, label: str):
    while not q.empty():
        try:
            data = q.get_nowait()
            if data:
                view_blender.exec_scripts(data)
        except Exception as e:
            logger.error("DM > %s > Queue Error: %s", label, e)


def _schedule_action_checks():
    if not state.action_checks:
        return

    if state.action_checks_force_all:
        logger.info("DM > CTRL > INTERVAL > Checks Force All")
        for check in state.action_checks:
            try:
                if check.checkScript:
                    checks_queue.put(check.checkScript)
            except Exception as e:
                logger.error("DM > CTRL > INTERVAL > Error processing check: %s", e)
        state.action_checks_force_all = False
        state.action_check_counter = 0
        return

    if state.action_check_counter < state.action_checks_frequency:
        return

    seen_ids = set()
    for _ in range(state.action_checks_chunk):
        try:
            button = state.action_checks[state.action_checks_i]
            btn_id = button.id
            if button.checkScript and btn_id not in seen_ids:
                checks_queue.put(button.checkScript)
                if btn_id:
                    seen_ids.add(btn_id)
        except Exception as e:
            logger.error("DM > CTRL > INTERVAL > Error processing check: %s", e)

        state.action_checks_i = (state.action_checks_i + 1) % len(state.action_checks)

    state.action_check_counter = 0


def _handle_open_page_task(task_active: dict) -> dict:
    if task_active["state"] == "STARTING":
        prefs = get_prefs()
        state.action_checks_frequency = prefs.action_checks_frequency
        state.action_checks_chunk = prefs.action_checks_chunk
        state.interval = prefs.interval * DEBUG_INTERVAL_MULTIPLIER
        state.auto_page_switch = prefs.auto_page_switch
        clear_page_vars()
        state.open_page_timestamp = int(time.time() * 1000)
        view_streamdeck.send_to_streamdeck(
            {
                "event": "openPage",
                "data": {"page": state.page_new},
                "timestamp": state.open_page_timestamp,
            }
        )
        view_blender.statusbar("Wait for the Stream Deck page to be opened...", 20)
        return tasks.set_task_state("RUNNING")

    if state.buttons is not None:
        state.page = state.page_new
        return tasks.set_task_state("FINISHED")

    return task_active


def _handle_page_ready_task(task_active: dict) -> dict:
    if task_active["state"] == "STARTING":
        check_change_for_tools()
        state.action_checks_force_all = True
        task_active = tasks.set_task_state("RUNNING")

    _flush_script_queue(exec_queue, "INTERVAL")

    if state.update_streamdeck_data:
        view_streamdeck.send_to_streamdeck(
            {
                "event": "updateStreamdeck",
                "data": state.update_streamdeck_data,
                "timestamp": int(time.time() * 1000),
            }
        )
        state.update_streamdeck_data = []

    state.action_check_counter += 1
    _schedule_action_checks()
    _flush_script_queue(checks_queue, "CHECKS")

    if state.auto_page_switch:
        state.page_check_counter += 1
        if state.page_check_counter >= state.action_checks_frequency:
            state.page_new = model_pages.get_page()
            if state.page != state.page_new:
                tasks.set_active_task("open_page")
                return tasks.get_active_task()
            state.page_check_counter = 0
            logger.info(
                "DM > CTRL > INTERVAL > Check Page: %s, new: %s",
                state.page,
                state.page_new,
            )

    return task_active


def exec_interval():
    """Main-thread timer marshaling WebSocket events, state checks, and phase progression."""
    if not instant_queue.empty():
        logger.info("DM > CTRL > INTERVAL > Instant interval override.")
        return state.interval

    active_now = focus_monitor.is_blender_active if focus_monitor else False
    logger.info("DM > CTRL > INTERVAL > Is Blender active: %s", active_now)
    if active_now != state.is_active:
        logger.info("DM > CTRL > INTERVAL > Blender state changed: %s", active_now)
        if active_now is False:
            view_streamdeck.send_to_streamdeck(
                {
                    "event": "isBlenderActive",
                    "data": {"state": active_now},
                    "timestamp": int(time.time() * 1000),
                }
            )
        else:
            tasks.set_active_task("connect")
        state.is_active = active_now

    if not state.is_active or state.is_rendering:
        logger.info(
            "DM > CTRL > INTERVAL > Interval paused (isActive: %s, isRendering: %s, isPlayback: %s)",
            state.is_active,
            state.is_rendering,
            state.is_playback,
        )
        return state.interval * 4

    tmp_len = len(bpy.context.window_manager.windows)
    if state.len_windows != tmp_len:
        if state.len_windows > tmp_len:
            logger.info("DM > CTRL > INTERVAL > Windows Closed")
            state.page = None
            tasks.set_active_task("open_page")
        state.len_windows = tmp_len
        return state.interval

    task_active = tasks.get_active_task()
    if IS_DEBUG:
        ms = int(time.time() * 1000 - state.interval_timestamp)
        logger.debug(
            "=== DM > CTRL > INTERVAL > Active Task: %s, Last Interval: %dms ===",
            task_active["name"],
            ms,
        )
        state.interval_timestamp = int(time.time() * 1000)

    match task_active["name"]:
        case "register":
            state.is_subscribed = False
            if tasks.register_check():
                task_active = tasks.set_task_state("FINISHED")
            elif task_active["state"] == "STARTING":
                task_active = tasks.set_task_state("RUNNING")

        case "reconnect":
            view_blender.statusbar("ALERT: Blender is NOT CONNECTED to the Streamdeck!")
            task_active = tasks.set_task_state("FINISHED")

        case "connect":
            if task_active["state"] == "STARTING":
                state.page = None
                if view_streamdeck.SERVER is None:
                    view_streamdeck.ensure_thread_is_running()
                task_active = tasks.set_task_state("RUNNING")
            if view_streamdeck.SERVER is not None:
                view_blender.statusbar("INFO: Blender is connected to the Streamdeck...")
                task_active = tasks.set_task_state("FINISHED")

        case "init_page_checks":
            if not state.is_subscribed:
                if view_blender.subsriptions_init():
                    state.is_subscribed = True
                if task_active["state"] == "STARTING":
                    task_active = tasks.set_task_state("RUNNING")
            else:
                view_blender.reset_pages_states()
                task_active = tasks.set_task_state("FINISHED")

        case "open_page":
            task_active = _handle_open_page_task(task_active)

        case "log_buttons":
            if task_active["state"] == "STARTING":
                task_active = tasks.set_task_state("FINISHED")

        case "page_ready":
            task_active = _handle_page_ready_task(task_active)

    logger.info(
        "DM > CTRL > INTERVAL > Task: %s, State: %s, Page: %s",
        task_active["name"],
        task_active["state"],
        state.page,
    )
    return state.interval


def exec_instant_interval():
    """High-frequency timer for low-latency actions such as pie menu gestures."""
    if not state.is_active or state.is_rendering:
        logger.info(
            "DM > CTRL > INSTANT > Interval paused (isActive: %s, isRendering: %s, isPlayback: %s)",
            state.is_active,
            state.is_rendering,
            state.is_playback,
        )
        return state.instant_interval * 40

    _flush_script_queue(instant_queue, "INSTANT")
    return state.instant_interval


###############################################################################
# BLENDER LIFECYCLE & REGISTRATION
###############################################################################

@persistent
def on_load(dummy):
    if not bpy.app.timers.is_registered(exec_interval):
        bpy.app.timers.register(exec_interval, first_interval=state.interval)
    if not bpy.app.timers.is_registered(exec_instant_interval):
        bpy.app.timers.register(exec_instant_interval, first_interval=state.instant_interval)
    tasks.set_active_task("register")


@persistent
def on_save(dummy):
    if not view_blender.subsriptions_init():
        tasks.set_active_task("init_page_checks")


@persistent
def set_render_state_true(scene):
    state.is_rendering = True


@persistent
def set_render_state_false(scene):
    state.is_rendering = False


@persistent
def set_playback_state_true(scene):
    state.is_playback = True


@persistent
def set_playback_state_false(scene):
    state.is_playback = False


def register():
    logger.info("DM > CTRL > Controller Register")
    global focus_monitor

    bpy.app.timers.register(exec_interval, first_interval=state.interval)
    bpy.app.handlers.load_post.append(on_load)
    bpy.app.handlers.save_post.append(on_save)
    bpy.app.handlers.render_init.append(set_render_state_true)
    bpy.app.handlers.render_cancel.append(set_render_state_false)
    bpy.app.handlers.render_complete.append(set_render_state_false)
    bpy.app.handlers.animation_playback_pre.append(set_playback_state_true)
    bpy.app.handlers.animation_playback_post.append(set_playback_state_false)

    tasks.register()
    view_blender.register()
    view_streamdeck.register()
    model_pages.register()
    register_action_dialog()
    register_action_pie()

    if focus_monitor is None:
        focus_monitor = WindowFocusMonitor(interval=0.5)
        focus_monitor.start()

    bpy.app.timers.register(exec_instant_interval, first_interval=state.instant_interval)


def unregister():
    logger.info("DM > CTRL > Controller Unregister")
    global focus_monitor

    if bpy.app.timers.is_registered(exec_interval):
        bpy.app.timers.unregister(exec_interval)

    for handler_list, fn in (
        (bpy.app.handlers.load_post, on_load),
        (bpy.app.handlers.save_post, on_save),
        (bpy.app.handlers.render_init, set_render_state_true),
        (bpy.app.handlers.render_cancel, set_render_state_false),
        (bpy.app.handlers.render_complete, set_render_state_false),
        (bpy.app.handlers.animation_playback_pre, set_playback_state_true),
        (bpy.app.handlers.animation_playback_post, set_playback_state_false),
    ):
        if fn in handler_list:
            handler_list.remove(fn)

    tasks.unregister()
    view_blender.unregister()
    view_streamdeck.unregister()
    model_pages.unregister()
    unregister_action_dialog()
    unregister_action_pie()

    if focus_monitor is not None:
        focus_monitor.stop()
        focus_monitor.join()
        focus_monitor = None

    if bpy.app.timers.is_registered(exec_instant_interval):
        bpy.app.timers.unregister(exec_instant_interval)