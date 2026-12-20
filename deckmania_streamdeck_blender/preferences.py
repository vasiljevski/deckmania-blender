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
import os
import pathlib
import platform
import subprocess
import sys
from datetime import datetime
import bpy
from bpy.types import AddonPreferences, Operator, PropertyGroup, UIList

if sys.platform == "win32":
    import winreg
elif sys.platform == "darwin":
    import plistlib

from . import pyperclip
from .logging_setup import LOG_PATH

logger = logging.getLogger("DeckMania")

DEFAULT_PAGES = [
    {
        "type": "WORKSPACE",
        "obj_type": "ANY",
        "obj_mode": "ANY",
        "workspace_name": "Shading",
        "page": 6,
    },
    {
        "type": "WORKSPACE",
        "obj_type": "ANY",
        "obj_mode": "ANY",
        "workspace_name": "Animation",
        "page": 7,
    },
    {
        "type": "WORKSPACE",
        "obj_type": "ANY",
        "obj_mode": "ANY",
        "workspace_name": "Video Editing",
        "page": 8,
    },
    {
        "type": "OBJECT",
        "obj_type": "MESH",
        "obj_mode": "EDIT",
        "workspace_name": "",
        "page": 2,
    },
    {
        "type": "OBJECT",
        "obj_type": "MESH",
        "obj_mode": "SCULPT",
        "workspace_name": "",
        "page": 3,
    },
    {
        "type": "OBJECT",
        "obj_type": "MESH",
        "obj_mode": "WEIGHT_PAINT",
        "workspace_name": "",
        "page": 4,
    },
    {
        "type": "OBJECT",
        "obj_type": "CURVE",
        "obj_mode": "EDIT",
        "workspace_name": "",
        "page": 5,
    },
]

# Cached system requirement checks to avoid repeated disk/registry I/O inside draw()
analytics_cache = {
    "checked": False,
    "is_sd_valid": False,
    "sd_version": None,
    "is_plugin_installed": False,
    "plugin_version": None,
    "is_profile_installed": False,
    "connection_status": "not_checked",
    "connection_latency_ms": None,
    "plugin_port": None,
}


def get_stream_deck_appdata_path():
    """Return the Elgato Stream Deck application data directory for Windows or macOS."""
    try:
        if sys.platform == "win32":
            appdata_path = os.getenv("APPDATA")
            if appdata_path:
                return pathlib.Path(appdata_path) / "Elgato" / "StreamDeck"
        elif sys.platform == "darwin":
            home_path = pathlib.Path.home()
            sd_path = home_path / "Library" / "Application Support" / "com.elgato.StreamDeck"
            if sd_path.exists():
                return sd_path
            return home_path / "Library" / "Application Support" / "Elgato" / "StreamDeck"
    except Exception as e:
        logger.error("DM > CONFIG > Error getting Stream Deck AppData path: %s", e)
    return None


def check_deckmania_plugin_installed() -> bool:
    """Check whether the DeckMania Stream Deck plugin bundle is installed."""
    try:
        sd_path = get_stream_deck_appdata_path()
        if not sd_path or not sd_path.exists():
            return False
        plugin_path = sd_path / "Plugins" / "com.deckmania.blender.sdPlugin"
        return plugin_path.exists()
    except Exception as e:
        logger.error("DM > CONFIG > Error checking DeckMania plugin: %s", e)
        return False


def get_deckmania_plugin_version():
    """Return the installed DeckMania Stream Deck plugin version, if available."""
    try:
        sd_path = get_stream_deck_appdata_path()
        if not sd_path:
            return None

        manifest_path = sd_path / "Plugins" / "com.deckmania.blender.sdPlugin" / "manifest.json"
        if not manifest_path.is_file():
            return None

        with open(manifest_path, "r", encoding="utf-8") as file:
            manifest = json.load(file)
        version = manifest.get("Version")
        return version.strip() if isinstance(version, str) and version.strip() else None
    except Exception as e:
        logger.error("DM > CONFIG > Error retrieving DeckMania plugin version: %s", e)
        return None


