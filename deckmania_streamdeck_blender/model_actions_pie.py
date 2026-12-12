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
import math
import time
import bpy
from mathutils import Vector

from . import controller
from .model_actions import Action

logger = logging.getLogger("DeckMania")

BLENDER_TO_YOUR_INDEX = [1, 5, 3, 4, 0, 6, 2, 7]


def _safe_load_json(text):
    """Parse JSON safely, handling wrapped quote strings if needed."""
    if isinstance(text, (dict, list)):
        return text
    if not isinstance(text, str):
        raise ValueError("Not a JSON string")
    try:
        return json.loads(text)
    except Exception:
        stripped = text.strip()
        if (stripped.startswith("'") and stripped.endswith("'")) or (
            stripped.startswith('"') and stripped.endswith('"')
        ):
            inner = stripped[1:-1]
            return json.loads(inner)
    raise ValueError("Unable to parse JSON input")


class DMSB_OT_PieGesture(bpy.types.Operator):
    """Open a pie menu and detect quick directional swipe gestures."""

    bl_idname = "wm.dmsb_pie_gesture"
    bl_label = "DMSB Pie Gesture"
    bl_options = {"BLOCKING", "INTERNAL", "GRAB_CURSOR"}

    pie_name: bpy.props.StringProperty(default="")
    pie_config_data: bpy.props.StringProperty(default="{}")

    SWIPE_THRESHOLD = 40.0
    SWIPE_WINDOW = 0.8

    def invoke(self, context, event):
        if not self.pie_name:
            self.report({"ERROR"}, "Pie menu name not provided.")
            return {"CANCELLED"}

        self.start_mouse = Vector((event.mouse_region_x, event.mouse_region_y))
        self.start_time = time.time()
        self.swipe_released = False

        try:
            bpy.ops.wm.call_menu_pie(name=self.pie_name)
        except RuntimeError as e:
            self.report({"ERROR"}, f"Failed to open Pie Menu: {e}")
            return {"CANCELLED"}

        self._timer = context.window_manager.event_timer_add(0.05, window=context.window)
        context.window_manager.modal_handler_add(self)
        return {"RUNNING_MODAL"}

    def _cleanup(self, context):
        try:
            if hasattr(self, "_timer") and self._timer:
                context.window_manager.event_timer_remove(self._timer)
        except Exception:
            pass
        self._timer = None

    def modal(self, context, event):
        if event.type in {"RIGHTMOUSE", "ESC"}:
            self._cleanup(context)
            return {"CANCELLED"}

        elapsed = time.time() - self.start_time

        if self.swipe_released:
            if event.type == "TIMER" and elapsed > self.SWIPE_WINDOW:
                self._cleanup(context)
                return {"FINISHED"}
            return {"RUNNING_MODAL"}

        if event.type == "MOUSEMOVE":
            delta = Vector((event.mouse_region_x, event.mouse_region_y)) - self.start_mouse
            if delta.length >= self.SWIPE_THRESHOLD and elapsed <= self.SWIPE_WINDOW:
                if self._handle_swipe(delta.x, delta.y, context):
                    self._cleanup(context)
                    return {"FINISHED"}

            if elapsed > self.SWIPE_WINDOW:
                self.swipe_released = True
                self._cleanup(context)
                return {"FINISHED"}

            return {"RUNNING_MODAL"}

        if event.type == "LEFTMOUSE" and event.value == "RELEASE":
            self.swipe_released = True
            self._cleanup(context)
            return {"FINISHED"}

        if event.type == "TIMER" and elapsed > self.SWIPE_WINDOW:
            self.swipe_released = True
            self._cleanup(context)
            return {"FINISHED"}

        return {"RUNNING_MODAL"}

    def _handle_swipe(self, dx: float, dy: float, context) -> bool:
        try:
            button_payload = _safe_load_json(self.pie_config_data)
        except Exception as e:
            try:
                button_payload = json.loads(self.pie_config_data.replace("\\'", "'"))
            except Exception as e_inner:
                self.report({"ERROR"}, f"Bad pie_config_data: {e_inner}")
                logger.error("Failed to parse button_payload: %s", e)
                return False

        if not isinstance(button_payload, dict):
            self.report({"ERROR"}, "Invalid button payload received.")
            return False

        settings = button_payload.get("settings", {})
        pie_config = button_payload.get("config", [])

        if isinstance(pie_config, str):
            try:
                pie_config = _safe_load_json(pie_config)
            except Exception:
                logger.warning("Config was string and failed secondary parsing.")
                pie_config = []

        if not isinstance(pie_config, list):
            logger.warning("Pie config is not a list, defaulting to empty.")
            pie_config = []

        pie_config_len = len(pie_config)
        while len(pie_config) < 8:
            pie_config.append({"placeholder_id": f"auto_fill_{len(pie_config)}", "data": ""})

        mapped_slots = [pie_config[i] for i in BLENDER_TO_YOUR_INDEX]
        angle_deg = (math.degrees(math.atan2(dy, dx)) + 360.0) % 360.0
        slot = int((angle_deg + (360.0 / 8.0) / 2.0) / (360.0 / 8.0)) % 8
        angle_formatted = f"{angle_deg:.2f}"
        logger.info("Swipe angle %s -> slot %s", angle_formatted, slot)

        if 0 <= slot < pie_config_len:
            slot_data = mapped_slots[slot].get("data")
            if isinstance(slot_data, dict) and isinstance(slot_data.get("script"), str) and slot_data["script"].strip():
                slot_script = slot_data['script']
                payload = {
                    "deviceId": button_payload.get("deviceId"),
                    "id": button_payload.get("id"),
                    "coords": button_payload.get("coords"),
                    "type": button_payload.get("type"),
                    "area": button_payload.get("area", settings.get("area", "VIEW_3D")),
                    "script": f"bpy.context.window.screen = bpy.context.window.screen\n{slot_script}",
                    "undo": True,
                    "redraw": False,
                }
                controller.exec_queue.put(payload)
                logger.info("Fired slot %s (Index: %s)\n%s", slot, BLENDER_TO_YOUR_INDEX[slot], payload)
                return True

        logger.info("Swipe selected empty or invalid slot %s. angle=%s", slot, angle_formatted)
        return False


