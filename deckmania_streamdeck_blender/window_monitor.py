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
import os
import platform
import threading
import time

logger = logging.getLogger("DeckMania")

match platform.system():
    case "Windows":
        import ctypes
        from ctypes import wintypes
    case "Darwin":
        import subprocess


class WindowFocusMonitor(threading.Thread):
    """Background thread monitoring whether Blender is the active OS foreground app."""

    def __init__(self, interval: float | None = None):
        super().__init__(daemon=True)
        self._stop_event = threading.Event()
        self.interval = interval if interval is not None else (
            1.0 if platform.system() == "Darwin" else 0.5
        )
        self.is_blender_active = False

    def stop(self):
        self._stop_event.set()

    def _check_foreground(self) -> bool:
        match platform.system():
            case "Windows":
                try:
                    blender_pid = os.getpid()
                    user32 = ctypes.windll.user32
                    fore_win = user32.GetForegroundWindow()
                    pid = wintypes.DWORD()
                    user32.GetWindowThreadProcessId(fore_win, ctypes.byref(pid))
                    return pid.value == blender_pid
                except Exception as e:
                    logger.error("Error checking active window on Windows: %s", e)
                    return False

            case "Darwin":
                try:
                    script = (
                        'tell application "System Events" to get the name of '
                        "the first process whose frontmost is true"
                    )
                    active_app = (
                        subprocess.check_output(["osascript", "-e", script])
                        .strip()
                        .decode("utf-8")
                    )
                    return active_app.lower() == "blender"
                except Exception as e:
                    logger.error("Error checking active application on macOS: %s", e)
                    return False

            case _:
                logger.warning("Unsupported OS for foreground check")
                return False

    def run(self):
        while not self._stop_event.is_set():
            self.is_blender_active = self._check_foreground()
            time.sleep(self.interval)
