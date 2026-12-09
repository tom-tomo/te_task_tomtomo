import { useEffect, useState } from "react";
import { api, Area, Settings, Workspace } from "../api";

const INFO: Record<Area, { title: string; next: string[] }> = {
  api: {
    title: "API",
    next: [
      "Semua fitur KLA6: import collection, editor request, Send, runner functional & performance (langkah 2)",
      "Collection → suite Robot Framework bergaya api-automation, dibantu AI (langkah 3)",
      "Scripting manual dan run robot dengan laporan di dalam aplikasi (langkah 3)",
    ],
  },
  web: {
    title: "Web",
    next: ["Scripting manual", "Recording web menjadi script/test case", "Prompt & dokumen/JIRA → script oleh AI"],
  },
  mobile: {
    title: "Mobile",
    next: ["Scripting manual", "Recording", "Prompt & dokumen → script bergaya android-automation oleh AI"],
  },
};

interface Props {
  area: Area;
  workspace: Workspace;
  settings: Settings;
}

/** Shared shell for API / Web / Mobile until each gets its own tooling. */
export function AreaModule({ area, workspace }: Props) {
  const suites = workspace.suites.filter((s) => s.area === area);
  const [path, setPath] = useState<string | null>(null);
  const [content, setContent] = useState<string>("");
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    setPath(suites[0]?.path ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, workspace]);

  useEffect(() => {
    if (!path) return;
    setLoadError(null);
    api
      .readFile(path)
      .then((f) => setContent(f.content))
      .catch((e) => setLoadError((e as Error).message));
  }, [path]);

  const info = INFO[area];

  return (
    <div className="split">
      <aside className="sidebar">
        <h2>{info.title}</h2>
        <h4 className="section-label">Suite</h4>
        {suites.length === 0 ? (
          <p className="muted small">Belum ada suite {info.title} di workspace ini.</p>
        ) : (
          <ul className="nav-list">
            {suites.map((s) => (
              <li key={s.path}>
                <button className={path === s.path ? "active" : ""} onClick={() => setPath(s.path)} title={s.path}>
                  {s.name} <span className="count">{s.tests.length}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className="main-pane">
        <div className="roadmap">
          <strong>Segera hadir di modul {info.title}</strong>
          <ul>
            {info.next.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
        {path && (
          <div className="editor">
            <div className="editor-head mono">{path}</div>
            {loadError ? <p className="error">{loadError}</p> : <pre className="code">{content}</pre>}
          </div>
        )}
      </section>
    </div>
  );
}
