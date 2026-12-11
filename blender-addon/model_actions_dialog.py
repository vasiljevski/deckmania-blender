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
import bpy

from . import controller
from .model_actions import Action

logger = logging.getLogger("DeckMania")

dialog = None
dialog_toggles = {}
dialog_radio = {}


def _queue_dialog_script(
    script_text: str,
    *,
    close_screen: bool = False,
    undo: bool = False,
    redraw: bool = True,
):
    """Queue a script payload from a dialog interaction while preserving dialog payload metadata."""
    if not dialog or "payload" not in dialog:
        return
    payload = dict(dialog["payload"])
    screen_sync = 'bpy.context.window.screen = bpy.context.window.screen\n'
    prefix = screen_sync if close_screen else ''
    payload["script"] = f"{prefix}{script_text}"
    payload["redraw"] = redraw
    if undo:
        payload["undo"] = True
    controller.exec_queue.put(payload)


class DMSB_OP_Dialog_Button(bpy.types.Operator):
    """Handle clicks on buttons, checkboxes, and radio controls inside a popup dialog."""

    bl_idname = "wm.dmsb_op_dialog_button"
    bl_label = "DMSB Dialog Button"
    bl_options = {"UNDO"}

    id: bpy.props.StringProperty(default="")
    type: bpy.props.StringProperty(default="")
    script: bpy.props.StringProperty(default="")

    def execute(self, context):
        global dialog_toggles, dialog_radio

        if self.type == "toggle":
            dialog_toggles[self.id] = not dialog_toggles[self.id]

        if self.type == "radio":
            group_key, option_key = self.id.split("@", 1)
            for key in dialog_radio[group_key]:
                dialog_radio[group_key][key] = False
            dialog_radio[group_key][option_key] = True

        logger.info("DM > ACTION DIALOG > Operator exec: %s", self.script)
        close_flag = bool(dialog and dialog.get("close"))
        _queue_dialog_script(self.script, close_screen=close_flag, redraw=True)
        return {"FINISHED"}


class DMSB_OP_Dialog(bpy.types.Operator):
    """Dynamic popup dialog generated from JSON layout configuration."""

    bl_idname = "wm.dmsb_op_dialog"
    bl_label = "DMSB Dialog"

    first_mouse_x: bpy.props.IntProperty(default=0)
    first_mouse_y: bpy.props.IntProperty(default=0)
    mouse_snap: bpy.props.BoolProperty(default=False)

    @classmethod
    def poll(cls, context):
        return True

    def modal(self, context, event):
        if event.type in {"ESC"} or not getattr(self, "running", True):
            return {"CANCELLED"}
        return {"RUNNING_MODAL"}

    def execute(self, context):
        return {"FINISHED"}

    def _should_show_box(self, item_params: dict) -> bool:
        condition_str = item_params.get("condition", "")
        if condition_str and condition_str.strip() != "":
            try:
                return bool(eval(condition_str))
            except Exception as e:
                logger.error("DM Error: Invalid box condition - %s", e)
                return True
        return True

    def _draw_prop(self, parent, params: dict):
        config_text = params.get("text", "")
        config_icon = params.get("icon") or "NONE"
        prop_full = params.get("prop", "")
        if not prop_full:
            logger.warning("DM Warning: Property path is empty.")
            return

        prop_parts = prop_full.rsplit(".", 1)
        if len(prop_parts) != 2:
            logger.error("DM Error: Invalid property path format (must contain a dot): '%s'", prop_full)
            return

        context_path, prop_name = prop_parts
        try:
            target_obj = eval(context_path)
            parent.prop(target_obj, prop_name, text=config_text, icon=config_icon)
        except Exception as e:
            logger.error("DM Error: Failed to evaluate property path '%s'. Exception: %s", prop_full, e)

    def _draw_checkbox(self, parent, key: str, params: dict, parent_id: str):
        run_script = False
        toggle_id = parent_id + key
        if toggle_id not in dialog_toggles:
            dialog_toggles[toggle_id] = False
            if "enabled" in params:
                dialog_toggles[toggle_id] = eval(params["enabled"])
            if dialog_toggles[toggle_id]:
                run_script = True

        op = parent.operator(
            "wm.dmsb_op_dialog_button",
            text=params["text"],
            emboss=False,
            icon="CHECKBOX_HLT" if dialog_toggles[toggle_id] else "CHECKBOX_DEHLT",
        )
        op.id = toggle_id
        op.type = "toggle"
        op.script = ""

        if dialog_toggles[toggle_id]:
            if "if_on_script" in params:
                op.script = params["if_on_script"]
        elif "if_off_script" in params:
            op.script = params["if_off_script"]

        if run_script:
            _queue_dialog_script(op.script, redraw=True)

    def _draw_radio(self, parent, key: str, params: dict, parent_id: str):
        if parent_id not in dialog_radio:
            dialog_radio[parent_id] = {}
        if key not in dialog_radio[parent_id]:
            dialog_radio[parent_id][key] = eval(params["enabled"])

        radio_id = f"{parent_id}@{key}"
        op = parent.operator(
            "wm.dmsb_op_dialog_button",
            text=params["text"],
            emboss=False,
            icon="RADIOBUT_ON" if dialog_radio[parent_id][key] else "RADIOBUT_OFF",
        )
        op.id = radio_id
        op.type = "radio"
        op.script = params["script"]

    def draw_config_item(
        self, item: dict, parent, parent_id: str, level: int, is_parent_split: bool = False
    ):
        """Recursively build dialog UI widgets from parsed configuration nodes."""
        for key, node in item.items():
            node_type = node["type"]
            node_params = node.get("params", {})

            if node_type == "box" and not self._should_show_box(node_params):
                continue

            wrap = parent
            next_is_parent_split = False

            if node_type == "box":
                if is_parent_split:
                    parent = parent.column()
                if node_params.get("border") == "True":
                    parent = parent.box()
                flow = node_params.get("flow")
                if flow == "rows":
                    wrap = parent.grid_flow(columns=1, align=eval(node_params["group"]))
                elif flow == "cols":
                    wrap = parent.grid_flow(
                        columns=len(node["children"]),
                        align=eval(node_params["group"]),
                        even_columns=True,
                        even_rows=True,
                    )
            elif node_type == "split":
                wrap = parent.split(factor=float(node_params["factor"]))
                next_is_parent_split = True
            elif node_type == "separator":
                parent.separator()
            elif node_type == "lbl":
                config_icon = node_params.get("icon") or "NONE"
                parent.label(text=node_params["text"], icon=config_icon)
            elif node_type == "btn":
                config_text = node_params.get("text", "")
                config_icon = node_params.get("icon") or "NONE"
                op = parent.operator("wm.dmsb_op_dialog_button", text=config_text, icon=config_icon)
                op.type = "button"
                op.script = node_params["script"]
            elif node_type == "prop":
                self._draw_prop(parent, node_params)
            elif node_type == "cbx":
                self._draw_checkbox(parent, key, node_params, parent_id)
            elif node_type == "radio":
                self._draw_radio(parent, key, node_params, parent_id)

            if "children" in node:
                for child_key, child_val in node["children"].items():
                    self.draw_config_item(
                        {child_key: child_val}, wrap, key, level + 1, next_is_parent_split
                    )

    def draw(self, context):
        """Render popup contents from active dialog JSON configuration."""
        if not self.mouse_snap:
            self.mouse_snap = True
            context.window.cursor_warp(self.first_mouse_x, self.first_mouse_y)

        parsed_layout = json.loads(dialog["config"])
        self.draw_config_item(parsed_layout, self.layout, "layout", 0)

    def invoke(self, context, event):
        """Initialize toggle/radio state and invoke popup centered near cursor."""
        global dialog_toggles, dialog_radio

        dialog_toggles = {}
        dialog_radio = {}

        conf_width = 600
        if dialog.get("width", "") != "":
            conf_width = int(dialog["width"])

        if "area" in dialog:
            self.area = dialog["area"]

        self.first_mouse_x = event.mouse_x
        self.first_mouse_y = event.mouse_y
        self.mouse_snap = False

        context.window.cursor_warp(
            int(self.first_mouse_x - conf_width / 2), int(self.first_mouse_y + 40)
        )

        if "config" in dialog and len(dialog["config"]) > 0 and dialog["config"] != {}:
            return context.window_manager.invoke_popup(self, width=conf_width)

        return {"FINISHED"}

    def __del__(self):
        """Queue post_script when popup closes if defined."""
        if dialog is not None and dialog.get("post_script"):
            _queue_dialog_script(dialog["post_script"], undo=True, redraw=True)


