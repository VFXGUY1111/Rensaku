<div align="center">
  <img src="build/appicon.png" alt="Rensaku logo" width="112" height="112" />

# Rensaku

**Match, rename, and organize anime and TV episodes safely.**

[![Version](https://img.shields.io/badge/version-1.6.0-46bff2?style=flat-square)](#)
[![Wails](https://img.shields.io/badge/Wails-v2-DF0000?style=flat-square&logo=wails&logoColor=white)](https://wails.io/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=111827)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Platform](https://img.shields.io/badge/platform-Windows-0078D4?style=flat-square&logo=windows&logoColor=white)](#)

Built with **Go**, **Wails**, **React**, **TypeScript**, **Tailwind CSS**, and **Radix UI**.
</div>

---

## Overview

Rensaku provides a focused desktop workflow for scanning anime video folders, matching episode metadata, previewing filename changes, and applying safe rename operations.

Rensaku is an independent open-source project and is not affiliated with or endorsed by any metadata provider.

The application uses a frameless Wails window with a Go backend and a React/TypeScript frontend. The current interface includes modular components, Tailwind CSS utilities, a theme-aware global design system, accessible Radix UI primitives, configurable metadata providers, and persistent user settings.

## Highlights

- Scan folders for supported anime video files
- Build a rename preview before changing files
- Detect filename collisions before execution
- Choose Stop, Skip, or Numeric suffix behavior for filename conflicts
- Apply two-phase safe rename operations with rollback
- Undo the latest rename session, including after minimizing or switching apps
- Load episode titles and season information from metadata providers
- Search and select metadata results
- Configure provider credentials independently
- Customize filename formatting and episode numbering
- Use Dark, Pure Black, Light, or System appearance modes
- Choose from 18 accent colors with immediate preview
- Select an installed application font or add a local font
- Resize the sidebar and filename-table columns
- Use keyboard-accessible dialogs, checkboxes, switches, tabs, tooltips, and Select menus
- Persist application and provider settings under `%APPDATA%\Rensaku\settings.json`
- Protect remembered AniDB session passwords with Windows DPAPI
- Reset, export, and restore non-secret settings
- Record sanitized, session-only failed-operation diagnostics for support

## Metadata providers

Rensaku includes a provider-oriented metadata architecture with support for provider selection, status reporting, credential validation, search, and episode-title loading.

Current integrations include providers such as:

- TMDB
- TVDB
- TVmaze
- OMDb
- AniDB
- MyAnimeList

Some providers work without credentials, while others require an API key or provider-specific configuration in **Settings**.

## User interface

### Appearance

Rensaku includes four appearance modes:

- **System**: follows the current Windows color preference
- **Dark**: neutral charcoal interface
- **Pure Black**: true-black application surfaces
- **Light**: light neutral interface

The selected accent color is applied consistently to primary actions, focus rings, switches, checkmarks, and selection states. Light and System-light modes use dedicated accent values to maintain readable contrast.

### Settings

The Settings interface is divided into focused tabs for:

- General appearance and behavior
- Filename naming rules
- Metadata provider configuration

Settings are saved outside the repository and restored when Rensaku starts. The About tab provides Reset, Backup/Restore, Open Config Folder, and session-only Debug Logs. Diagnostic reports remain local until the user explicitly copies or exports them.

### Fonts

Rensaku uses installed system fonts and supports a configurable application font stack. The **Add Font** dialog can add a local font for use in the interface without bundling a large font collection with the application.

## Technology stack

### Desktop and backend

- Go 1.23 or newer
- Wails v2
- Native Windows WebView2 host
- Go-based folder scanning, file operations, settings storage, provider access, and window commands

### Frontend

- React 19
- TypeScript
- Vite
- Tailwind CSS v4
- Radix UI primitives
- Lucide icons

Tailwind Preflight is intentionally omitted. This allows Rensaku to use Tailwind utilities in migrated components without applying a global browser reset to the desktop interface.

## Project structure

```text
Rensaku/
├── app.go
├── main.go
├── build.cmd
├── wails.json
├── build/
│   └── appicon.png
└── frontend/
    ├── package.json
    └── src/
        ├── App.tsx
        ├── main.tsx
        ├── tailwind.css
        ├── styles.css
        ├── components/
        │   ├── settings/
        │   └── ...
        ├── styles/
        │   ├── foundation.css
        │   ├── themes.css
        │   ├── controls.css
        │   ├── polished-select.css
        │   ├── accents.css
        │   └── behaviors.css
        ├── types/
        └── wailsjs/
```

### CSS organization

`frontend/src/styles.css` is an import-only coordinator. Permanent global CSS is separated by responsibility:

- `foundation.css`: document sizing, root defaults, application motion, and shared foundations
- `themes.css`: theme tokens, System mode, application font stack, and scrollbars
- `controls.css`: native button, input, select, and textarea defaults and states
- `polished-select.css`: Radix Select presentation, menu behavior, tooltips, and Select animation
- `accents.css`: default, Light, and System-light accent matrices
- `behaviors.css`: global sidebar and table-column resize states

Component layout and local presentation are implemented primarily with Tailwind utility classes in TSX files.

## Prerequisites

Install the following before building Rensaku:

1. [Go](https://go.dev/dl/) 1.23 or newer
2. [Node.js](https://nodejs.org/) 20 or newer
3. [Wails CLI](https://wails.io/docs/gettingstarted/installation)
4. Microsoft Edge WebView2 Runtime, normally included with Windows 11

Install the Wails CLI if needed:

```powershell
go install github.com/wailsapp/wails/v2/cmd/wails@latest
```

Check the development environment:

```powershell
wails doctor
```

## Development

Clone the repository and enter the project directory:

```powershell
git clone https://github.com/VFXGUY1111/Rensaku.git
cd Rensaku
```

Install frontend dependencies:

```powershell
npm install --prefix frontend
```

Start the Wails development environment:

```powershell
wails dev
```

The Wails development command starts the Vite frontend watcher and the Go desktop host.

## Build

### Recommended Windows build

Run the repository build script:

```powershell
.\build.cmd
```

The Windows executable is written to:

```text
build/bin/Rensaku.exe
```

### Frontend-only validation

Run TypeScript checks and create a production frontend bundle:

```powershell
npm run build --prefix frontend
```

### Direct Wails build

```powershell
wails build
```

### Windows release artifacts

A reproducible Windows release build requires PowerShell 7, NSIS, Go, Node.js, and Wails CLI v2.13.0:

```powershell
.\release.cmd
```

The release workflow pins `goversioninfo` v1.7.0, renders the Wails manifest template before embedding it, validates Windows VERSIONINFO, launches the portable candidate, creates the machine-wide NSIS installer, and writes SHA-256 checksums under `build/bin`.

Generated release assets:

```text
build/bin/Rensaku.exe
build/bin/Rensaku-1.6.0-Setup.exe
build/bin/Rensaku-1.6.0-SHA256SUMS.txt
```

## Frontend scripts

Run these commands from the `frontend` directory, or use `--prefix frontend` from the repository root.

```powershell
npm run dev
npm run build
npm run preview
```

- `dev`: starts the Vite development server
- `build`: runs TypeScript and creates the production Vite bundle
- `preview`: serves the production frontend bundle locally

## Safe rename workflow

Rensaku is designed to make potentially destructive file operations reviewable:

1. Select a folder containing episode files.
2. Scan the folder and review detected files.
3. Select a metadata provider and load matching information.
4. Adjust season, episode numbering, and naming options.
5. Review the generated filename preview.
6. Resolve any reported collisions or invalid names.
7. Confirm the rename operation.
8. Use session undo if the latest rename needs to be reverted.

Always keep a backup of important media libraries before performing large rename operations.

## Configuration

Rensaku stores roaming settings at:

```text
%APPDATA%\Rensaku\settings.json
```

The settings file can include visual preferences, naming options, provider selection, and provider credentials. Do not commit personal API keys or local settings files to the repository.

## Architecture notes

- The Go backend owns filesystem access, safe rename operations, settings persistence, provider requests, and desktop window commands.
- The React frontend owns presentation, editing workflows, previews, dialogs, and user interaction.
- Wails-generated bindings under `frontend/src/wailsjs` connect TypeScript to exported Go methods.
- Radix UI provides accessible interaction primitives for Select menus, dialogs, tabs, switches, checkboxes, scroll areas, and tooltips.
- Tailwind utilities are used for component-level styling, while theme tokens and desktop-wide behavior remain in modular global CSS.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Use the GitHub issue forms for bug reports and feature requests, and follow [SECURITY.md](SECURITY.md) for security vulnerabilities.

Recommended validation:

```powershell
git diff --check
npm run format:check --prefix frontend
npm run build --prefix frontend
go test ./...
```

When a failure is difficult to reproduce, export Rensaku's sanitized Debug Log and attach it to the bug report. Review the report before sharing it.

## Version

Current application version: **1.6.0**

The version is configured in `wails.json` under `info.productVersion`.

## License

Rensaku is available under the [MIT License](LICENSE).

Copyright (c) 2026 VFXGuy Labs.
