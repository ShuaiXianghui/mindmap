# CLAUDE.md

Guidance for AI assistants working in this repository.

## Project overview

Zero-build, offline-capable single-page mind mapping app (PWA-ready). Renders with [Mind Elixir](https://mind-elixir.com/) v5.11.2; PNG/SVG via native export or html2canvas fallback; share links via lz-string. Vendored dependencies in `vendor/`. Data persisted in `localStorage`. Optional Tauri 2 shell: `src-tauri/`.

## Files

- `index.html` — Semantic HTML shell & PWA meta links
- `styles.css` — Apple-style design system, Mind Elixir theme/toolbar overrides, Markdown note preview & custom modal styles
- `i18n.js` — Bilingual (`zh` / `en`) strings, `t()`, `setLang()`, `applyI18n()`
- `app.js` — `MindMapCore` (pure DOM-free helpers, UMD-exported for tests) + browser `App` IIFE
- `manifest.json`, `sw.js`, `icon.svg`, `icon-192.png`, `icon-512.png` — PWA manifest, icons & offline Service Worker
- `tests/core.test.js` — Node built-in unit tests (`npm test`)

## Running & testing

```bash
open index.html
./mindmap                  # local server only (ThreadingTCPServer)
./mindmap path/to/map.json   # auto-load JSON
./mindmap path/to/map.xmind  # auto-load XMind (.xmind)
npm test                   # run unit tests (node --test tests/core.test.js)
```

Desktop: `npm run dev` (cross-platform Node dev server `scripts/dev-server.js`) / `npm run build:mac` / `npm run build:mac:universal` / `npm run build:win` (auto-runs `scripts/prepare-frontend.js` to build `dist-frontend/`). CI desktop builds: `.github/workflows/build-desktop.yml`.

## Architecture

- **State:** `{ maps, currentMapId, theme, sidebarCollapsed, sortBy }` → `localStorage` key `mindmap_app` (map meta includes `pinned`, `contentHash`, `createdAt`, `updatedAt`). Trees → `mindmap_data_<id>`.
- **Format:** `{ nodeData: { topic, id, expanded, children, direction?, hyperLink?, note? } }` (`theme` stripped on load/save/share so app theme controls rendering cleanly).
- **Import / Backup:** `normalizeNode` / `tryExtract` (JSON shapes); `markdownToNodeData` (headings, bullets, indent); zero-dependency `unzipEntries` + `parseXMindBytes` / `parseXMindJson` / `parseXMindXml` (XMind ZEN/2020+ & XMind 8, multi-sheet picker, tags/icons/arrows/summaries/notes/links/floating topics); `buildBackupPayload` / `parseBackupPayload` (full multi-map backup/restore with dedup); drag-drop + file input.
- **Dedup:** `contentHashOf` fingerprints topic/link/note/children (ignores volatile ids and `expanded`).
- **Save:** 500ms debounce on `operation` / `changeDirection` / `expandNode` / undo / redo; `flushSave` on Ctrl+S, export, switch map, unload (`beforeunload` / `visibilitychange` / `pagehide`).
- **Canvas controls:** Top toolbar Undo/Redo (synced with Mind Elixir history & cleared on map switch); bottom-right toolbar Fit (`scaleFit()`), Center, Fullscreen, Zoom ±, clickable `100%` zoom readout; clickable canvas note badges.
- **Right panel:** Link tab (safe `http/https` URL validation + iframe preview) & Note tab (Edit / Markdown Preview toggle).
- **i18n:** `setLang` applies live without `location.reload`, including Mind Elixir context menu by fixed ID.
