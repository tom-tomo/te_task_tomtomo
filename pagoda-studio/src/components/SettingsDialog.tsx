import { useState } from "react";
import { api, Settings } from "../api";

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
}

type Provider = Settings["ai"]["active_provider"];

export function SettingsDialog({ settings, onChange, onClose }: Props) {
  const ai = settings.ai;
  const [active, setActive] = useState<Provider>(ai.active_provider);
  const [claudeModel, setClaudeModel] = useState(ai.providers.anthropic.model);
  const [effort, setEffort] = useState(ai.providers.anthropic.effort ?? "medium");
  const [claudeKey, setClaudeKey] = useState("");
  const [oaBase, setOaBase] = useState(ai.providers.openai_compatible.base_url ?? "");
  const [oaModel, setOaModel] = useState(ai.providers.openai_compatible.model);
  const [oaKey, setOaKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const buildUpdate = () => {
    const anthropic: Record<string, string> = { model: claudeModel, effort };
    const openai_compatible: Record<string, string> = { base_url: oaBase, model: oaModel };
    if (claudeKey) anthropic.api_key = claudeKey;
    if (oaKey) openai_compatible.api_key = oaKey;
    return { active_provider: active, providers: { anthropic, openai_compatible } };
  };

  const save = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const next = await api.saveAi(buildUpdate());
      onChange(next);
      setClaudeKey("");
      setOaKey("");
      setStatus({ ok: true, text: "Tersimpan." });
    } catch (e) {
      setStatus({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setStatus(null);
    try {
      onChange(await api.saveAi(buildUpdate()));
      setClaudeKey("");
      setOaKey("");
      const r = await api.testAi(active);
      setStatus(r.ok ? { ok: true, text: `Terhubung ke ${r.model}: "${r.reply}"` } : { ok: false, text: r.error ?? "Gagal" });
    } catch (e) {
      setStatus({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const clearKey = async (provider: Provider) => {
    onChange(await api.saveAi({ providers: { [provider]: { api_key: "" } } }));
  };

  const keyNote = settings.secret_storage === "keychain" ? "Disimpan di Keychain macOS." : "Disimpan di file lokal (0600).";

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Settings · AI</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            ×
          </button>
        </header>

        <div className="provider-tabs" role="radiogroup">
          <label className={active === "anthropic" ? "active" : ""}>
            <input type="radio" checked={active === "anthropic"} onChange={() => setActive("anthropic")} />
            Claude (Anthropic)
          </label>
          <label className={active === "openai_compatible" ? "active" : ""}>
            <input
              type="radio"
              checked={active === "openai_compatible"}
              onChange={() => setActive("openai_compatible")}
            />
            Model lain (OpenAI-compatible)
          </label>
        </div>

        {active === "anthropic" ? (
          <div className="form">
            <label>
              Model
              <input list="claude-models" value={claudeModel} onChange={(e) => setClaudeModel(e.target.value)} />
              <datalist id="claude-models">
                {ai.claude_models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>
            <label>
              Effort
              <select value={effort} onChange={(e) => setEffort(e.target.value)}>
                {ai.efforts.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              API key
              <input
                type="password"
                placeholder={ai.providers.anthropic.has_key ? "•••••••• (tersimpan)" : "sk-ant-…"}
                value={claudeKey}
                onChange={(e) => setClaudeKey(e.target.value)}
              />
            </label>
            <p className="muted small">
              {keyNote} Tanpa key, aplikasi memakai ANTHROPIC_API_KEY atau login <code>ant auth login</code>.
              {ai.providers.anthropic.has_key && (
                <button className="link" onClick={() => clearKey("anthropic")}>
                  Hapus key
                </button>
              )}
            </p>
          </div>
        ) : (
          <div className="form">
            <label>
              Base URL
              <input value={oaBase} onChange={(e) => setOaBase(e.target.value)} placeholder="https://api.openai.com/v1" />
            </label>
            <label>
              Model
              <input value={oaModel} onChange={(e) => setOaModel(e.target.value)} placeholder="nama model" />
            </label>
            <label>
              API key
              <input
                type="password"
                placeholder={ai.providers.openai_compatible.has_key ? "•••••••• (tersimpan)" : "opsional untuk Ollama/LM Studio"}
                value={oaKey}
                onChange={(e) => setOaKey(e.target.value)}
              />
            </label>
            <p className="muted small">
              Untuk OpenAI, OpenRouter, Ollama (http://localhost:11434/v1), LM Studio, dll. {keyNote}
              {ai.providers.openai_compatible.has_key && (
                <button className="link" onClick={() => clearKey("openai_compatible")}>
                  Hapus key
                </button>
              )}
            </p>
          </div>
        )}

        {status && <p className={status.ok ? "ok" : "error"}>{status.text}</p>}

        <footer>
          <button onClick={test} disabled={busy}>
            {busy ? "Menghubungkan…" : "Tes koneksi"}
          </button>
          <button className="primary" onClick={save} disabled={busy}>
            Simpan
          </button>
        </footer>
      </div>
    </div>
  );
}
