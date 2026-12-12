# DeckMania for Blender

**Save time. Create more.**

Official website, documentation and downloads: https://deckmania.com

## System requirements

- Windows or macOS
- Stream Deck 7.0 or newer
- Blender 4.3 or newer

## What does the DeckMania for Blender plugin do?

The plugin adds six types of buttons to your Stream Deck:

- **Script**
- **Tool**
- **Dial**
- **Switch**
- **Dialog**
- **Pie Menu**

It automatically switches the profile page on your Stream Deck based on your current object mode or workspace in Blender.

> **Note:** Automatic page switching only works with custom DeckMania profiles.

## About Stream Deck devices

For those unfamiliar with Stream Deck, it is a family of hardware devices with buttons that are actually LCD screens. This allows you to customize each button for your workflow.

If you do not want to invest in hardware, the Stream Deck mobile app is available from Elgato at no cost. Having customizable buttons for scripts, switches, custom dialogs, and custom pie menus can be surprisingly powerful.

## Repository structure

This repository contains the following main components:

- [`streamdeck-plugin`](streamdeck-plugin/) — Elgato Stream Deck plugin source, including TypeScript actions, assets, UI property inspectors, build configuration, and the plugin manifest.
- [`deckmania_streamdeck_blender`](deckmania_streamdeck_blender/) — Blender Python add-on that executes commands, tracks context and modes, and synchronizes state.
- [`starter-pack`](starter-pack/) — Ready-to-use starter profiles, icons, the user manual, and example resources.

## Support and community

DeckMania for Blender is open-source under the GPL license.

If you want to support ongoing development or unlock Decoration Packs, Icon Packs, Action Packs, and Predefined Smart Profiles, join us on Patreon:

[**Support DeckMania on Patreon**](https://www.patreon.com/deckmania_blender)
