# DeckMania Blender Add-on

Source code for the **DeckMania for Blender** Python add-on. Built for Blender 4.3 and newer, this add-on connects to the Stream Deck plugin via WebSocket to execute incoming actions, monitor context changes, and synchronize UI states in real time.

## Overview and architecture

- **WebSocket client:** Connects to the local WebSocket server hosted by the Stream Deck plugin on port `8080` and manages reconnection while Blender is running.
- **Context and focus tracking:** Monitors active object modes, workspaces, and window focus to trigger automatic profile page switching.
- **Action execution and state synchronization:** Executes incoming scripts, tools, dials, switches, dialogs, and pie menus while updating visible Stream Deck buttons.

## Prerequisites

To develop, test, or package the add-on from source, install:

- **Blender:** 4.3 or newer
- **Visual Studio Code** with the [Blender Development](https://marketplace.visualstudio.com/items?itemName=JacquesLucke.blender-development) extension for live debugging and reloading

## Project structure

```text
blender-addon/
├── __init__.py                 # Entry point and registration
├── controller.py               # Command routing and event handling
├── model_actions.py            # Base action definitions
├── model_actions_dial.py       # Dial action logic
├── model_actions_dialog.py     # Dialog action logic
├── model_actions_pie.py        # Pie menu action logic
├── model_actions_script.py     # Python script execution
├── model_actions_switch.py     # Toggle/switch state logic
├── model_actions_tool.py       # Blender tool activation
├── model_pages.py              # Profile page mapping
├── view_blender.py             # Blender UI and context observers
├── view_streamdeck.py          # Stream Deck state formatting
├── preferences.py              # Preferences and connection settings
├── tasks.py                    # Background task scheduling
├── port                        # Local port configuration
├── extras/                     # Action resources
├── pyperclip/                  # Bundled clipboard library
└── websockets/                 # Bundled WebSocket client library
```

## Development and build setup

1. Open the `blender-addon/` directory in Visual Studio Code.
2. Open the Command Palette with `Ctrl+Shift+P` or `Cmd+Shift+P`.
3. Run **Blender: Start** and select your Blender 4.3 or newer executable.
4. The Blender Development extension automatically links and reloads the add-on whenever you save changes.

To package the add-on for distribution:

1. Remove `__pycache__` directories and temporary development files.
2. Compress the `blender-addon` folder into a `.zip` archive. The archive should contain `__init__.py` directly inside one top-level folder.
3. In Blender, choose **Edit > Preferences > Add-ons > Install from Disk**, or drag and drop the archive into the Blender window.

## Communication protocol

The Blender add-on operates as a WebSocket client connecting to the Stream Deck plugin on localhost (default port 8080, configurable in the add-on preferences).

Messages are exchanged as JSON payloads structured around an event identifier and a data payload:

- **Blender to Plugin:** Reports application focus changes (`isBlenderActive`), requests automatic page switches (`openPage`), and pushes button state updates (`updateStreamdeck`).
- **Plugin to Blender:** Sends scripts, tool activations, dial steps, switch toggles, and menu selections for execution in Blender.
