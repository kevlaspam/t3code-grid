# T3 Code Grid (Multi-Agent Mission Control Fork)

An unofficial personal fork based on the [T3 Code](https://github.com/pingdotgg/t3code) MIT-licensed source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

## What's different from upstream?

Everything in T3 Code (server, wire protocol, providers, worktrees, diffs, previews, remote connections, Tailscale, SSH, and pairing) is kept **100% wire-compatible with upstream `pingdotgg/t3code`**, plus a full cross-platform **Multi-Agent Mission Control Cockpit**:

### Desktop & Web (`/grid`)

- **Ultra-Compact Terminal-Style Multi-Thread Grid**:
  - Run **2, 4, 6, 8, or 9 live agent threads** side-by-side (`2×1`, `2×2`, `3×2`, `4×2`, `3×3`, or `Auto`), mixing local threads with remote Mac/Linux/Windows threads in the same grid.
  - **Auto-collapsing micro chatboxes**: in compact mode, unfocused pane composers collapse to a ~34px single-line input and expand smoothly when focused.
  - **Terminal-Only Mode (`⌘⇧C` / `Ctrl+Shift+C`)**: hide all per-pane chatboxes so 95%+ of your screen is pure live agent output, controlled entirely from the bottom **Voice & Omni Command Dock**.
  - **1-Click Inline Controls**: every pane header surfaces live `Approve` (when waiting on tool approval) and `Stop` buttons alongside drag-to-swap, double-click / `⌘⇧↩` zoom, and `Alt+1`..`Alt+9` quick focus.
- **Voice & Omni Command Dock**:
  - **Push-to-Talk**: hold `Alt+Space` (or click the Mic button).
  - **Hands-Free Mode**: toggle `⌘⇧V` (`Ctrl+Shift+V`) for continuous voice command listening.
  - **Natural Multi-Agent Routing**:
    - `"tell 1 to fix the failing test"` or `"pane 2 check auth.ts"`
    - `"panes 1 and 3 run unit tests"` or `"1, 2, 4 rebase onto main"`
    - `"tell frontend to update the header"` (fuzzy matches pane title, project, or branch)
    - `"all summarize your progress"` or `@all check git status`
    - `"approve all"`, `"approve 2"`, `"stop all"`, `"stop 3"`, `"focus 4"`, `"zoom 2"`
    - `"status"` — gives a live fleet count and optional spoken TTS briefing (`Voice TTS` toggle).
  - **Squad Target Pills**: click `ALL` or individual pane numbers (`Shift+Click` to build a custom squad), with live blue rings highlighting targeted panes.

### Native Mobile Cockpit (`apps/mobile`)

- **Grid Cockpit Screen** launched in 1 tap from the Home screen banner:
  - Adaptive 2-column (tablet / landscape) and ultra-compact card stack (portrait) showing all active agents across every connected machine.
  - Live telemetry bar (`running`, `approval`), **Approve All**, **Stop All**, and per-card 1-tap **Approve** / **Stop** + tap-to-open full thread.
  - Bottom **Native Voice + Omni Broadcast Dock** using T3's native speech engine (`useVoiceInputController`), squad target chips (`ALL`, `1..N`), auto-send toggle, and the same natural voice routing commands.

## Downloads (`latest-grid` Release)

All installers and the sideloadable Android APK are built automatically via GitHub Actions and published to the rolling **`latest-grid`** release:

- **Latest Release Page**: `https://github.com/kevlaspam/t3code-grid/releases/tag/latest-grid`
  - **Windows x64**: `.exe` installer
  - **macOS arm64**: `.dmg` disk image
  - **Linux x64**: `.AppImage`
  - **Android**: `T3-Code-Grid-android.apk` (install directly on your Android phone — package ID `com.t3tools.t3code.grid`, installs cleanly side-by-side with stock T3 Code)

## iOS TestFlight & iPhone Install

Because Apple requires your own Apple Developer Team ID and code-signing certificate for TestFlight, there are two fast paths:

### Path 1: 1-Click GitHub Actions → TestFlight (EAS)

1. Create a free Expo access token at `https://expo.dev/settings/access-tokens` and add it as repository secret **`EXPO_TOKEN`** in GitHub (**Settings → Secrets and variables → Actions**).
2. Open **Actions → Build & Submit Fork iOS TestFlight → Run workflow** and enter:
   - `bundle_id`: e.g. `com.yourname.t3code.grid`
   - `apple_team_id`: your 10-character Apple Developer Team ID
   - `asc_app_id`: your numeric App Store Connect App ID (optional, enables automatic TestFlight upload)

### Path 2: Local Mac Xcode Build (Direct to iPhone or TestFlight Archive)

```bash
cd apps/mobile
# Direct install to a plugged-in iPhone (works even with a free Personal Apple ID!):
APP_VARIANT=production T3CODE_IOS_PERSONAL_TEAM=1 \
  T3CODE_IOS_PERSONAL_TEAM_BUNDLE_ID=com.yourname.t3code.grid \
  T3CODE_APP_NAME="T3 Code Grid" T3CODE_MOBILE_UPDATES_ENABLED=0 \
  vp exec expo prebuild --clean --platform ios && open ios/*.xcworkspace

# Or paid Apple Developer account → Product → Archive → Distribute to TestFlight:
APP_VARIANT=production T3CODE_IOS_BUNDLE_ID=com.yourname.t3code.grid \
  T3CODE_IOS_TEAM_ID=YOURTEAMID T3CODE_APP_NAME="T3 Code Grid" \
  T3CODE_MOBILE_UPDATES_ENABLED=0 \
  vp exec expo prebuild --clean --platform ios && open ios/*.xcworkspace
```

## Staying live with upstream updates

- `.github/workflows/fork-sync-upstream.yml` automatically merges `pingdotgg/t3code:main` into this fork every 12 hours (and can be triggered manually anytime from the **Actions** tab).
- All fork features live in isolated folders (`apps/web/src/components/grid/`, `apps/web/src/gridStore.ts`, `apps/mobile/src/features/grid/`) with minimal touchpoints in upstream files so upstream syncs stay clean.

## Running from source (any OS)

```powershell
git clone -c core.longpaths=true https://github.com/kevlaspam/t3code-grid.git
cd t3code-grid
vp i
vp run dev          # Starts server + web UI
# or:
vp run dev:desktop  # Launches the Electron desktop app
```