def check_deckmania_profiles_installed() -> bool:
    """Check whether at least one DeckMania profile exists in Stream Deck Profiles directories."""
    try:
        sd_path = get_stream_deck_appdata_path()
        if not sd_path or not sd_path.exists():
            return False

        for profiles_path in sd_path.glob("Profiles*"):
            if not profiles_path.is_dir():
                continue
            for entry in profiles_path.iterdir():
                if not entry.is_dir():
                    continue
                manifest_path = entry / "manifest.json"
                if manifest_path.exists():
                    try:
                        with open(manifest_path, "r", encoding="utf-8") as f:
                            data = json.load(f)
                        if data.get("InstalledByPluginUUID") == "com.deckmania.blender":
                            return True
                    except Exception:
                        continue
        return False
    except Exception as e:
        logger.error("DM > CONFIG > Error checking DeckMania profiles: %s", e)
        return False


def get_stream_deck_version():
    """Retrieve the installed Elgato Stream Deck version tuple (major, minor, patch) or None."""
    try:
        if sys.platform == "win32":
            version_strings = []
            executable_paths = []
            try:
                reg_path = r"Software\Elgato Systems\StreamDeck"
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, reg_path) as key:
                    version_str, _ = winreg.QueryValueEx(key, "Version")
                    if version_str:
                        version_strings.append(version_str)
                    try:
                        install_location, _ = winreg.QueryValueEx(key, "InstallLocation")
                        if install_location:
                            executable_paths.append(
                                pathlib.Path(install_location) / "StreamDeck.exe"
                            )
                    except OSError:
                        pass
            except Exception:
                pass

            uninstall_paths = (
                r"Software\Microsoft\Windows\CurrentVersion\Uninstall",
                r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
            )
            for root in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
                for uninstall_path in uninstall_paths:
                    try:
                        with winreg.OpenKey(root, uninstall_path) as uninstall_key:
                            index = 0
                            while True:
                                try:
                                    subkey_name = winreg.EnumKey(uninstall_key, index)
                                except OSError:
                                    break
                                index += 1
                                try:
                                    with winreg.OpenKey(uninstall_key, subkey_name) as app_key:
                                        display_name, _ = winreg.QueryValueEx(app_key, "DisplayName")
                                        if "elgato stream deck" not in display_name.lower():
                                            continue
                                        try:
                                            display_version, _ = winreg.QueryValueEx(
                                                app_key, "DisplayVersion"
                                            )
                                            if display_version:
                                                version_strings.append(display_version)
                                        except OSError:
                                            pass
                                        try:
                                            install_location, _ = winreg.QueryValueEx(
                                                app_key, "InstallLocation"
                                            )
                                            if install_location:
                                                executable_paths.append(
                                                    pathlib.Path(install_location)
                                                    / "StreamDeck.exe"
                                                )
                                        except OSError:
                                            pass
                                except OSError:
                                    continue
                    except OSError:
                        continue

            for version_str in version_strings:
                parts = [int(part) for part in str(version_str).split(".") if part.isdigit()]
                if parts:
                    return tuple(parts)

            for program_files in (os.getenv("ProgramFiles"), os.getenv("ProgramFiles(x86)")):
                if program_files:
                    executable_paths.append(
                        pathlib.Path(program_files)
                        / "Elgato"
                        / "StreamDeck"
                        / "StreamDeck.exe"
                    )

            for executable_path in executable_paths:
                if not executable_path.is_file():
                    continue
                escaped_path = str(executable_path).replace("'", "''")
                command = (
                    "$ErrorActionPreference='Stop'; "
                    f"$version=(Get-Item -LiteralPath '{escaped_path}').VersionInfo.ProductVersion; "
                    "if ($version) { [Console]::Out.Write($version) }"
                )
                try:
                    result = subprocess.run(
                        [
                            "powershell.exe",
                            "-NoProfile",
                            "-NonInteractive",
                            "-Command",
                            command,
                        ],
                        capture_output=True,
                        text=True,
                        timeout=3,
                        check=False,
                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    )
                except (OSError, subprocess.SubprocessError) as e:
                    logger.warning(
                        "DM > CONFIG > Could not read Stream Deck executable version: %s",
                        e,
                    )
                    continue

                if result.returncode == 0:
                    parts = [
                        int(part)
                        for part in result.stdout.strip().split(".")
                        if part.isdigit()
                    ]
                    if parts:
                        return tuple(parts)

        elif sys.platform == "darwin":
            app_paths = (
                pathlib.Path("/Applications/Elgato Stream Deck.app"),
                pathlib.Path.home() / "Applications" / "Elgato Stream Deck.app",
            )
            for app_path in app_paths:
                plist_path = app_path / "Contents" / "Info.plist"
                if not plist_path.exists():
                    continue
                with open(plist_path, "rb") as file:
                    plist_data = plistlib.load(file)
                version_str = plist_data.get("CFBundleShortVersionString")
                if version_str:
                    parts = [
                        int(part)
                        for part in str(version_str).split(".")
                        if part.isdigit()
                    ]
                    if parts:
                        return tuple(parts)
    except Exception as e:
        logger.error("DM > CONFIG > Error retrieving Stream Deck version: %s", e)

    return None


