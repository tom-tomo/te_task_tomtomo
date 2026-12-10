# Pagoda Studio

Desktop test-automation studio on the Robot Framework engine. Four modules, switched
from the title bar like Claude's Chat / Code toggle (shortcut ⌘1–⌘4):

| Module | Status |
|--------|--------|
| Test Cases | Lists every test case in the workspace (API, Web, Mobile) with ID, tags and suite |
| API | **Requests & Performance**: all of KLA6 (import Postman/OpenAPI/Insomnia/HAR/cURL, request editor, Send, functional + performance runner with k6, reports, compare, export). **Automation (Robot)**: the workspace's API suites. Next: collection → Robot suite with AI |
| Web | Shows Web suites. Next: scripting, recording, AI generation |
| Mobile | Shows Mobile suites. Next: scripting, recording, AI generation |

AI settings (⌘,): Claude by default (model, effort, API key in the macOS Keychain) or any
OpenAI-compatible provider (OpenAI, OpenRouter, Ollama, LM Studio, ...).

## Architecture

```
Tauri 2 shell (Rust, native window)  ──spawns──▶  Python backend (Flask, 127.0.0.1:<random port>, token)
        │                                              ├─ Robot Framework 7.4 (parse + later run suites)
        └─ UI: React + TypeScript (Vite)  ──HTTP──▶    ├─ AI providers (anthropic SDK, OpenAI-compatible)
                 └─ iframe ─────────────────────▶      ├─ KLA6 (vendor/k6studio) on a 2nd local port, runs k6
                                                       └─ settings + secrets (Keychain via keyring)
```

The backend stops when the app quits (it watches its stdin). Tauri builds the same code for
macOS, Windows and Linux, so other platforms only need a different build target.

## KLA6 inside the API module

KLA6 is copied unchanged into `backend/vendor/k6studio` and served on its own local port. In
the app it gets the Pagoda skin (`backend/pagoda_backend/embed/`), and its downloads and "open in
browser" actions go through the native save dialog and the system browser. Its data lives in the
app data folder under `kla6/`. Performance tests need k6: `brew install k6`.

To pull in a newer KLA6: `./scripts/sync-kla6.sh /path/to/kla6`.

## Run (development)

```bash
./scripts/setup.sh      # once, and again after pulling changes: backend/.venv + npm install
brew install k6         # for Send and the runner in the API module
npm run app:dev         # opens the app window
```

Then *Buka folder…* and choose a Robot Framework project, for example this repository's root.

Browser-only UI work: `backend/.venv/bin/python -m pagoda_backend --port 5700` and `npm run dev`,
then open http://localhost:1420.

## Build a macOS app

```bash
npm run app:build       # src-tauri/target/release/bundle/macos/Pagoda Studio.app and .dmg
```

The built app uses `backend/.venv` from this folder (or `$PAGODA_PYTHON`), which is fine for
personal use. Bundling Python itself (PyInstaller sidecar) is planned before sharing the app.

## Tests

```bash
cd backend && .venv/bin/python -m pytest -q
```
