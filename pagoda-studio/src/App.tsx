import { useCallback, useEffect, useState } from "react";
import { api, Health, pickFolder, Settings, waitForBackend, Workspace } from "./api";
import { ModuleSwitch, MODULES, ModuleId } from "./components/ModuleSwitch";
import { SettingsDialog } from "./components/SettingsDialog";
import { Welcome } from "./components/Welcome";
import { TestCasesModule } from "./modules/TestCasesModule";
import { AreaModule } from "./modules/AreaModule";
import { ApiModule } from "./modules/ApiModule";

export default function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [active, setActive] = useState<ModuleId>("tests");
  const [showSettings, setShowSettings] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    waitForBackend()
      .then(async (h) => {
        setHealth(h);
        const [ws, st] = await Promise.all([api.workspace(), api.settings()]);
        setWorkspace(ws.workspace);
        setSettings(st);
      })
      .catch((e) => setBootError(String(e.message ?? e)));
  }, []);

  // Cmd/Ctrl+1..4 switches modules, Cmd/Ctrl+, opens settings (macOS convention).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < MODULES.length) {
        e.preventDefault();
        setActive(MODULES[idx].id);
      } else if (e.key === ",") {
        e.preventDefault();
        setShowSettings(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const openFolder = useCallback(async (path?: string) => {
    setError(null);
    const chosen = path ?? (await pickFolder());
    if (!chosen) return;
    try {
      const { workspace } = await api.openWorkspace(chosen);
      setWorkspace(workspace);
      setSettings(await api.settings());
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const reload = useCallback(() => {
    if (workspace) openFolder(workspace.root);
  }, [workspace, openFolder]);

  if (bootError) {
    return (
      <div className="boot">
        <h1>Pagoda Studio</h1>
        <p className="error">Backend tidak bisa dijalankan: {bootError}</p>
        <p className="muted">Pastikan Python 3.10+ dan dependensi backend sudah terpasang (lihat README).</p>
      </div>
    );
  }
  if (!health || !settings) {
    return (
      <div className="boot">
        <div className="spinner" />
        <p className="muted">Menyiapkan engine Robot Framework…</p>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="titlebar" data-tauri-drag-region>
        <div className="titlebar-left" data-tauri-drag-region>
          <span className="brand">Pagoda Studio</span>
          {workspace && (
            <button className="ws-chip" onClick={() => openFolder()} title={workspace.root}>
              {workspace.name}
            </button>
          )}
        </div>
        <ModuleSwitch active={active} onChange={setActive} counts={workspace?.counts} />
        <div className="titlebar-right">
          <button className="icon-btn" onClick={() => setShowSettings(true)} title="Settings (⌘,)" aria-label="Settings">
            ⚙︎
          </button>
        </div>
      </header>

      {error && (
        <div className="banner error" role="alert">
          {error}
          <button className="link" onClick={() => setError(null)}>Tutup</button>
        </div>
      )}

      <main className="content">
        {/* API stays mounted so KLA6 tabs and running tests survive module switches */}
        <div className="module-host" hidden={active !== "api"}>
          <ApiModule workspace={workspace} settings={settings} onOpenFolder={() => openFolder()} />
        </div>
        {active !== "api" &&
          (!workspace ? (
            <Welcome recent={settings.recent_workspaces} onOpen={openFolder} health={health} />
          ) : active === "tests" ? (
            <TestCasesModule workspace={workspace} onReload={reload} />
          ) : (
            <AreaModule area={active} workspace={workspace} settings={settings} />
          ))}
      </main>

      <footer className="statusbar">
        <span>Robot Framework {health.robotframework}</span>
        <span>Python {health.python}</span>
        <span>
          AI: {settings.ai.active_provider === "anthropic" ? "Claude" : "OpenAI-compatible"} ·{" "}
          {settings.ai.providers[settings.ai.active_provider].model || "model belum diatur"}
        </span>
      </footer>

      {showSettings && (
        <SettingsDialog settings={settings} onChange={setSettings} onClose={() => setShowSettings(false)} />
      )}
    </div>
  );
}
