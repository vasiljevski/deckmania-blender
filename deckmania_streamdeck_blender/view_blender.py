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

override = None
prev_message = None

obj_type = None
obj_mode = None
workspace_name = None


class DMSB_Execute_Script(bpy.types.Operator):
    """Execute compiled Python script inside the captured area context override."""

    bl_idname = "dmsb.execute_scripts"
    bl_label = "DeckMania Execute Scripts"
    bl_options = {"UNDO"}

    id: bpy.props.StringProperty(name="Id", default="")
    coords: bpy.props.StringProperty(name="Coords", default="")
    type: bpy.props.StringProperty(name="Type", default="")
    area: bpy.props.StringProperty(name="Area", default="")
    script: bpy.props.StringProperty(name="Script", default="")
    redraw: bpy.props.BoolProperty(name="Redraw", default=False)

    def execute(self, context):
        if override is not None:
            try:
                compiled = compile(self.script, "", "exec")
                with bpy.context.temp_override(**override["context"]):
                    exec(compiled, globals())
                if self.redraw:
                    override["context"]["area"].tag_redraw()
            except Exception as e:
                logger.error("DM > BLENDER > EXEC SCRIPTS > Execute Script Error: %s", e)
                message = (
                    f"Coords:{self.coords} | "
                    f"Type:{self.type} | "
                    f"Area:{self.area} | "
                    f"{e}"
                )
                statusbar(message, 20)
                send_to_controller("button_show", {"id": self.id, "value": "alert"})
        else:
            logger.error(
                "DM > BLENDER > EXEC SCRIPTS > Execute Script Error: area %s not found in current context.",
                self.area,
            )
            message = (
                f"Coords:{self.coords} | "
                f"Type:{self.type} | "
                f"Area:{self.area} | "
                f"Area {self.area} not found in current context."
            )
            statusbar(message, 20)
        return {"FINISHED"}


class DMSB_Get_Context_Data(bpy.types.Operator):
    """Find target screen area closest to cursor for context override."""

    bl_idname = "dmsb.get_context_data"
    bl_label = "DeckMania Get Context Data"

    area_type: bpy.props.StringProperty(name="Area Type", default="CURSOR")

    def invoke(self, context, event):
        global override
        override = None
        override_count = 0

        target_areas = None if self.area_type == "CURSOR" else self.area_type.split("|")

        try:
            for area in bpy.context.screen.areas:
                if target_areas and area.type not in target_areas:
                    continue

                override_count += 1
                area_id = f"area_{override_count}_{area.x}_{area.y}"

                center_x = area.x + area.width / 2
                center_y = area.y + area.height / 2
                dif_x = abs(event.mouse_x - center_x)
                dif_y = abs(event.mouse_y - center_y)

                ctx = {
                    "window": bpy.context.window,
                    "screen": bpy.context.window.screen,
                    "area": area,
                    "region": next(r for r in area.regions if r.type == "WINDOW"),
                    "space_data": area.spaces.active,
                }

                if override is None or (dif_x + dif_y) < (override["dif_x"] + override["dif_y"]):
                    override = {
                        "id": area_id,
                        "dif_x": dif_x,
                        "dif_y": dif_y,
                        "context": ctx,
                    }
        except Exception as e:
            logger.error("DM > BLENDER > GET CONTEXT DATA Error: %s", e)

        if override:
            logger.info("DM > BLENDER > GET CONTEXT DATA: %s", override["context"]["area"].type)
        else:
            logger.info("No context area found")

        return {"FINISHED"}


def exec_scripts(data: dict):
    """Marshal context lookup and script execution on Blender's main thread."""
    device_id = data.get("deviceId")
    btn_id = data.get("id")
    coords = str(data.get("coords"))
    action_type = data.get("type")
    area = data.get("area")
    script = data.get("script")
    undo = data.get("undo")
    redraw = data.get("redraw")

    if not any([device_id, btn_id, data.get("coords"), action_type, area, script]):
        logger.error("DM > BLENDER > EXEC > Execute Script Error: Missing necessary button data")
        logger.error("DEVICEID: %s", device_id)
        logger.error("ID: %s", btn_id)
        logger.error("COORDS: %s", coords)
        logger.error("TYPE: %s", action_type)
        logger.error("AREA: %s", area)
        logger.error("SCRIPT: %s", script)
        return

    logger.info("┌────────────────────────────────────────────────────")
    logger.info("│ DM > BLENDER > EXEC > Execute Script for %s", coords)
    logger.info("│ Type: %s, Area: %s, Redraw: %s", action_type, area, redraw)
    logger.info("├────────────────────────────────────────────────────")
    for line in script.splitlines():
        logger.info("│ %s", line)
    logger.info("└────────────────────────────────────────────────────")

    bpy.ops.dmsb.get_context_data("INVOKE_DEFAULT", area_type=area)
    bpy.ops.dmsb.execute_scripts(
        "EXEC_DEFAULT",
        undo,
        id=btn_id,
        coords=coords,
        type=action_type,
        area=area,
        script=script,
        redraw=redraw,
    )


def statusbar(message: str, duration: float = 5):
    """Show temporary status text without repeating identical consecutive messages."""
    global prev_message
    if prev_message != message:
        def clear_message():
            global prev_message
            if bpy.context.workspace:
                bpy.context.workspace.status_text_set(None)
            prev_message = None

        if bpy.context.workspace:
            bpy.context.workspace.status_text_set(text=message)
            bpy.app.timers.register(clear_message, first_interval=duration)
    prev_message = message


def popup(message: str, title: str = "DeckMania Info", icon: str = "NONE"):
    """Display a multi-line popup in Blender."""
    def draw(self, context):
        for line in message.split("<br/>"):
            self.layout.label(text=line)

    bpy.context.window_manager.popup_menu(draw, title=title, icon=icon)


def reset_pages_states():
    """Reset cached page state trackers."""
    global obj_type, obj_mode, workspace_name
    logger.info("------------------- DM > BLENDER > RESET PAGE STATES")
    obj_type = None
    obj_mode = None
    workspace_name = None


def send_to_controller(event: str, data: dict):
    """Forward event data from Blender execution back to the controller."""
    logger.info("DM > BLENDER > SEND TO CONTROLLER: (%s, %s)", event, data)
    from .controller import view_blender_receive

    view_blender_receive({"event": event, "data": data})


def changed(args):
    """MessageBus notification callback for workspace tool changes."""
    logger.info("DM > BLENDER > CHANGED: %s", args)
    send_to_controller(args, {})


def subsriptions_init() -> bool:
    """Subscribe to persistent Blender RNA properties."""
    try:
        logger.info("DM > BLENDER > SUBSRIPTIONS INIT")
        init_msgbuses = [
            {
                "key": (bpy.types.WorkSpace, "tools"),
                "notify": changed,
                "args": ("tool",),
            },
        ]
        for mb in init_msgbuses:
            bpy.msgbus.subscribe_rna(
                key=mb["key"],
                owner=bpy,
                args=mb["args"],
                notify=mb["notify"],
                options={"PERSISTENT"},
            )
        return True
    except Exception as e:
        logger.error("DM > BLENDER > SUBSRIPTIONS INIT > Error: %s", e)
        return False


def register():
    logger.info("DM > BLENDER > View Blender Register")
    bpy.utils.register_class(DMSB_Get_Context_Data)
    bpy.utils.register_class(DMSB_Execute_Script)


def unregister():
    logger.info("DM > BLENDER > View Blender Unregister")
    bpy.utils.unregister_class(DMSB_Execute_Script)
    bpy.utils.unregister_class(DMSB_Get_Context_Data)
