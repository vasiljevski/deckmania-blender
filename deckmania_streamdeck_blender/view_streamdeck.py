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
Background WebSocket client bridge between Blender and the Stream Deck plugin.
Runs in a daemon thread with an asyncio event loop so Blender's UI never blocks.
"""

import asyncio
import json
import logging
import os
import threading
import time
import traceback
import bpy
from bpy.app.handlers import persistent

from . import websockets

logger = logging.getLogger("DeckMania")

THREAD = None
SERVER = None
HOST = "127.0.0.1"
MESSAGE_QUEUE = None
LOOP = None

port_path = os.path.join(
    bpy.utils.script_path_user(), "addons", "deckmania_streamdeck_blender", "port"
)
try:
    with open(port_path, "r", encoding="utf-8") as file:
        PORT = file.read().strip()
except FileNotFoundError:
    PORT = "8080"
    logger.warning("DM > SD > PORT > Port file not found. Using default port: %s", PORT)


def send_to_controller(data: dict):
    """Forward incoming Stream Deck messages to the controller."""
    from .controller import view_streamdeck_receive

    view_streamdeck_receive(data)


async def send_to_streamdeck_coroutine(msg: dict):
    """Send a JSON-encoded payload over the active WebSocket connection."""
    global SERVER
    if SERVER and not SERVER.closed:
        try:
            logger.info("===>> DM > SD > SEND TO STREAMDECK > Message: %s", msg)
            if "timestamp" in msg:
                ms = int(time.time() * 1000) - msg["timestamp"]
                logger.info("===>> Send started after %dms.", ms)
            await SERVER.send(json.dumps(msg))
        except websockets.ConnectionClosed:
            logger.error("DM > SD > SEND TO STREAMDECK > Error: ConnectionClosed")
            conn_error()
        except Exception as e:
            logger.error("DM > SD > SEND TO STREAMDECK > Unexpected error while sending: %s", e)
    else:
        conn_error()


def send_to_streamdeck(msg: dict):
    """Thread-safe helper called from Blender's main thread to send a message."""
    global LOOP
    if LOOP and LOOP.is_running():
        asyncio.run_coroutine_threadsafe(send_to_streamdeck_coroutine(msg), LOOP)
    else:
        conn_error()


def conn_error():
    """Notify controller that the Stream Deck connection closed or failed."""
    send_to_controller({"event": "conn_close"})


async def listener_task(websocket):
    """Continuously receive and dispatch JSON messages from Stream Deck."""
    global SERVER
    try:
        while True:
            data = await websocket.recv()
            try:
                parsed_data = json.loads(data)
                send_to_controller(parsed_data)
            except Exception as e:
                logger.error("DM > SD > LISTENER > An error occurred after receiving data: %s", e)
                logger.error(traceback.format_exc())
                if not data:
                    raise websockets.ConnectionClosed(1000, "Connection closed with empty data")
    except websockets.ConnectionClosed as close_error:
        logger.warning("DM > SD > LISTENER > Connection with StreamDeck closed: %s", close_error)
        SERVER = None
        conn_error()


async def connect_to_websocket():
    """Maintain a persistent WebSocket client connection with automatic retry."""
    global SERVER
    while True:
        try:
            async with websockets.connect(f"ws://localhost:{PORT}") as websocket:
                logger.info(
                    "DM > SD > CONNECT TO WS > Connected to StreamDeck at ws://localhost:%s",
                    PORT,
                )
                SERVER = websocket
                await listener_task(websocket)
        except (ConnectionRefusedError, OSError) as connection_error:
            logger.error(
                "DM > SD > CONNECT TO WS > WebSocket connection attempt failed: %s",
                connection_error,
            )
            SERVER = None
        except Exception as general_error:
            logger.error(
                "DM > SD > CONNECT TO WS > An unexpected error occurred: %s",
                general_error,
            )
            SERVER = None
        finally:
            if SERVER is None:
                conn_error()

        await asyncio.sleep(5.0)


def thread_function():
    """Start a dedicated asyncio event loop on the worker thread."""
    global LOOP, MESSAGE_QUEUE
    if SERVER is None:
        try:
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            LOOP = loop
            MESSAGE_QUEUE = asyncio.Queue()
            loop.create_task(connect_to_websocket())
            loop.run_forever()
            loop.close()
        except Exception as e:
            logger.error("DM > SD > THREAD > Start Connection Error: %s", e)


def ensure_thread_is_running():
    """Start the background WebSocket thread if it is not currently alive."""
    global THREAD
    if THREAD is None or not THREAD.is_alive():
        logger.info("DM > SD > ENSURE THREAD > Starting new connection thread...")
        THREAD = threading.Thread(target=thread_function, daemon=True)
        THREAD.start()


@persistent
def start_thread(scene):
    """Blender load_post handler ensuring the connection thread is running."""
    ensure_thread_is_running()


def register():
    bpy.app.handlers.load_post.append(start_thread)
    logger.info("DM > SD > View StreamDeck Register")


def unregister():
    if start_thread in bpy.app.handlers.load_post:
        bpy.app.handlers.load_post.remove(start_thread)
    logger.info("DM > SD > View StreamDeck Unregister")