class ActionPie(Action):
    """Pie menu action model supporting popup menu invocation, swipe gesture, and state checks."""

    def __init__(self, pie_payload: dict):
        super().__init__(pie_payload)
        settings = pie_payload.get("settings") or {}
        self.value = None
        self.name = settings.get("name")
        self.propScript = settings.get("propScript")
        self.prop = settings.get("prop")
        self.checkScript = self.make_check_script()

    def release(self):
        pass

    def execute(self, data: dict):
        """Queue pie gesture invocation on keyDown."""
        if data.get("keyEvent") == "keyDown":
            config_data = data.get("config")
            if isinstance(config_data, str):
                try:
                    data["config"] = json.loads(config_data)
                except json.JSONDecodeError as e:
                    logger.error("Failed to parse config string in ActionPie.execute: %s", e)
                    data["config"] = []
            elif config_data is None:
                data["config"] = []

            data.update(self.attributes_payload())
            json_repr = repr(json.dumps(data))

            payload = self.attributes_payload()
            class_name = "DMSB_MT_Pie_" + str(payload["id"])
            payload["script"] = (
                f"bpy.ops.wm.dmsb_pie_gesture('INVOKE_DEFAULT', "
                f"pie_name='{class_name}', pie_config_data={json_repr})"
            )
            payload["undo"] = False
            controller.instant_queue.put(payload)

        return None

    def make_check_script(self):
        """Build polling script that evaluates self.prop and reports to controller."""
        if self.propScript or self.prop:
            script = (
                f"{self.propScript}\n"
                "data = dict()\n"
                f"data['id'] = '{self.id}'\n"
                f"data['value'] = {self.prop}\n"
                "send_to_controller('pie',data)\n"
            )
            payload = self.attributes_payload()
            payload["script"] = script
            payload["undo"] = False
            return payload
        return None

    def check_change(self, data: dict):
        """Return update_pie payload when polled value changes."""
        output = None
        if self.value != data["value"]:
            title = f"{self.name}\n" if self.name != "" else ""
            payload = {
                "deviceId": self.deviceId,
                "id": self.id,
                "type": self.type,
                "value": title + str(data["value"]),
            }
            output = {"event": "update_pie", "data": payload}
        self.value = data["value"]
        return output


