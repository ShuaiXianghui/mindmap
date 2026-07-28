# CLAUDE.md

Guidance for AI assistants working in this repository.

## Project overview

Single-page mind mapping app. Main UI/logic: `index.html` (embedded CSS/JS). Renders with [Mind Elixir](https://mind-elixir.com/) v5.11.2; PNG via native `exportPng` or html2canvas; share links via lz-string. Dependencies in `vendor/` (offline-capable). Data in `localStorage`. Optional Tauri 2 shell: `src-tauri/`.

## Running

```bash
open index.html
./mindmap                  # local server only
./mindmap path/to/map.json # auto-load JSON
```

Desktop: `npm run dev` / `npm run build:mac` / `npm run build:win`.

No automated tests or linter.

## Architecture

**App IIFE** in `index.html`. State `{ maps, currentMapId, theme, … }` → `localStorage` key `mindmap_app`. Trees → `mindmap_data_<id>`.

**Format:** `{ nodeData: { topic, id, expanded, children, direction?, hyperLink?, note? } }`.

**Import:** `normalizeNode` / `tryExtract` (JSON shapes); `markdownToNodeData` (headings, bullets, indent); drag-drop + file input (`.json`/`.md`).

**Dedup (CLI auto-load):** `contentHashOf` fingerprints topic/link/note (ignores ids).

**Save:** 500ms debounce on `operation`; `flushSave` on Ctrl+S, export, switch map, unload (`beforeunload` / `visibilitychange` / `pagehide`).

**Layout:** panel open/resize uses `mei.layout()` + `mei.linkDiv()` (not full `refresh`).

**Search:** map list filter; in-map node search (`Ctrl/Cmd+F`) via `findEle` / `selectNode`.

**Copy out:** selected subtree → Markdown or JSON for AI round-trips.

**i18n:** `setLang` applies without `location.reload`.

## AI workflow

When user asks to make/visualize a mind map:
1. Write JSON (any supported shape) or Markdown outline as `<topic>.json` / `.md`
2. Run `./mindmap <file>` for JSON, or open app and use paste/import for Markdown
