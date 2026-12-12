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
import sys
import tempfile

IS_DEBUG = False  # Set to False for release
DEBUG_INTERVAL_MULTIPLIER = 6 if IS_DEBUG else 1
LOG_PATH = os.path.join(tempfile.gettempdir(), "dm_blender.log")


def setup_logger() -> logging.Logger:
    """Initialize and return the shared DeckMania logger."""
    logger = logging.getLogger("DeckMania")
    logger.propagate = False
    logger.setLevel(logging.DEBUG if IS_DEBUG else logging.WARNING)

    formatter = logging.Formatter("%(asctime)s %(levelname)s:%(name)s:%(message)s")

    if not any(isinstance(h, logging.FileHandler) for h in logger.handlers):
        file_handler = logging.FileHandler(LOG_PATH, mode="w", encoding="utf-8")
        file_handler.setFormatter(formatter)
        logger.addHandler(file_handler)

    if not any(
        isinstance(h, logging.StreamHandler) and not isinstance(h, logging.FileHandler)
        for h in logger.handlers
    ):
        console_handler = logging.StreamHandler(sys.stdout)
        console_handler.setFormatter(formatter)
        console_handler.setLevel(logging.DEBUG if IS_DEBUG else logging.WARNING)
        logger.addHandler(console_handler)

    return logger


logger = setup_logger()
