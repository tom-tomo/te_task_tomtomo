import { useEffect, useRef, useState } from "react";
import { api, Kla6Info, openExternal, saveTextFile, Settings, Workspace } from "../api";
import { AreaModule } from "./AreaModule";

type View = "requests" | "robot";

interface Props {
  workspace: Workspace | null;
  settings: Settings;
  onOpenFolder: () => void;
}

/**
 * API module: KLA6 (collections, Send, functional & performance runner, reports)
 * plus the Robot Framework API suites of the workspace.
 * Kept mounted while other modules are shown so open tabs and running tests survive.
 */
export function ApiModule({ workspace, settings, onOpenFolder }: Props) {
  const [view, setView] = useState<View>("requests");
  const [info, setInfo] = useState<Kla6Info | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let tries = 0;
    const load = () =>
      api.kla6().then((i) => {
        setInfo(i);
        if (!i.available && tries++ < 10) setTimeout(load, 500);
      });
    load().catch(() => setInfo({ available: false }));
  }, []);

  // Downloads and new windows requested by KLA6 (see backend/pagoda_backend/embed/embed.js).
  useEffect(() => {
    if (!info?.url) return;
    const origin = new URL(info.url).origin;
    const onMessage = async (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== frame.current?.contentWindow || e.data?.source !== "kla6") return;
      try {
        if (e.data.type === "open" && /^https?:/.test(e.data.url)) {
          await openExternal(e.data.url);
        } else if (e.data.type === "download") {
          const saved = await saveTextFile(e.data.filename, e.data.content, e.data.mime);
          if (saved) setNotice(`Tersimpan: ${saved}`);
        }
      } catch (err) {
        setNotice(`Gagal: ${(err as Error).message}`);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [info?.url]);

  return (
    <div className="api-module">
      <div className="subbar">
        <nav className="subtabs" role="tablist">
          <button role="tab" aria-selected={view === "requests"} className={view === "requests" ? "active" : ""} onClick={() => setView("requests")}>
            Requests &amp; Performance
          </button>
          <button role="tab" aria-selected={view === "robot"} className={view === "robot" ? "active" : ""} onClick={() => setView("robot")}>
            Automation (Robot)
          </button>
        </nav>
        {info?.available && (
          <span className="muted small">
            KLA6 {info.version} · {info.k6 ? info.k6.split(" ").slice(0, 2).join(" ") : "k6 belum terpasang"}
          </span>
        )}
      </div>
      {notice && (
        <div className="banner" role="status">
          {notice}
          <button className="link" onClick={() => setNotice(null)}>Tutup</button>
        </div>
      )}
      {info?.available && !info.k6 && view === "requests" && (
        <div className="banner warn">
          k6 belum ditemukan, jadi Send dan runner belum bisa jalan. Pasang dengan <code>brew install k6</code>, lalu buka ulang Pagoda Studio.
        </div>
      )}

      <div className="api-body" hidden={view !== "requests"}>
        {info?.url ? (
          <iframe ref={frame} className="kla6-frame" src={`${info.url}/?embed=pagoda`} title="API requests and performance" />
        ) : info && !info.available ? (
          <p className="empty error">Modul API (KLA6) tidak bisa dijalankan. Cek log backend.</p>
        ) : (
          <div className="boot">
            <div className="spinner" />
          </div>
        )}
      </div>
      <div className="api-body" hidden={view !== "robot"}>
        {workspace ? (
          <AreaModule area="api" workspace={workspace} settings={settings} />
        ) : (
          <div className="empty">
            <p className="muted">Buka folder proyek Robot Framework untuk melihat suite API.</p>
            <button className="primary" onClick={onOpenFolder}>Buka folder…</button>
          </div>
        )}
      </div>
    </div>
  );
}
