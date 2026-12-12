# DeckMania Stream Deck Plugin

Source code for the DeckMania for Blender Elgato Stream Deck plugin. Built with TypeScript on the official Node.js Stream Deck SDK (`@elgato/streamdeck` 3.x), this plugin acts as the bridge between your Stream Deck hardware/mobile app and the Blender Python add-on.

## Overview and architecture

- **Local communication:** Connects directly to the DeckMania Blender add-on through a local WebSocket server on `localhost`, providing real-time command execution and state synchronization.
- **Custom actions:** Implements the six core action types: Script, Tool, Dial, Switch, Dialog, and Pie Menu.
- **Dynamic profile switching:** Receives active object mode and workspace changes from Blender and switches Stream Deck profile pages automatically.

## Prerequisites

To build and run the plugin from source, ensure you have the following installed:

- Node.js 24 (matches the plugin runtime)
- Elgato Stream Deck Software 7.1 or newer
- Elgato Stream Deck CLI, installed globally with `npm install -g @elgato/cli`

## Project structure

```text
streamdeck-plugin/
├── src/                        # TypeScript source code
├── com.deckmania.blender.sdPlugin/
│   ├── bin/                    # Compiled JavaScript output
│   ├── imgs/                   # Plugin and action icons
│   ├── ui/                     # Property Inspector interfaces
│   └── manifest.json           # Plugin metadata and SDK configuration
├── package.json                # Dependencies and build scripts
└── tsconfig.json               # TypeScript compiler configuration
```

## Development and build setup

For full details on the Elgato SDK and CLI workflow, see the official [Elgato Stream Deck Developer Documentation](https://docs.elgato.com/streamdeck/sdk/introduction/getting-started/).

All commands below should be run from the root directory of the plugin (where `package.json` and the `src/` folder are located):

1. Install dependencies:

   ```bash
   npm install
   ```

2. Link the plugin and enable developer mode:

   ```bash
   streamdeck link
   streamdeck dev
   ```

   `streamdeck link` registers the local `.sdPlugin` directory with Stream Deck. `streamdeck dev` enables automatic plugin restarts and Property Inspector debugging.

3. Build or watch for changes:

   - One-time production build:

     ```bash
     npm run build
     ```

   - Active development:

     ```bash
     npm run watch
     ```

4. Package for distribution as a `.streamDeckPlugin` file:

   ```bash
   streamdeck pack com.deckmania.blender.sdPlugin
   ```

## Regression tests

Run the following commands in `streamdeck-plugin` with Node.js 24 after installing dependencies.

- `npm test` type-checks the plugin and runs all tests, including the action suites.
- `npm run coverage` also reports line, branch and function coverage under `src/`.
  The suite requires at least 90% line, 85% branch and 85% function coverage overall.
- `node --enable-source-maps --test test/actions/dial.test.mjs` runs just the dial tests.

The tests use Node's test runner with isolated Stream Deck, WebSocket and profile
fixtures. They check serialized messages without opening a network port. No Blender
instance or physical Stream Deck is required.

The Stream Deck plugin workflow runs the coverage checks and production build
on Windows and macOS for each pull request. Coverage appears in each job's log.

## Logging

The plugin defaults to WARN. Set the environment variable DECKMANIA_LOG_LEVEL
before starting Stream Deck to choose ERROR, WARN, INFO, DEBUG, or TRACE.
Verbose levels may include button settings and scripts.

## Communication protocol

The Stream Deck plugin hosts a local WebSocket server (defaulting to port `8080`, or configurable via a local `port` file), while the Blender add-on connects to it as a client.

Communication uses lightweight JSON messages structured around an `event` identifier and a `data` payload:

- **Plugin to Blender:** Dispatches button presses, dial rotations, and menu selections.
- **Blender to Plugin:** Sends application focus, automatic page-switching triggers (`openPage`), and button state updates (`updateStreamdeck`).
