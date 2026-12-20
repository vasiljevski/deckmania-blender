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
import queue
import threading
import time
import traceback
import uuid
import bpy
from bpy.app.handlers import persistent

from . import websockets

logger = logging.getLogger("DeckMania")

THREAD = None
SERVER = None
HOST = "127.0.0.1"
MESSAGE_QUEUE = queue.Queue()
LOOP = None
SHUTDOWN_EVENT = None
STOP_REQUESTED = threading.Event()
PENDING_DIAGNOSTIC_PINGS = {}

port_path = os.path.join(
    bpy.utils.script_path_user(), "addons", "deckmania_streamdeck_blender", "port"
)
try:
    with open(port_path, "r", encoding="utf-8") as file:
        port = int(file.read().strip())
        if not 1 <= port <= 65535:
            raise ValueError(f"Port out of range: {port}")
        PORT = str(port)
except FileNotFoundError:
    PORT = "8080"
    logger.warning("DM > SD > PORT > Port file not found. Using default port: %s", PORT)
except (OSError, ValueError) as e:
    PORT = "8080"
    logger.error("DM > SD > PORT > Invalid port file. Using default port %s: %s", PORT, e)


def send_to_controller(data: dict):
    """Queue incoming messages for controller handling on Blender's main thread."""
    MESSAGE_QUEUE.put(data)


def process_incoming_messages():
    """Dispatch queued WebSocket messages from Blender's main thread."""
    from .controller import view_streamdeck_receive

    while True:
        try:
            payload = MESSAGE_QUEUE.get_nowait()
        except queue.Empty:
            break
        try:
            view_streamdeck_receive(payload)
        except Exception as e:
            logger.error("DM > SD > MESSAGE QUEUE > Failed to process message: %s", e)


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


async def _run_connection_test() -> dict:
    """Verify the active WebSocket with a plugin round-trip ping."""
    websocket = SERVER
    if websocket is None or websocket.closed:
        return {"status": "disconnected"}

    request_id = uuid.uuid4().hex
    loop = asyncio.get_running_loop()
    response_future = loop.create_future()
    PENDING_DIAGNOSTIC_PINGS[request_id] = response_future
    started_at = time.perf_counter()

    try:
        await websocket.send(json.dumps({
            "event": "diagnostic_ping",
            "data": {"request_id": request_id},
        }))
        response = await asyncio.wait_for(response_future, timeout=2.0)
        return {
            "status": "connected",
            "latency_ms": round((time.perf_counter() - started_at) * 1000),
            "plugin_port": response.get("port"),
        }
    except asyncio.TimeoutError:
        return {"status": "timeout"}
    except websockets.ConnectionClosed:
        return {"status": "disconnected"}
    except Exception as e:
        logger.error("DM > SD > Connection test failed: %s", e)
        return {"status": "error"}
    finally:
        PENDING_DIAGNOSTIC_PINGS.pop(request_id, None)


def request_connection_test():
    """Schedule a non-blocking WebSocket ping from Blender's main thread."""
    if LOOP is None or not LOOP.is_running():
        return None
    return asyncio.run_coroutine_threadsafe(_run_connection_test(), LOOP)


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
                if (
                    isinstance(parsed_data, dict)
                    and parsed_data.get("event") == "diagnostic_pong"
                ):
                    payload = parsed_data.get("data")
                    if isinstance(payload, dict):
                        request_id = payload.get("request_id")
                        if isinstance(request_id, str):
                            response_future = PENDING_DIAGNOSTIC_PINGS.get(request_id)
                            if response_future is not None and not response_future.done():
                                response_future.set_result(payload)
                    continue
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
    while not STOP_REQUESTED.is_set():
        try:
            async with websockets.connect(f"ws://{HOST}:{PORT}") as websocket:
                logger.info(
                    "DM > SD > CONNECT TO WS > Connected to StreamDeck at ws://%s:%s",
                    HOST,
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

        if SHUTDOWN_EVENT is not None and not STOP_REQUESTED.is_set():
            try:
                await asyncio.wait_for(SHUTDOWN_EVENT.wait(), timeout=5.0)
            except asyncio.TimeoutError:
                pass


def thread_function():
    """Start a dedicated asyncio event loop on the worker thread."""
    global LOOP, SERVER, SHUTDOWN_EVENT
    loop = asyncio.new_event_loop()
    try:
        asyncio.set_event_loop(loop)
        LOOP = loop
        SHUTDOWN_EVENT = asyncio.Event()
        if STOP_REQUESTED.is_set():
            SHUTDOWN_EVENT.set()

        connection_task = loop.create_task(connect_to_websocket())
        connection_task.add_done_callback(lambda _: loop.stop())
        loop.run_forever()
    except Exception as e:
        logger.error("DM > SD > THREAD > Start Connection Error: %s", e)
    finally:
        pending_tasks = asyncio.all_tasks(loop)
        for task in pending_tasks:
            task.cancel()
        if pending_tasks:
            loop.run_until_complete(asyncio.gather(*pending_tasks, return_exceptions=True))
        loop.close()
        LOOP = None
        SERVER = None
        SHUTDOWN_EVENT = None
        asyncio.set_event_loop(None)


def ensure_thread_is_running():
    """Start the background WebSocket thread if it is not currently alive."""
    global THREAD
    if THREAD is None or not THREAD.is_alive():
        STOP_REQUESTED.clear()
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
    global THREAD
    if start_thread in bpy.app.handlers.load_post:
        bpy.app.handlers.load_post.remove(start_thread)

    STOP_REQUESTED.set()
    loop = LOOP
    if loop is not None and loop.is_running():
        async def shutdown_connection():
            if SHUTDOWN_EVENT is not None:
                SHUTDOWN_EVENT.set()
            websocket = SERVER
            if websocket is not None and not websocket.closed:
                await websocket.close()

        try:
            shutdown_future = asyncio.run_coroutine_threadsafe(shutdown_connection(), loop)
            shutdown_future.result(timeout=3.0)
        except Exception as e:
            logger.error("DM > SD > THREAD > Error stopping WebSocket connection: %s", e)

    if THREAD is not None and THREAD.is_alive():
        THREAD.join(timeout=3.0)
        if THREAD.is_alive():
            logger.error("DM > SD > THREAD > WebSocket thread did not stop in time")
        else:
            THREAD = None

    while not MESSAGE_QUEUE.empty():
        try:
            MESSAGE_QUEUE.get_nowait()
        except queue.Empty:
            break

    logger.info("DM > SD > View StreamDeck Unregister")