def _redraw_preferences():
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "PREFERENCES":
                area.tag_redraw()


def _schedule_connection_check():
    from .view_streamdeck import request_connection_test

    future = request_connection_test()
    if future is None:
        analytics_cache["connection_status"] = "disconnected"
        analytics_cache["connection_latency_ms"] = None
        analytics_cache["plugin_port"] = None
        return

    analytics_cache["connection_status"] = "checking"
    analytics_cache["connection_latency_ms"] = None
    analytics_cache["plugin_port"] = None

    def finish_connection_check():
        if not future.done():
            return 0.1

        try:
            result = future.result()
            analytics_cache["connection_status"] = result["status"]
            analytics_cache["connection_latency_ms"] = result.get("latency_ms")
            analytics_cache["plugin_port"] = result.get("plugin_port")
        except Exception as e:
            logger.error("DM > CONFIG > Connection check failed: %s", e)
            analytics_cache["connection_status"] = "error"
        _redraw_preferences()
        return None

    try:
        bpy.app.timers.register(finish_connection_check, first_interval=0.1)
    except Exception as e:
        logger.error("DM > CONFIG > Could not schedule connection check: %s", e)
        analytics_cache["connection_status"] = "error"


def run_system_analytics():
    """Run all system dependency checks and update analytics_cache."""
    version = get_stream_deck_version()
    min_required_version = (6, 5, 0)

    analytics_cache["sd_version"] = version
    analytics_cache["is_sd_valid"] = bool(version and version >= min_required_version)
    analytics_cache["is_plugin_installed"] = check_deckmania_plugin_installed()
    analytics_cache["plugin_version"] = get_deckmania_plugin_version()
    analytics_cache["is_profile_installed"] = check_deckmania_profiles_installed()
    analytics_cache["checked"] = True
    _schedule_connection_check()


def is_system_ready() -> bool:
    """Return True only if Stream Deck app, plugin, and profile requirements are met."""
    if not analytics_cache["checked"]:
        run_system_analytics()
    return bool(
        analytics_cache["is_sd_valid"]
        and analytics_cache["is_plugin_installed"]
        and analytics_cache["is_profile_installed"]
    )


def get_prefs():
    """Return add-on preferences instance."""
    return bpy.context.preferences.addons[__package__].preferences


class DMSB_OT_refresh_analytics(Operator):
    """Re-run system dependency checks for the DeckMania add-on."""

    bl_idname = "deckmania.refresh_analytics"
    bl_label = "Refresh Checks"

    def execute(self, context):
        run_system_analytics()
        self.report({"INFO"}, "System checks refreshed; testing the connection")
        return {"FINISHED"}


class DMSB_OT_open_log(Operator):
    """Open the Blender add-on log with the operating system's default application."""

    bl_idname = "deckmania.open_log"
    bl_label = "Open Add-on Log"

    def execute(self, context):
        if not os.path.isfile(LOG_PATH):
            self.report({"WARNING"}, f"DeckMania log not found: {LOG_PATH}")
            return {"CANCELLED"}

        try:
            bpy.ops.wm.path_open(filepath=LOG_PATH)
        except Exception as e:
            logger.error("DM > CONFIG > Could not open DeckMania log: %s", e)
            self.report({"ERROR"}, f"Could not open DeckMania log: {e}")
            return {"CANCELLED"}
        return {"FINISHED"}


