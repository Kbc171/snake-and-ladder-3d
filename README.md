# Snakes & Ladders 3D — Classic & Hotspot Edition

An offline-ready 3D Snakes & Ladders tabletop game for **1 to 8 players**, built with **Three.js**, **Cannon.js**, Web Audio synthesis, and a zero-dependency Windows PowerShell/C# Hotspot LAN server.

## Features
- **1–8 Players**: Mix Human players and AI bots, customize names (in-menu or live mid-game), and choose from 8 sculpted 3D figurines with floating 3D nameplates.
- **Monopoly-Style Falling 3D Physics Dice**: 1 or 2 rounded ivory dice drop from above onto the board, bounce off wooden/brass rails, collide realistically, and settle on a face.
- **Classic Diorama Board**: 10×10 boustrophedon board (`1`–`100`), 3D wooden ladders, animated 3D snakes, and two layouts (`Classic Royal` & `High Stakes`).
- **Procedural Tabletop Audio**: Synthesized dice cup shake, velocity-scaled wooden clacks, pawn hops, ladder chimes, snake hiss + slide, and victory fanfare.
- **Hotspot / LAN Multiplayer**: Built-in HTTP + WebSocket server (`START_HOTSPOT_GAME.bat`) so players on your Wi-Fi or Windows Mobile Hotspot can join directly from their browser and watch synchronized 3D dice & turns.

## Quick Start
- **Local / Solo**: Open `index.html` in any modern browser.
- **Hotspot / LAN Multiplayer (Windows)**:
  1. Turn on Windows Mobile Hotspot (or connect devices to the same Wi-Fi).
  2. Double-click `START_HOTSPOT_GAME.bat`.
  3. Share the displayed URL (e.g. `http://192.168.137.1`) with friends to join.