class DMSB_OP_Pie_Operator(bpy.types.Operator):
    """Execute script assigned to a selected slot of a dynamic Blender Pie Menu."""

    bl_idname = "wm.dmsb_op_pie_operator"
    bl_label = "DeckMania Pie Menu Operator"
    bl_description = "DeckMania Pie Menu Operator"
    bl_options = {"UNDO"}

    id: bpy.props.StringProperty(default="")
    script: bpy.props.StringProperty(default="")
    button_payload: bpy.props.StringProperty(default="")

    def execute(self, context):
        logger.info("DM > ACTION PIE > Operator execute")
        btn_payload = json.loads(self.button_payload)
        settings = btn_payload.get("settings") or {}
        payload = {
            "deviceId": btn_payload.get("deviceId"),
            "id": btn_payload.get("id"),
            "coords": btn_payload.get("coords"),
            "type": btn_payload.get("type"),
            "area": settings.get("area"),
            "script": self.script,
            "undo": True,
            "redraw": False,
        }
        controller.exec_queue.put(payload)
        return {"FINISHED"}


class ActionPieGen:
    """Dynamically builds and registers bpy.types.Menu subclasses for Pie actions."""

    def __init__(self):
        self.pies = []
        self._registered_classes = []
        self.addon_keymaps = []

    def make_draw(self, config, pie_id, button_payload):
        def draw(self, context):
            pie_layout = self.layout.menu_pie()
            for slot in config:
                slot_data = slot.get("data")
                if isinstance(slot_data, dict) and all(k in slot_data for k in ("name", "icon", "script")):
                    op = pie_layout.operator(
                        "wm.dmsb_op_pie_operator",
                        text=slot_data["name"],
                        icon=slot_data["icon"],
                    )
                    op.script = slot_data["script"]
                    op.id = pie_id
                    op.button_payload = button_payload
                else:
                    pie_layout.column().label(text=" ")

        return draw

    def add_pie(self, button_payload: dict):
        pie_settings = button_payload.get("settings") or {}
        pie_id = button_payload.get("id")
        pie_label = pie_settings.get("name")
        pie_config_string = pie_settings.get("config")
        pie_config = {}
        if pie_config_string:
            try:
                pie_config = json.loads(pie_config_string)
            except json.JSONDecodeError as e:
                logger.error("DM > ACTION PIE > Error decoding pie config JSON: %s", e)

        pie_idname = "DMSB_MT_Pie_" + (str(pie_id) if pie_id is not None else "unknown")
        self.pies.append(
            {
                "id": pie_id,
                "idname": pie_idname,
                "label": pie_label,
                "config": pie_config,
                "button_payload": json.dumps(button_payload),
            }
        )

    def register(self):
        for pie in self.pies:
            pie_id = pie["id"]
            idname = pie["idname"]
            label = pie["label"] or " "
            config = pie["config"]
            button_payload = pie["button_payload"]

            if not isinstance(idname, str) or not idname.strip():
                logger.warning("DM > ACTION PIE > Skipping pie menu: invalid idname: %s", idname)
                continue
            if not isinstance(config, list):
                logger.warning("DM > ACTION PIE > Skipping pie menu '%s': config must be a list", idname)
                continue

            class_attrs = {
                "bl_idname": idname,
                "bl_label": label,
                "draw": self.make_draw(config, pie_id, button_payload),
            }
            dynamic_cls = type(idname, (bpy.types.Menu,), class_attrs)
            try:
                if dynamic_cls in self._registered_classes:
                    bpy.utils.unregister_class(dynamic_cls)
            except Exception:
                pass
            bpy.utils.register_class(dynamic_cls)
            self._registered_classes.append(dynamic_cls)

    def unregister(self):
        for cls in reversed(self._registered_classes):
            try:
                bpy.utils.unregister_class(cls)
            except Exception:
                pass
        self._registered_classes.clear()
        self.pies.clear()


pie_classes = (DMSB_OP_Pie_Operator, DMSB_OT_PieGesture)


def register():
    logger.info("DM > ACTION PIE > Model Actions Pie Menu Register")
    for cls in pie_classes:
        bpy.utils.register_class(cls)


def unregister():
    logger.info("DM > ACTION PIE > Model Actions Pie Menu Unregister")
    for cls in reversed(pie_classes):
        try:
            bpy.utils.unregister_class(cls)
        except Exception:
            pass
