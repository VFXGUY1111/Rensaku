# Contributing to AniLoom

Thank you for helping improve AniLoom.

## Before contributing

- Search existing issues and pull requests.
- Use the bug report or feature request form for proposed work.
- Do not publish security vulnerabilities. Follow [SECURITY.md](SECURITY.md).
- Never commit API keys, passwords, tokens, local settings, exported diagnostics, private media paths, generated builds, or temporary files.

## Development setup

Requirements:

- Go 1.23 or newer;
- Node.js 20 or newer;
- Wails v2;
- Microsoft Edge WebView2 Runtime.

```powershell
npm install --prefix frontend
wails doctor
wails dev
```

## Implementation guidelines

- Keep changes focused and maintain the existing Go backend and React component separation.
- Prefer small components, utilities, and reusable logic over enlarging `App.tsx`.
- Preserve safe rename behavior, rollback, Undo, credential handling, and diagnostic privacy.
- Use Tailwind utilities for component-local presentation and existing global style modules for shared tokens and desktop-wide behavior.
- Add or update focused tests for reusable logic.

## Validation

Run the checks relevant to the changed area:

```powershell
git diff --check
npm run format:check --prefix frontend
npm run build --prefix frontend
go test ./...
go vet ./...
```

Also test affected desktop workflows with `wails dev`.

## Pull requests

- Create a branch from `main`.
- Explain what changed and why.
- List validation performed.
- Include screenshots for visual changes.
- Keep generated Wails bindings and dependency metadata unchanged unless the source change requires regeneration.
- Confirm that no important data exists only in temporary storage.

By contributing, contributors agree that submitted work is licensed under the repository's MIT License.
