# dsh-perf-boost

[English](./README.en.md) · [中文](./README.md)

Client-side rendering optimizations for the DeepSeek Harness Desktop app (with optional host-side large-session file-cache warmup).

Settings entry: **Settings → Performance** (automatically shown in Chinese as **设置 → 性能优化** when browser language is `zh*`).

## Update details

### 0.2.6

- Fixed blank expanded tool-call cards under long-transcript rendering (removed nested `pre` rule)
- Fixed periodic upward scroll drift after loading older history (`--dpb-cis` is locked after first measurement)
- Fixed switching to a long session stopping above the latest message (tail exemption widened to 10 items and native scroll anchoring restored)
- Fixed switch knobs rendering as rounded squares (`corner-shape: round`) and aligned colors with host `--dsw-alias-*` theme variables
- Fixed FPS badge rAF loop continuing when disabled and added `dispose` cleanup
- Added Skip redundant attribute writes toggle (on by default) to reduce frequent `:has()` style recalculations
- Added automatic Chinese/English localization based on `navigator.language`
- Tightened default warmup thresholds (60s delay, up to 4 sessions over 16MB, 96MB cap) and honored `DSH_HOME`

### 0.2.5

- Improved background memory trimming pacing: starts 20 seconds after hiding when no reply is running, frees video buffers, clears resource timings, and pauses observers
- Fixed queued frame callbacks being dropped during trim and off-screen video pausing stopping permanently
- Replaced the manual trim button with a summary of freed video buffers and cleared resource entries

### 0.2.2

- Reworked long-transcript rendering to a single CSS rule covering new messages automatically
- Fixed per-message page scanning during streaming by moving to periodic idle checks

## Toggles

| Toggle | Default | Affects visuals | What it does |
| --- | --- | --- | --- |
| Long-transcript rendering | On | No | Adds a class to scroll-list containers; a CSS rule applies `content-visibility: auto` to child items. Placeholder height is measured once and locked. The last 10 items and `aria-busy="true"` items stay rendered (nested `pre` elements are no longer skipped separately). |
| Pause frames when hidden | On | No | `schedule()` returns early while hidden; a `visibilitychange` hook restores on return with a per-second watchdog fallback. |
| Reduce FPS when idle | On | No | After 20s without input, JS-driven rAF animation drops to 30fps; any input restores immediately. |
| Lazy-load media | On | No | Images get `loading=lazy` and `decoding=async` (plus `fetchpriority=low` off-screen); videos get `preload=metadata`. |
| Pause timers in background | On | No | Skips `setInterval` callbacks while hidden without destroying or resetting them; each runs once on return. |
| Pause off-screen videos | On | No | Muted videos only: pauses decoding when scrolled out of view and resumes when back. |
| Throttle session list updates | On | No | Coalesces token-only sidebar list publishes to once per second while letting visible changes through immediately. |
| Large-session warmup | On (host side) | No | 60s after startup, reads up to 4 recent sessions over 16MB (96MB total cap) into the OS file cache in chunks; read-only, skips sessions modified in the last 10 minutes. |
| Background memory trimming | On | No | 20s after hiding (when no reply is generating), detaches non-stream video sources (preserving `currentTime`), clears resource timings, and stops observers; reloads in-viewport videos on return. |
| Skip redundant attribute writes | On | No | Skips no-op `setAttribute` and `input.name`/`input.type` writes when the attribute already exists with the same value (`type` case-insensitive; first writes pass through) to reduce `:has()` style recalculations. |
| Disable background blur | Off | Yes | Global `backdrop-filter: none`; frosted overlays become solid surfaces. |
| Reduce motion | Off | Yes | Sets CSS animation and transition durations to 0.001ms. |
| FPS badge | Off | Yes | Shows `NN fps` in the bottom-right corner (stops the rAF loop when turned off). |

## Potential side effects

| Toggle | May cause |
| --- | --- |
| Long-transcript rendering | Skipped rows may appear blank briefly when scrolling fast |
| Pause frames when hidden | Animations in background tabs pause until you return |
| Reduce FPS when idle | Animations appear slower when idle; moving the pointer restores immediately |
| Lazy-load media | Images far down the page may flash blank briefly |
| Pause timers in background | Accumulated polls fire once on return |
| Pause off-screen videos | A brief black frame or re-buffer when scrolling back |
| Throttle session list updates | Sidebar token counts may lag up to 1 second |
| Large-session warmup | Brief disk activity on low-end or HDD machines |
| Background memory trimming | Videos may need to re-buffer after returning to the window |
| Skip redundant attribute writes | Disable if a component relies on duplicate same-value writes for side effects |

## Verification

- Under Long-transcript rendering, the status line reads `Active: N list(s), skipping M of K items.`
- Enabling FPS badge shows an FPS indicator in the bottom-right corner; disabling it cancels the rAF loop
- In DevTools console, `window.__dpbRaf` and `window.__dpbTimers` are `true`

Local checks:

```bash
npm test
npm run smoke
node scripts/check-index.mjs
```

## Install

```bash
pnpm add dsh-perf-boost
pnpm add github:AlLHHH/dsh-perf-boost
pnpm add file:./dsh-perf-boost
```

Add `dsh-perf-boost` to `dsh.profile.bundles` and restart the app.

## Notes

- Client config is stored in `localStorage['dsh-perf-boost:cfg']`; cross-restart metrics and the warmup toggle live under `$DSH_HOME` (defaults to `~/.dsh`) as `perf-boost-last.json` and `perf-boost-warmup.json`.
- The only external request is update checking (`POST /api/dsh-perf-boost/update-check` -> npm `latest` tag on the host).
- Large-session warmup can be turned off in settings or via `warmup: false` in plugin config.

## Compatibility

- `engines.dsh >= 0.2.0-0`, tested on `0.2.1-rc.3`
- peer `@deepseek-ai/cordis ^4.0.1`
- Uses client APIs: `window.__ModuleLoader__.load`, `slots` (`settings.section`), `sessions`, `require('react')`

## License

MIT
