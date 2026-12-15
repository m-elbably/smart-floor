<div align="center">

<img src="docs/icon.svg" width="96" alt="Smart Floor icon">

# Smart Floor

**Sketch a house in minutes, then walk through it.**

Draw rooms, doors, windows, stairs, gardens and furniture on a 2D plan.<br>
See it in 3D or walk through it in first person. The editor works offline. You can optionally connect an AI assistant.

[![License: MIT](https://img.shields.io/badge/license-MIT-10b981.svg)](LICENSE)
![Platforms](https://img.shields.io/badge/platforms-Linux%20%7C%20Windows%20%7C%20macOS-3f3f46.svg)

[**Download**](https://github.com/m-elbably/smart-floor/releases/latest) · [Quick start](#quick-start) · [Assistant](#optional-ai-assistant) · [Features](#features) · [Using it](#using-it) · [Development](#development) · [Contributing](CONTRIBUTING.md)

<img src="docs/screenshots/view-3d.png" alt="A furnished single-storey house with a garden, in the 3D view" width="900">

</div>

## Quick start

[Install Smart Floor](#install) and open the sample house on Home. Press **Tab** to see it in 3D. To start your own plan, create a project, press **R** and drag a rectangle. Press **F** to furnish it. The editor works offline without an AI account.

The optional assistant described here is available in this source tree. Published releases may differ. To try it from source, follow [Development](#development).

## Features

- **A sample house to explore.** Open a furnished house with a garden from the home screen, walk through it, and take it apart.
- **Rooms in seconds.** Drag out rectangles, click out polygons, or stamp one of 23 furnished room templates. Walls, shared walls and floor areas are worked out for you.
- **Type exact sizes.** While drawing, type `3.5`, `350cm` or `4x3` and press Enter. Snapping to grid, corners and walls is on by default; hold Alt to turn it off.
- **Doors, windows and stairs.** Doors and windows slide along walls. Stairs are parametric (straight, L, U or spiral) and connect floors.
- **Multiple floors.** Stack floors and duplicate one floor onto the next. Floors above or below can be shown ghosted.
- **84 furniture and garden items.** Search them, choose colour variants, place them by drag-and-drop, and rotate or scale them. You can add your own `.glb` models.
- **Gardens.** Draw grass, patio, path, driveway and pool zones, plus trees, hedges, flower beds and outdoor furniture, and mark the site boundary.
- **Three ways to look at it.** A 2D plan, an orbiting 3D view, and a WASD walk-through. Press Tab to switch.
- **Export.** PNG image, GLB 3D model, PDF plan (1:50, 1:100 or fit to page), SVG plan, DXF drawing for CAD (LibreCAD, AutoCAD, FreeCAD), a CSV of quantities to price the job in a spreadsheet, or a `.smartfloor` project file you can share.
- **Saves automatically.** There is no Save button. Design commands support undo and redo. The app keeps one local SQLite database and up to three daily backups.
- **Offline editing.** Draw, furnish, walk through and export without a model, account or network connection. Light and dark themes are included.

## Optional AI assistant

Start a conversation on Home to propose a project, or open **Assistant** beside a plan to inspect the design, draw rooms and garden zones, place catalog furniture or edit selected objects. Each project has its own conversations. You can keep drawing while you chat.

Local editor requests such as “List furniture” or “Add a sofa” work without a model. To draw a rectangular room through chat, follow these steps.

1. [Connect a model](docs/ai-setup.md). For local use, start LM Studio on loopback, refresh the model list and check the connection. OpenAI, Anthropic Claude and Google Gemini are optional cloud services. Their adapters have offline integration coverage. Live compatibility depends on account access and model support. Review [what gets shared](docs/privacy.md) first.
2. Try “Add a bedroom 3 by 4 metres.” Fill in missing details in the conversation or use the inline form. Forms are selected locally.
3. Check the room dimensions and position on the plan. **Approve** applies the preview. **Reject** leaves the plan unchanged. A manual edit can expire a proposal.

| Enter room details | Review before approving |
| --- | --- |
| [![Light workspace with project conversations and room fields](docs/screenshots/ai-room-form.png)](docs/screenshots/ai-room-form.png) | [![Dark workspace with a dashed room preview and approval controls](docs/screenshots/ai-room-preview.png)](docs/screenshots/ai-room-preview.png) |

These examples use a sample project and simulated provider responses. See the [user guide](docs/ai-user-guide.md) for placement, undo and the approved result.

## Screenshots

| 2D plan | Multiple floors |
|---|---|
| ![2D floor plan with furnished rooms and a garden](docs/screenshots/plan-2d.png) | ![Bedrooms on the first floor, with the ground floor ghosted below](docs/screenshots/floors.png) |
| **Furniture catalog** | **Room templates** |
| ![Furniture catalog panel next to the plan](docs/screenshots/catalog.png) | ![Room templates dialog](docs/screenshots/templates.png) |
| **Walk-through** | **Inspector** |
| ![First-person view from the patio, looking in through the front doors](docs/screenshots/walk.png) | ![A selected room with its properties in the inspector](docs/screenshots/inspector.png) |

## Install

1. Download the file for your platform from the [latest release](https://github.com/m-elbably/smart-floor/releases/latest). Each one is a single self-contained file:

| Platform | File |
|---|---|
| Linux x64 / arm64 / armhf | `smart-floor-linux_x64` / `_arm64` / `_armhf` |
| Windows x64 | `smart-floor-win_x64.exe` |
| macOS (Apple Silicon and Intel) | `smart-floor-mac_universal` |

2. Run it. On Linux and macOS, first make it executable: `chmod +x smart-floor-linux_x64` (or `smart-floor-mac_universal`). On macOS the binary is unsigned, so the first time, right-click it and choose **Open**.

Smart Floor uses your system's web view: WebView2 on Windows, WebKit on macOS, and WebKitGTK on Linux. On Linux it needs `libwebkit2gtk-4.1-0` (or `-4.0-37`); most desktop distributions already have it. The app needs WebGL, and it tells you if WebGL is unavailable.

Your projects are kept in `smart-floor/smart-floor.sqlite` inside your OS data folder (`~/.local/share` on Linux, `%APPDATA%` on Windows, `~/Library/Application Support` on macOS), next to its daily `.bak1`…`.bak3` backups.

## Using it

| Key | Action |
|---|---|
| **V / M** | select, measure |
| **R / P / T** | rectangle room, polygon room, room template |
| **W / D / N / S** | free wall or fence, door, window, stair |
| **F / G / B** | furniture catalog, garden zone, site boundary |
| **Tab** | cycle 2D → 3D → Walk |
| **Ctrl+Z / Ctrl+Shift+Z** | undo / redo |
| **Ctrl+L** / **Ctrl+B** | focus chat / toggle project navigation (Cmd on macOS) |
| **Ctrl+K** / **?** | command palette / all shortcuts |

- Press **R** while placing a template or a piece of furniture to rotate it. Arrow keys nudge the selection by 1 cm, or by 10 cm with Shift.
- In Walk mode, click to capture the mouse, move with WASD, hold Shift to run, and press Esc to leave.
- To share a project, export it as a `.smartfloor` file. To open one, use **Import** on the home screen.

## Development

You need **Node.js 20.19+ or 22.12+**.

```bash
npm install          # also copies sql-wasm.wasm into public/
npx neu update       # once: downloads the Neutralino binaries into bin/
npm run dev          # Vite on loopback + the Neutralino window, with hot reload
npm run check        # type check + every src/**/*.check.ts self-check
```

- `npm run dev` starts its own Vite server on 127.0.0.1, preferring port 5188 and choosing another free port when needed. The launcher passes the bound URL to Neutralino, which injects its globals directly. Closing the window stops Vite. The launcher leaves `index.html` unchanged. Wait for “Smart Floor desktop workspace ready” in the console.
- `npm run vite` runs the UI alone in a browser tab, with an in-memory database. This is handy for UI work and headless tests.

`npm run check` includes deterministic provider, approval, conversation and A2UI checks. It needs no model or paid key. Run `npx tsx scripts/run-surfaces.ts` for 50 offline room form checks with zero model calls. Live comparisons are separate and use synthetic fixtures. See [evaluation](specs/ai/evaluation.md) before running them.

### Build

```bash
npm run build        # vite build + neu build --embed-resources
```

The result is one self-contained binary per platform in `release/smart-floor/`, with the app's files embedded and, on Windows, the app icon. To publish a release, run this from a clean `main`:

```bash
npm run release -- patch   # or minor, major, or an exact version like 1.2.0
```

It runs the checks, bumps the version in `package.json` and `neutralino.config.json`, commits, tags `vX.Y.Z` and pushes. The tag starts the [release workflow](.github/workflows/release.yml), which builds the binaries and attaches them to a GitHub release.

### How it is built

[Neutralinojs](https://neutralino.js.org) · [Vue 3](https://vuejs.org) + [Nuxt UI](https://ui.nuxt.com) · [three.js](https://threejs.org) · [sql.js](https://sql.js.org) · [jsPDF](https://github.com/parallax/jsPDF)

```
src/
  ai/        provider transport, conversation, orchestration, A2UI and floor planning
  editor/    model, commands (undo/redo), tools, snapping, geometry
  scene/     three.js viewport, 3D builders, walk mode
  catalog/   furniture manifest + procedural model builders
  db/        sql.js database, migrations, autosave and backups
  export/    PNG, GLB, PDF, SVG, DXF, CSV and .smartfloor export
  ui/        editor components, workspace, assistant and A2UI renderer
specs/       requirements, design and implementation notes
```

For assistant development, start with the [master feature register](specs/ai/feature-register.md), [native editor coverage](specs/ai/native-coverage.md) and [roadmap](specs/ai/roadmap.md). See the [architecture](specs/ai/architecture.md), [design decisions](specs/ai/decisions.md) and [restricted A2UI profile](specs/ai/a2ui.md) for implementation guidance.

## Contributing

Bug reports, ideas and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md), which also explains how to add a catalog item with no code changes beyond one manifest entry.

## License

Based on [Smart Floor](https://github.com/m-elbably/smart-floor) by Mohamed El-Bably. Distributed under the [MIT License](LICENSE).
