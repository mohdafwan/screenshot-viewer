# Mobbin Screenshot Viewer

A Chrome & Brave (Manifest V3) extension that collects app screenshots from the Mobbin page you are viewing and displays them in a clean popup preview and full-tab gallery with lightbox navigation.

## What it collects

- **Open screenshots** are collected by their highest-resolution image URL.
- **Gated screenshots** (the blurred tiles Mobbin shows when an account cannot view them) are captured **as displayed**: the extension rasterizes the tile's rendered appearance — image + backdrop blur + tint — into a blurred snapshot, and stores only that snapshot. The original image URL is never kept or exposed for a gated tile.

Captures are capped at 640px on the long edge and stored as WebP, which keeps a full page of gated tiles small.

## Features

- **Scan View**: Instantly collects all screenshots currently rendered on the active Mobbin page.
- **Include gated screens**: A toggle in the popup controls whether blurred/gated tiles are captured (on by default). Turning it off re-scans and drops them.
- **Auto-Scroll**: Smoothly scrolls down the page to trigger lazy-loaded screenshots available in your session and collects them as they appear.
- **Full Gallery & Lightbox**: Opens a dedicated tab with:
  - Adjustable grid columns (`2`, `3`, `4`, `6`)
  - Label search filter
  - Lightbox viewer with keyboard navigation (`←`, `→`, `Esc`), Copy URL, Open Original, and Save/Download
  - `GATED` badges and a gated count; gated entries offer **Save blurred** and hide Copy URL / Open Original

## How to Install in Chrome or Brave

1. Open your browser's extensions page:
   - **Chrome**: `chrome://extensions`
   - **Brave**: `brave://extensions`
2. Enable **Developer mode** (toggle in the top-right corner).
3. Click **Load unpacked**.
4. Select this folder:
   `C:\Users\Af3an\Documents\ChatGPT\studio\mobbin-screenshot-viewer`
5. Pin **Mobbin Screenshot Viewer** to your toolbar, open your Mobbin page, and click the extension icon.

## Tests

- `node tests/logic-test.mjs` — DOM-mock test for gate detection, blurred capture payloads, dedupe, the include-gated toggle, and tainted-canvas handling.
- `tests/harness.html` — reproduction of Mobbin's gated markup (overlay sibling with `backdrop-filter`). Serve the folder (`python -m http.server`) and open the page to check captures in a real browser.