class DMSB_OT_copy_diagnostics(Operator):
    """Copy privacy-safe system and connection information to the clipboard."""

    bl_idname = "deckmania.copy_diagnostics"
    bl_label = "Copy Diagnostics"

    def execute(self, context):
        from .view_streamdeck import PORT

        sd_version = analytics_cache["sd_version"]
        connection_status = analytics_cache["connection_status"]
        connection_latency = analytics_cache["connection_latency_ms"]
        plugin_port = analytics_cache["plugin_port"]

        lines = [
            "DeckMania Diagnostics",
            f"Generated: {datetime.now().astimezone().isoformat(timespec='seconds')}",
            f"Operating system: {platform.system()} {platform.release()} ({platform.machine()})",
            f"Blender: {bpy.app.version_string}",
            f"Stream Deck app: {'.'.join(map(str, sd_version)) if sd_version else 'Version unavailable'}",
            (
                f"DeckMania Stream Deck plugin: {analytics_cache['plugin_version']}"
                if analytics_cache["plugin_version"]
                else (
                    "DeckMania Stream Deck plugin: Installed, version unavailable"
                    if analytics_cache["is_plugin_installed"]
                    else "DeckMania Stream Deck plugin: Not installed"
                )
            ),
            f"DeckMania profiles: {'Found' if analytics_cache['is_profile_installed'] else 'Not found'}",
            f"Connection: {connection_status.replace('_', ' ').title()}",
            f"Blender bridge port: {PORT}",
            f"Plugin bridge port: {plugin_port if plugin_port is not None else 'Unknown'}",
        ]
        if connection_latency is not None:
            lines.append(f"Connection round-trip: {connection_latency} ms")

        try:
            pyperclip.copy("\n".join(lines))
        except Exception as e:
            logger.error("DM > CONFIG > Could not copy diagnostics: %s", e)
            self.report({"ERROR"}, f"Could not copy diagnostics: {e}")
            return {"CANCELLED"}

        self.report({"INFO"}, "DeckMania diagnostics copied to clipboard")
        return {"FINISHED"}


class DMSB_PG_pages(PropertyGroup):
    """Property group representing a single automatic page-switching rule."""

    page: bpy.props.IntProperty(default=2, min=2, max=100)
    type: bpy.props.EnumProperty(
        items=(
            ("OBJECT", "Object", ""),
            ("WORKSPACE", "Workspace", ""),
            ("CUSTOM", "Custom", ""),
        )
    )
    obj_type: bpy.props.EnumProperty(
        items=(
            ("MESH", "Mesh", ""),
            ("CURVE", "Curve", ""),
            ("ARMATURE", "Armature", ""),
            ("GREASEPENCIL", "Grease Pencil", ""),
            ("ANY", "Any", ""),
        )
    )
    obj_mode: bpy.props.EnumProperty(
        items=(
            ("OBJECT", "Object Mode", ""),
            ("EDIT", "Edit Mode", ""),
            ("SCULPT", "Sculpt Mode", ""),
            ("VERTEX_PAINT", "Vertex Paint Mode", ""),
            ("WEIGHT_PAINT", "Weight Paint Mode", ""),
            ("TEXTURE_PAINT", "Texture Paint Mode", ""),
            ("PARTICLE_EDIT", "Particle Edit Mode", ""),
            ("POSE", "Pose Mode", ""),
            ("PAINT_GREASE_PENCIL", "GPencil Draw Mode", ""),
            ("SCULPT_GREASE_PENCIL", "GPencil Sculpt Mode", ""),
            ("WEIGHT_GREASE_PENCIL", "GPencil Weight Paint Mode", ""),
            ("VERTEX_GREASE_PENCIL", "GPencil Vertex Paint Mode", ""),
            ("ANY", "Any", ""),
        )
    )
    workspace_name: bpy.props.StringProperty(default="")
    custom_criteria: bpy.props.StringProperty(default="", name="Custom Criteria")


