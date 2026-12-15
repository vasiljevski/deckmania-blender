# DeckMania for Blender improvement tracker

Last verified on 2026-12-13 at [`77dae89`](https://github.com/vasiljevski/deckmania-blender/commit/77dae89) on `upgrade_streamdeck_sdk`. This snapshot includes the changes from PRs #7–#9. It describes the reviewed code regardless of merge or release status.

**Of the 10 original proposals, 5 are partial, 5 are open and 0 are complete across all applicable components.** The Stream Deck plugin now has 95 passing tests. The Blender add-on still has no automated test suite in this repository.

## Prioritized backlog

The numbers preserve the original review IDs. **Partial** means some of the requested behavior is in place. Mark a proposal **Done** once all applicable work is verified. Record the supporting PR or test when changing a status.

### P1 — Connection handling and logging

The original review rated the connection finding **Medium**. The [bridge](streamdeck-plugin/src/bridge.ts) accepts connections without verifying a Blender session and sends outgoing messages, including scripts, to every open client. The [bridge tests](streamdeck-plugin/test/bridge.test.mjs) currently expect that broadcast. Change the expectation alongside the implementation of #2.

| ID | Proposal | Status | Stream Deck plugin | Blender add-on |
|---|---|---|---|---|
| 1 | Limit connections to the intended local session | Open | Bind explicitly to `127.0.0.1`, verify a per-session token or nonce and reject unknown clients. | Complete the session handshake on connection and reconnection. |
| 2 | Target the registered Blender client | Open | Deliver messages only to the registered connection. Test that other clients receive nothing. | Re-register after reconnecting and verify that the new connection receives updates. |
| 4 | Redact scripts and payloads | Partial | The default is now `WARN`. Remove raw payloads from verbose [bridge logs](streamdeck-plugin/src/bridge.ts) and check error paths. | Redact message contents in [controller logs](deckmania_streamdeck_blender/controller.py) and verify that script text stays out of logs. |

### P2 — Message contracts and Blender behavior

| ID | Proposal | Status | Stream Deck plugin | Blender add-on |
|---|---|---|---|---|
| 3 | Validate messages before dispatch | Partial | [Typed events and feedback checks](streamdeck-plugin/src/protocol.ts) handle malformed feedback. Complete runtime validation of event-specific payloads and IDs. | Validate incoming button snapshots and action payloads before routing them. Use the same valid and invalid examples on both sides. |
| 5 | Replace configurable `eval()` expressions where practical | Open | Check compatibility with existing action settings when the expression format changes. | Define supported conditions for [pages](deckmania_streamdeck_blender/model_pages.py), [dialogs](deckmania_streamdeck_blender/model_actions_dialog.py) and [tools](deckmania_streamdeck_blender/model_actions_tool.py). Test existing configurations and unsupported expressions. |
| 6 | Test message routing and state | Partial | **Done.** Tests cover bridge parsing, button state, profile selection and all six actions. | Add tests for [button parsing and action dispatch](deckmania_streamdeck_blender/action_dispatcher.py), including stale IDs and malformed messages. |
| 7 | Exercise both sides of the connection | Partial | **Done for simulated clients.** The [WebSocket fixture](streamdeck-plugin/test/helpers/mock-websocket.mjs) exercises serialization without opening a network port. | Connect the Python client to a test server. Verify a button snapshot, action, feedback and reconnect cycle. Add a Blender `bpy` smoke test where practical. |
| 9 | Document the protocol and lifecycle | Partial | The [plugin README](streamdeck-plugin/README.md) describes the message envelope and port. Add per-event examples, required fields and trust boundaries. | Align the [add-on README](deckmania_streamdeck_blender/README.md) with the port files below. Document focus, reconnect and state synchronization in the same exchange. |

### P3 — Blender CI and packaging

| ID | Proposal | Status | Stream Deck plugin | Blender add-on |
|---|---|---|---|---|
| 8 | Test supported Blender and Python runtimes | Open | The [existing workflow](.github/workflows/streamdeck-plugin.yml) checks the Node.js plugin on Windows and macOS. | Run tests against supported Blender builds and their bundled Python. Lint first-party Python only. No Python lint workflow is currently tracked. |
| 10 | Make bundled dependencies reproducible | Open | [package.json](streamdeck-plugin/package.json) declares `ws` directly. The plugin lockfile stays local. | Inventory [pyperclip](deckmania_streamdeck_blender/pyperclip/) and [websockets](deckmania_streamdeck_blender/websockets/). Record versions, sources and licenses. Pin replacements where practical and verify installation on supported platforms. |

## Completed plugin work

| Change | Behavior verified |
|---|---|
| [PR #7 — Plugin review](https://github.com/vasiljevski/deckmania-blender/pull/7) | Page fallback is per device. Reconnecting replaces the device entry and disconnecting removes it. Concurrent profile scans share a result. Late feedback is ignored and SDK errors are logged. |
| [PR #7 — Action state](https://github.com/vasiljevski/deckmania-blender/pull/7) | Actions share registration logic across appearance and settings changes. Tapping a dial updates its cached slot. Button changes restart a 400 ms debounce timer. |
| [PR #8 — Regression tests and CI](https://github.com/vasiljevski/deckmania-blender/pull/8) | Isolated tests cover Script, Tool, Switch, Dial, Dialog and Pie. Windows and macOS jobs run TypeScript checks, tests with coverage and a production build. |
| [Focus handling](https://github.com/vasiljevski/deckmania-blender/commit/7624a98) and [dial cleanup](https://github.com/vasiljevski/deckmania-blender/commit/4569a3a) | Losing focus cancels a queued page change, including during startup. Clearing a configured dial removes its old checks from subsequent button logs. |
| [PR #9 — SDK migration](https://github.com/vasiljevski/deckmania-blender/pull/9) | Upgraded from SDK 1.x to 3.0.8, updated JSON imports and logging, and added controller type checks. The production build and Elgato CLI validation passed. |

## Runtime and verification

- The [plugin manifest](streamdeck-plugin/com.deckmania.blender.sdPlugin/manifest.json) specifies Node.js 24 and Stream Deck 7.1 or later. [Rollup](streamdeck-plugin/rollup.config.mjs) bundles the [plugin entry point](streamdeck-plugin/src/plugin.ts).
- The [Blender add-on](deckmania_streamdeck_blender/__init__.py) declares Blender 4.3 as its minimum. Its [WebSocket client](deckmania_streamdeck_blender/view_streamdeck.py) connects to the plugin on localhost. The [plugin port file](streamdeck-plugin/com.deckmania.blender.sdPlugin/port) and [add-on port file](deckmania_streamdeck_blender/port) must agree. Both currently contain `8080`.
- [Profile selection](streamdeck-plugin/src/profiles.ts), [button state](streamdeck-plugin/src/shared.ts) and [action handlers](streamdeck-plugin/src/actions/) run in the plugin. Blender coordinates execution through the [controller](deckmania_streamdeck_blender/controller.py) and [Blender operators](deckmania_streamdeck_blender/view_blender.py). Profiles and example actions live in the [starter pack](starter-pack/).
- Configured Python scripts execute in Blender. Review imported profiles and scripts before using them. Proposal #5 covers configuration expressions separately from intentional script actions.

Run from `streamdeck-plugin/` with Node.js 24.

```sh
npm install
npm test
npm run coverage
npm run build
```

The latest local `npm test` run used Node.js 24.14.0 and passed **95 of 95 tests** across 10 test files, with no skips or TODOs. The [test suite](streamdeck-plugin/test/) simulates devices, profile files and WebSocket traffic. Live Blender and physical Stream Deck behavior remain unverified.

When updating this tracker, refresh the revision, date, proposal counts and test results together. Keep completed plugin work visible while related Blender tasks remain open.
