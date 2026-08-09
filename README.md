# AniLoom Wails v1

A fresh migration of AniLoom to the same general desktop architecture used by SpotiFLAC: a frameless Wails host, Go backend, and React/TypeScript frontend.

## Build prerequisites

1. Go 1.23 or newer
2. Node.js 20 or newer
3. Microsoft Edge WebView2 Runtime (normally included with Windows 11)
4. Run `build.cmd`

Output: `build/bin/AniLoom.exe`

## Included in v1

- Frameless AniLoom title bar and native window commands
- CSS-composited open, close, dialog, hover, and press motion
- Dark, Pure Black, Light, and System-ready theme values
- Six accent colors with instant preview
- Roaming settings storage under `%APPDATA%/AniLoom/settings.json`
- Folder picker and MKV scanning
- Rename preview generation
- Collision checks, two-phase safe rename, and session undo
- Provider settings and independent TMDB, TVDB, OMDb, and AniDB validation
- Responsive file table and persistent visual settings

## Migration status

This is a new Wails codebase, not a wrapper around the old WPF executable. Metadata search/result loading for every provider is the next migration phase. The folder, preview, safe rename, undo, settings, window shell, themes, motion, and credential validation are implemented in this source package.


## v1.1 build fix

- Corrected the Go string expression used to put episode titles in quotation marks.
- Updated the project dependency to Wails v2.13.0 to match the current CLI.
- Removed unused strict-TypeScript icon imports.
- Made temporary rename filenames unique within the same rename operation.


## v1.2 frontend build fix

- Replaced the invalid `void || timeout` close-button expression with a normal block handler.
- Added `vite-env.d.ts` with Vite and CSS module declarations.
- Pinned React type packages to compatible React 19 versions.


## v1.3 UI restoration

- Restored the original AniLoom logo in the title bar and Windows build icon.
- Replaced the native metadata select with a branded provider picker and official-site icon endpoints.
- Restored filename preview, quote option, provider-key action, bottom rename/undo actions, and established typography.
- Rebuilt the layout with `minmax(0, 1fr)` and an independent episode-list scroll container so every episode remains reachable.
- Added visible themed scrollbars and a height-safe, independently scrollable sidebar.
- Wired Clear List and Next Episode actions, and improved preview, rename, undo, validation, and settings feedback.


## v1.4.1 frontend syntax fix

- Removed a stale `void rebuild()` fragment left after replacing the old placeholder Load Episode Titles handler.
- Corrected the extra closing brace that caused TypeScript TS1128 at the end of App.tsx.
- Keeps the v1.4 title detection, real TVmaze results, episode loading, detected seasons, standalone logo mark, bundled font, and expanded formats.


## v1.4.2 TypeScript episode-title fix

- Gives the episode lookup map explicit `Map<number, string>` types.
- Types each episode tuple as `[number, string]`.
- Types the updated row callback as `Row`.
- Uses nullish fallback for missing episode titles.


## v1.5 PowerRename-style system-font UI

- Removed the bundled 38 MB Noto CJK font collection.
- Uses installed Inter 18pt for controls/body text and Inter 24pt for headings/branding.
- Falls back to installed Segoe UI Variable and Segoe UI.
- Uses a denser PowerRename-inspired burgundy-neutral surface palette.
- Reduces title bar, sidebar, buttons, fields, table rows, labels, and footer sizing.
- Keeps bright blue for primary actions and selection states.


## v1.5.1 neutral compact UI fix

- Removes the reddish burgundy cast and uses a neutral charcoal PowerRename-style palette.
- Constrains the Season and First episode columns with `minmax(0, 1fr)`.
- Prevents horizontal sidebar overflow and hides the unnecessary horizontal scrollbar.
- Reduces controls to 31 pixels and table rows to 35 pixels.
- Reduces button padding, icon size, font size, and sidebar width.
- Keeps primary buttons blue while restoring dark secondary buttons.