class DMSB_OT_pages(Operator):
    """UIList management operator for adding, reordering, copying, pasting, and resetting page rules."""

    bl_idname = "pages.list_action"
    bl_label = "List Actions"
    bl_description = "Operations with Stream Deck pages"
    bl_options = {"REGISTER"}

    action: bpy.props.EnumProperty(
        items=(
            ("UP", "Up", ""),
            ("DOWN", "Down", ""),
            ("REMOVE", "Remove", ""),
            ("ADD", "Add", ""),
            ("RESET", "Reset", ""),
            ("COPY", "Copy", ""),
            ("PASTE", "Paste", ""),
        )
    )

    def invoke(self, context, event):
        logger.info("DM > CONFIG > UI LIST OPERATION > Action: %s", self.action)
        prefs = get_prefs()
        idx = prefs.pages_index
        pages_count = len(prefs.pages)

        match self.action:
            case "DOWN":
                if 0 <= idx < pages_count - 1:
                    prefs.pages.move(idx, idx + 1)
                    prefs.pages_index += 1

            case "UP":
                if idx >= 1:
                    prefs.pages.move(idx, idx - 1)
                    prefs.pages_index -= 1

            case "REMOVE":
                if 0 <= idx < pages_count:
                    prefs.pages.remove(idx)
                    prefs.pages_index = max(0, min(idx, len(prefs.pages) - 1))

            case "ADD":
                item = prefs.pages.add()
                new_id = len(prefs.pages) - 1
                item.page = min(100, new_id + 2)
                prefs.pages_index = new_id

            case "COPY":
                output = [
                    {
                        "type": page.type,
                        "obj_type": page.obj_type,
                        "obj_mode": page.obj_mode,
                        "workspace_name": page.workspace_name,
                        "page": page.page,
                        "custom_criteria": page.custom_criteria,
                    }
                    for page in prefs.pages
                ]
                pyperclip.copy(json.dumps(output))
                self.report({"INFO"}, "Page rules copied to clipboard")

            case "PASTE":
                try:
                    new_pages = json.loads(pyperclip.paste())
                    if (
                        isinstance(new_pages, list)
                        and new_pages
                        and isinstance(new_pages[0], dict)
                        and "workspace_name" in new_pages[0]
                    ):
                        prefs.pages.clear()
                        for entry in new_pages:
                            item = prefs.pages.add()
                            item.type = entry.get("type", "OBJECT")
                            item.obj_type = entry.get("obj_type", "ANY")
                            item.obj_mode = entry.get("obj_mode", "ANY")
                            item.workspace_name = entry.get("workspace_name", "")
                            item.page = int(entry.get("page", 2))
                            item.custom_criteria = entry.get("custom_criteria", "")
                        prefs.pages_index = len(new_pages) - 1
                        self.report({"INFO"}, "Page rules pasted from clipboard")
                    else:
                        self.report({"ERROR"}, "Invalid pages data from Clipboard")
                except Exception:
                    self.report({"ERROR"}, "Invalid pages data from Clipboard")

            case "RESET":
                prefs.pages.clear()
                load_default_pages()
                prefs.pages_index = max(0, len(prefs.pages) - 1)

        return {"FINISHED"}


class DMSB_UL_pages(UIList):
    """Draws a single row in the Stream Deck page rules UIList."""

    def draw_item(
        self, context, layout, data, item, icon, active_data, active_propname, index
    ):
        split = layout.split(factor=0.33)
        split.label(text=item.type)
        if item.type == "OBJECT":
            split.label(text=item.obj_type)
            split.label(text=item.obj_mode)
        elif item.type == "WORKSPACE":
            split.label(text=item.workspace_name)
            split.label(text=" ")
        elif item.type == "CUSTOM":
            split.label(text=item.custom_criteria)
            split.label(text=" ")
        split.label(text=str(item.page))


