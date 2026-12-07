# T3 Code Grid (Unofficial Live Fork)

An unofficial personal fork based on the [T3 Code](https://github.com/pingdotgg/t3code) MIT-licensed source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

## What's different from upstream?

Everything in T3 Code — server, wire protocol, providers, worktrees, diffs, previews, mobile/remote connections, Tailscale, SSH, and pairing — is kept **100% identical to upstream `pingdotgg/t3code`**, plus one isolated feature:

- **Terminal-style Multi-Thread Grid (`/grid`)**:
  - Opens a full-bleed, sidebar-free grid of **2, 4, 6, 8, or 9 live threads** running side-by-side (`2×1`, `2×2`, `3×2`, `4×2`, `3×3`, or `Auto`).
  - Adaptive across every screen size (ultrawide multi-column, desktop 2×2 / 3×2, laptop auto-wrapping columns, mobile/narrow tmux-style pane tab switcher).
  - Real embedded T3 Code threads inside every pane: live streaming, tool approvals, questions, model switching, composer, and cross-device threads (mix local Windows threads with remote Mac/Linux threads in one grid).
  - Drag pane headers to swap slots, double-click or press `⌘⇧↵` (`Ctrl+Shift+Enter`) to zoom/unzoom any pane without losing state, jump between panes with `Alt+1`..`Alt+9`, and toggle Grid mode anywhere with `⌘⇧G` (`Ctrl+Shift+G`), the sidebar grid icon, or `⌘K → Open thread grid`.

## Staying live with upstream updates

- `.github/workflows/fork-sync-upstream.yml` automatically merges `pingdotgg/t3code:main` into this fork every 12 hours (and can be triggered manually anytime from the **Actions** tab).
- Because the grid lives in its own isolated files (`apps/web/src/components/grid/`, `apps/web/src/gridStore.ts`, `apps/web/src/routes/_chat.grid.tsx`) with minimal touchpoints in upstream files, upstream merges stay clean and conflict-free.

## Running on Windows, macOS, or Linux

### Option A: Download pre-built installer (easiest on Windows)

1. Open the **Releases** tab on this fork (`latest-grid`), or run **Actions → Build Fork Desktop Installers** manually.
2. Download and run the Windows `.exe` installer (or macOS `.dmg` / Linux `.AppImage`).

### Option B: Run directly from source (any OS, including Windows)

Install [Vite+](https://vite.plus):

```powershell
# Windows (PowerShell)
irm https://vite.plus/ps1 | iex

# macOS / Linux
curl -fsSL https://vite.plus | bash
```

Clone and run:

```powershell
git clone -c core.longpaths=true https://github.com/kevlaspam/t3code-grid.git
cd t3code-grid
vp i
vp run dev          # Starts server + web UI (open the printed pairing URL)
# or:
vp run dev:desktop  # Launches the full Electron desktop app
```

## Connecting other devices running normal T3 Code

Because the server and wire protocol are untouched:

- Run this fork on your Windows PC and connect your phone (official T3 Code mobile app) or Mac/Linux (normal T3 Code desktop / browser) using **Settings → Access / Pairing** (LAN, QR code, Tailscale, or SSH).
- Or connect this fork directly to any other machine running normal T3 Code — threads from all connected machines show up together and can run side-by-side inside the same grid!
