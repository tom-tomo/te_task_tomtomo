// Client for the Python backend (sidecar).
// Inside the Tauri app the shell tells us the port and token; in a plain
// browser (`npm run dev` + `python -m pagoda_backend`) we use port 5700.

export type Area = "api" | "web" | "mobile";

export interface TestCaseInfo {
  id: string | null;
  name: string;
  tags: string[];
  documentation: string;
  line: number;
}

export interface SuiteInfo {
  path: string;
  name: string;
  area: Area | null;
  documentation: string;
  tags: string[];
  tests: TestCaseInfo[];
}

export interface Workspace {
  root: string;
  name: string;
  suites: SuiteInfo[];
  counts: Record<Area | "other", number>;
  errors: { path: string; error: string }[];
}

export interface ProviderSettings {
  model: string;
  effort?: string;
  base_url?: string;
  label?: string;
  has_key: boolean;
}

export interface Settings {
  workspace: string | null;
  recent_workspaces: string[];
  secret_storage: "keychain" | "file";
  ai: {
    active_provider: "anthropic" | "openai_compatible";
    providers: { anthropic: ProviderSettings; openai_compatible: ProviderSettings };
    claude_models: string[];
    efforts: string[];
  };
}

export interface Health {
  status: string;
  version: string;
  python: string;
  robotframework: string;
  platform: string;
}

export interface Kla6Info {
  available: boolean;
  url?: string;
  version?: string;
  k6?: string | null;
  k6_path?: string | null;
}

interface BackendInfo {
  url: string;
  token: string;
}

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

let backend: Promise<BackendInfo> | null = null;

function getBackend(): Promise<BackendInfo> {
  if (!backend) {
    backend = (async () => {
      if (isTauri()) {
        const { invoke } = await import("@tauri-apps/api/core");
        return invoke<BackendInfo>("backend_info");
      }
      const url = (import.meta.env.VITE_BACKEND_URL as string | undefined) ?? "http://127.0.0.1:5700";
      return { url, token: (import.meta.env.VITE_BACKEND_TOKEN as string | undefined) ?? "" };
    })();
    backend.catch(() => (backend = null));
  }
  return backend;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { url, token } = await getBackend();
  const res = await fetch(url + path, {
    method,
    headers: { "Content-Type": "application/json", "X-Pagoda-Token": token },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

/** Wait until the backend answers; it needs a moment to start. */
export async function waitForBackend(timeoutMs = 20000): Promise<Health> {
  const start = Date.now();
  let lastError: unknown;
  while (Date.now() - start < timeoutMs) {
    try {
      return await call<Health>("GET", "/api/health");
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Backend did not start");
}

export const api = {
  health: () => call<Health>("GET", "/api/health"),
  workspace: () => call<{ workspace: Workspace | null; missing?: string }>("GET", "/api/workspace"),
  openWorkspace: (path: string) => call<{ workspace: Workspace }>("POST", "/api/workspace", { path }),
  readFile: (path: string) =>
    call<{ path: string; content: string }>("GET", `/api/workspace/file?path=${encodeURIComponent(path)}`),
  settings: () => call<Settings>("GET", "/api/settings"),
  saveAi: (update: unknown) => call<Settings>("PUT", "/api/settings/ai", update),
  kla6: () => call<Kla6Info>("GET", "/api/kla6"),
  saveFile: (path: string, content: string) => call<{ saved: string }>("POST", "/api/files/save", { path, content }),
  testAi: (provider?: string) =>
    call<{ ok: boolean; error?: string; reply?: string; model?: string }>("POST", "/api/ai/test", { provider }),
};

/** Folder picker: native dialog in the app, a prompt in the browser. */
export async function pickFolder(): Promise<string | null> {
  if (isTauri()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const result = await open({ directory: true, multiple: false, title: "Open Robot Framework workspace" });
    return typeof result === "string" ? result : null;
  }
  return window.prompt("Path to a Robot Framework project folder");
}

/** Open a URL in the system browser (app) or a new tab (browser). */
export async function openExternal(url: string) {
  if (isTauri()) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener");
  }
}

/** Save text to a file the user picks (native dialog in the app, browser download otherwise). */
export async function saveTextFile(filename: string, content: string, mime = "text/plain"): Promise<string | null> {
  if (isTauri()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const path = await save({ defaultPath: filename });
    if (!path) return null;
    await api.saveFile(path, content);
    return path;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return filename;
}