class DMSB_AP(AddonPreferences):
    """Add-on Preferences UI for DeckMania for Blender."""

    bl_idname = __package__

    pages: bpy.props.CollectionProperty(type=DMSB_PG_pages)
    pages_index: bpy.props.IntProperty(default=0)
    interval: bpy.props.FloatProperty(default=0.25, min=0.1, max=5.0)
    action_checks_frequency: bpy.props.IntProperty(default=5, min=1, max=100)
    action_checks_chunk: bpy.props.IntProperty(default=5, min=1, max=100)
    auto_page_switch: bpy.props.BoolProperty(
        name="Enable Auto Page Switching",
        description="Automatically switch Stream Deck pages",
        default=True,
    )

    def draw(self, context):
        prefs = get_prefs()
        idx = prefs.pages_index
        layout = self.layout

        # Support & Patreon Section
        box = layout.box()
        row = box.row()
        row.scale_y = 1.2
        row.label(text="Support DeckMania", icon="FUND")

        col = box.column(align=True)
        col.label(text="DeckMania is free and open-source software.")
        col.label(text="If you find this project useful, please consider supporting us on Patreon!")

        row = box.row()
        row.scale_y = 1.2
        row.operator(
            "wm.url_open",
            text="Support on Patreon (patreon.com/deckmania_blender)",
            icon="URL",
        ).url = "https://patreon.com/deckmania_blender"

        if not analytics_cache["checked"]:
            run_system_analytics()

        is_sd_valid = analytics_cache["is_sd_valid"]
        sd_version = analytics_cache["sd_version"]
        is_plugin_installed = analytics_cache["is_plugin_installed"]
        plugin_version = analytics_cache["plugin_version"]
        is_profile_installed = analytics_cache["is_profile_installed"]
        sd_version_text = ".".join(str(part) for part in sd_version) if sd_version else None

        # System Analytics Section
        box = layout.box()
        row = box.row()
        row.scale_y = 1.3
        row.label(text="System Analytics", icon="CONSOLE")

        row = box.row()
        if is_sd_valid:
            row.label(
                text=f"Stream Deck app (v6.5+): Installed (v{sd_version_text})",
                icon="CHECKMARK",
            )
        elif sd_version_text:
            row.label(
                text=f"Stream Deck app: Outdated (v{sd_version_text}; requires v6.5+)",
                icon="ERROR",
            )
        else:
            row.label(
                text="Stream Deck app: Not detected or version unavailable",
                icon="ERROR",
            )
            col = box.column(align=True)
            col.label(text="This add-on connects the Elgato Stream Deck application with Blender.")
            col.label(text="It requires Elgato Stream Deck app version 6.5 or higher.")
            row_link = col.row()
            row_link.operator("wm.url_open", text="Download Stream Deck App").url = (
                "https://www.elgato.com/ww/en/s/downloads"
            )

        row = box.row()
        if is_plugin_installed:
            version_text = f" (v{plugin_version})" if plugin_version else " (version unknown)"
            row.label(
                text=f"DeckMania Stream Deck Plugin: Installed{version_text}",
                icon="CHECKMARK",
            )
        else:
            row.label(text="DeckMania Stream Deck Plugin: Not Installed", icon="ERROR")
            col = box.column(align=True)
            col.label(text="The DeckMania plugin is not installed in Stream Deck.")

        row = box.row()
        if is_profile_installed:
            row.label(text="DeckMania Profiles: Found", icon="CHECKMARK")
        else:
            row.label(text="DeckMania Profiles: Not Found", icon="ERROR")
            col = box.column(align=True)
            col.label(text="Install the DeckMania Blender profile in Stream Deck to enable page switching.")

        row = box.row()
        connection_status = analytics_cache["connection_status"]
        connection_latency = analytics_cache["connection_latency_ms"]
        plugin_port = analytics_cache["plugin_port"]
        if connection_status == "connected":
            connection_text = "Connected"
            if connection_latency is not None:
                connection_text += f" ({connection_latency} ms)"
            if plugin_port is not None:
                connection_text += f" on port {plugin_port}"
            row.label(text=f"Blender - Stream Deck connection: {connection_text}", icon="CHECKMARK")
        elif connection_status == "checking":
            row.label(text="Blender - Stream Deck connection: Checking...", icon="TIME")
        elif connection_status == "timeout":
            row.label(
                text="Blender - Stream Deck connection: Plugin did not respond",
                icon="ERROR",
            )
        elif connection_status == "error":
            row.label(text="Blender - Stream Deck connection: Check failed", icon="ERROR")
        else:
            row.label(text="Blender - Stream Deck connection: Not connected", icon="ERROR")

        box.separator()
        box.operator("deckmania.refresh_analytics", text="Refresh Checks", icon="FILE_REFRESH")

        row = box.row(align=True)
        row.operator("deckmania.open_log", text="Open Add-on Log", icon="FILE_TEXT")
        row.operator("deckmania.copy_diagnostics", text="Copy Diagnostics", icon="COPYDOWN")

        # Block configuration UI until all system requirements pass
        if not (is_sd_valid and is_plugin_installed and is_profile_installed):
            warning = box.row()
            warning.label(
                text="Action Required: Please resolve all system analytics requirements above to unlock preferences.",
                icon="INFO",
            )
            return

        # Interval Section
        box = layout.box()
        row = box.row()
        row.scale_y = 1.3
        row.label(text="Interval", icon="TIME")

        box.prop(prefs, "interval", text="Execute interval in seconds (default: 0.25)")
        box.prop(
            prefs,
            "action_checks_frequency",
            text="Run checks after specified number of intervals (default: 5)",
        )
        box.prop(prefs, "action_checks_chunk", text="Number of checks (default: 5)")

        box.separator()

        # Auto Page Switching Section
        box = layout.box()
        row = box.row()
        row.scale_y = 1.3
        row.label(text="Stream Deck Pages Configuration", icon="FILE_BLANK")

        row = box.row()
        row.prop(self, "auto_page_switch")

        if not self.auto_page_switch:
            return

        row = box.row(align=True)
        col = row.column(align=True)
        col.operator("pages.list_action", icon="FILE_REFRESH", text="Load default pages").action = "RESET"

        row = box.row(align=True)
        row.operator("pages.list_action", icon="COPYDOWN", text="Copy to Clipboard").action = "COPY"
        row.operator("pages.list_action", icon="PASTEDOWN", text="Paste from Clipboard").action = "PASTE"

        row = box.row()
        row.template_list("DMSB_UL_pages", "", prefs, "pages", prefs, "pages_index", rows=2)

        col = row.column(align=True)
        row1 = col.row()
        row1.operator("pages.list_action", icon="ADD", text="").action = "ADD"

        row2 = col.row()
        row2.operator("pages.list_action", icon="REMOVE", text="").action = "REMOVE"

        col.separator()
        row3 = col.row()
        row3.operator("pages.list_action", icon="TRIA_UP", text="").action = "UP"
        if idx <= 0:
            row3.enabled = False

        row4 = col.row()
        row4.operator("pages.list_action", icon="TRIA_DOWN", text="").action = "DOWN"
        if idx >= len(prefs.pages) - 1:
            row4.enabled = False

        box.separator()
        box.label(
            text="Page 1 is default. Subsequent list conditions override previous.",
            icon="INFO",
        )

        if 0 <= idx < len(prefs.pages):
            current_rule = prefs.pages[idx]
            row = box.row()
            row.prop(current_rule, "type", text="")

            if current_rule.type == "OBJECT":
                row = box.row()
                row.prop(current_rule, "obj_type", text="Type")
                row.prop(current_rule, "obj_mode", text="Mode")
            elif current_rule.type == "WORKSPACE":
                row = box.row()
                row.prop(current_rule, "workspace_name", text="Workspace name")
            elif current_rule.type == "CUSTOM":
                row = box.row()
                row.prop(current_rule, "custom_criteria", text="Criteria")

            row = box.row()
            row.prop(current_rule, "page", text="Page")


