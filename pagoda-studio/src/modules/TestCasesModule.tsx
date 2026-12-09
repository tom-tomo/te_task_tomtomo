import { useMemo, useState } from "react";
import type { Area, SuiteInfo, Workspace } from "../api";

const AREA_ORDER: Record<Area | "other", number> = { api: 0, web: 1, mobile: 2, other: 3 };
const AREA_LABEL: Record<Area | "other", string> = { api: "API", web: "Web", mobile: "Mobile", other: "Lainnya" };

interface Props {
  workspace: Workspace;
  onReload: () => void;
}

interface Row {
  suite: SuiteInfo;
  id: string | null;
  name: string;
  tags: string[];
  documentation: string;
}

/** Every test case in the workspace in one table, across API, Web and Mobile. */
export function TestCasesModule({ workspace, onReload }: Props) {
  const [area, setArea] = useState<Area | "all" | "other">("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Row | null>(null);

  const rows = useMemo<Row[]>(
    () =>
      workspace.suites.flatMap((suite) =>
        suite.tests.map((t) => ({ suite, id: t.id, name: t.name, tags: t.tags, documentation: t.documentation })),
      ).sort((a, b) => AREA_ORDER[a.suite.area ?? "other"] - AREA_ORDER[b.suite.area ?? "other"] || (a.id ?? a.name).localeCompare(b.id ?? b.name)),
    [workspace],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (area !== "all" && (r.suite.area ?? "other") !== area) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.suite.path.toLowerCase().includes(q) ||
        r.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [rows, area, query]);

  const total = rows.length;

  return (
    <div className="split">
      <aside className="sidebar">
        <h2>Test Cases</h2>
        <ul className="nav-list">
          <li>
            <button className={area === "all" ? "active" : ""} onClick={() => setArea("all")}>
              Semua <span className="count">{total}</span>
            </button>
          </li>
          {(["api", "web", "mobile", "other"] as const).map((a) =>
            a === "other" && workspace.counts.other === 0 ? null : (
              <li key={a}>
                <button className={area === a ? "active" : ""} onClick={() => setArea(a)}>
                  {AREA_LABEL[a]} <span className="count">{workspace.counts[a]}</span>
                </button>
              </li>
            ),
          )}
        </ul>
        <button className="link small" onClick={onReload}>
          Muat ulang dari disk
        </button>
        {workspace.errors.length > 0 && (
          <p className="error small">{workspace.errors.length} file .robot gagal dibaca.</p>
        )}
      </aside>

      <section className="main-pane">
        <div className="toolbar">
          <input
            className="search"
            placeholder="Cari nama, tag, atau file…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="muted">{filtered.length} test case</span>
        </div>
        <div className="table-wrap">
          <table className="tc-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Nama</th>
                <th>Area</th>
                <th>Tag</th>
                <th>Suite</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr
                  key={r.suite.path + r.name}
                  className={selected === r ? "selected" : ""}
                  onClick={() => setSelected(r)}
                >
                  <td className="mono">{r.id ?? "—"}</td>
                  <td>{r.id ? r.name.slice(r.id.length).trim() : r.name}</td>
                  <td>
                    <span className={`pill area-${r.suite.area ?? "other"}`}>{AREA_LABEL[r.suite.area ?? "other"]}</span>
                  </td>
                  <td>
                    {r.tags
                      .filter((t) => t !== r.id)
                      .map((t) => (
                        <span key={t} className="tag">
                          {t}
                        </span>
                      ))}
                  </td>
                  <td className="mono muted">{r.suite.path}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && <p className="empty muted">Tidak ada test case yang cocok.</p>}
        </div>
      </section>

      {selected && (
        <aside className="detail">
          <button className="icon-btn close" onClick={() => setSelected(null)} aria-label="Tutup">
            ×
          </button>
          <p className="mono muted">{selected.id}</p>
          <h3>{selected.id ? selected.name.slice(selected.id.length).trim() : selected.name}</h3>
          {selected.documentation && <p>{selected.documentation}</p>}
          <dl>
            <dt>Suite</dt>
            <dd className="mono">{selected.suite.path}</dd>
            <dt>Fitur</dt>
            <dd>{selected.suite.documentation || "—"}</dd>
            <dt>Tag</dt>
            <dd>{[...selected.suite.tags, ...selected.tags].join(", ")}</dd>
          </dl>
          <p className="muted small">Status run, riwayat, dan perbandingan antar area datang di langkah 4.</p>
        </aside>
      )}
    </div>
  );
}