class ActionDialog(Action):
    """Action model opening a dynamic Blender dialog and polling a property/expression."""

    def __init__(self, button_payload: dict):
        super().__init__(button_payload)
        settings = button_payload.get("settings") or {}
        self.value = None
        self.name = settings.get("name")
        self.propScript = settings.get("propScript")
        self.prop = settings.get("prop")
        self.checkScript = self.make_check_script()

    def execute(self, data: dict):
        """Store dialog config and build script to open DMSB_OP_Dialog."""
        global dialog
        if "pre_script" in data:
            dialog = data
            dialog["payload"] = self.attributes_payload()
            script = ""
            if data["pre_script"] != "":
                script += data["pre_script"] + "\n"
            script += 'bpy.ops.wm.dmsb_op_dialog("INVOKE_DEFAULT")\n'

            payload = self.attributes_payload()
            payload["script"] = script
            payload["undo"] = True
            payload["redraw"] = True
            return payload

        logger.warning("DM > ACTION DIALOG > Action Script data incomplete: %s", data)
        return None

    def make_check_script(self):
        """Build polling script that reports self.prop value to controller."""
        if self.propScript or self.prop:
            script = (
                f"{self.propScript}\n"
                "data = dict()\n"
                f"data['id'] = '{self.id}'\n"
                f"data['value'] = {self.prop}\n"
                "send_to_controller('dialog',data)\n"
            )
            payload = self.attributes_payload()
            payload["script"] = script
            payload["undo"] = False
            return payload
        return None

    def check_change(self, data: dict):
        """Return update_dialog payload when polled value changes."""
        output = None
        if self.value != data["value"]:
            title = f"{self.name}\n" if self.name != "" else ""
            payload = {
                "deviceId": self.deviceId,
                "id": self.id,
                "type": self.type,
                "value": title + str(data["value"]),
            }
            output = {"event": "update_dialog", "data": payload}
        self.value = data["value"]
        return output


dialog_classes = (DMSB_OP_Dialog, DMSB_OP_Dialog_Button)


def register():
    logger.info("DM > ACTION DIALOG > Model Actions Dialog Register")
    for cls in dialog_classes:
        bpy.utils.register_class(cls)


def unregister():
    logger.info("DM > ACTION DIALOG > Model Actions Dialog Unregister")
    for cls in reversed(dialog_classes):
        bpy.utils.unregister_class(cls)
