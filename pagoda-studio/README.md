# Pagoda Studio

Desktop test-automation studio on the Robot Framework engine. Four modules, switched
from the title bar like Claude's Chat / Code toggle (shortcut ⌘1–⌘4):

| Module | Status |
|--------|--------|
| Test Cases | Lists every test case in the workspace (API, Web, Mobile) with ID, tags and suite |
| API | Shows API suites. Next: all KLA6 features, collection → Robot suite with AI |
| Web | Shows Web suites. Next: scripting, recording, AI generation |
| Mobile | Shows Mobile suites. Next: scripting, recording, AI generation |

AI settings (⌘,): Claude by default (model, effort, API key in the macOS Keychain) or any
OpenAI-compatible provider (OpenAI, OpenRouter, Ollama, LM Studio, ...).

## Architecture

```
Tauri 2 shell (Rust, native window)  ──spawns──▶  Python backend (Flask, 127.0.0.1:<random port>, token)
        │                                              ├─ Robot Framework 7.4 (parse + later run suites)
        └─ UI: React + TypeScript (Vite)  ──HTTP──▶    ├─ AI providers (anthropic SDK, OpenAI-compatible)
                                                       └─ settings + secrets (Keychain via keyring)
```

The backend stops when the app quits (it watches its stdin). Tauri builds the same code for
macOS, Windows and Linux, so other platforms only need a different build target.

## Run (development)

```bash
./scripts/setup.sh      # once: backend/.venv + npm install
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