def load_default_pages():
    """Populate add-on preferences with default page switching rules."""
    logger.info("DM > CONFIG > LOAD DEFAULT PAGES")
    prefs = get_prefs()
    for page in DEFAULT_PAGES:
        item = prefs.pages.add()
        item.page = page["page"]
        item.type = page["type"]
        item.obj_type = page["obj_type"]
        item.obj_mode = page["obj_mode"]
        item.workspace_name = page["workspace_name"]
        item.custom_criteria = page.get("custom_criteria", "")


pref_classes = (
    DMSB_PG_pages,
    DMSB_OT_pages,
    DMSB_UL_pages,
    DMSB_AP,
    DMSB_OT_refresh_analytics,
    DMSB_OT_open_log,
    DMSB_OT_copy_diagnostics,
)


def register():
    logger.info("DM > CONFIG > Preferences Register: %s", __package__)
    try:
        for cls in pref_classes:
            bpy.utils.register_class(cls)
    except Exception as e:
        logger.error("DM > CONFIG > Preferences Register Error: %s", e)

    prefs = get_prefs()
    if len(prefs.pages) == 0:
        load_default_pages()


def unregister():
    logger.info("DM > CONFIG > Preferences Unregister: %s", __package__)
    for cls in reversed(pref_classes):
        try:
            bpy.utils.unregister_class(cls)
        except Exception as e:
            logger.error("DM > CONFIG > Preferences Unregister Error: %s", e)
