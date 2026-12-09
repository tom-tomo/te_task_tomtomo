import type { Health } from "../api";

interface Props {
  recent: string[];
  onOpen: (path?: string) => void;
  health: Health;
}

export function Welcome({ recent, onOpen, health }: Props) {
  return (
    <div className="welcome">
      <h1>Selamat datang di Pagoda Studio</h1>
      <p className="muted">
        Buka folder proyek Robot Framework (misalnya repo automation Anda) untuk mulai. Engine Robot Framework{" "}
        {health.robotframework} sudah siap.
      </p>
      <button className="primary" onClick={() => onOpen()}>
        Buka folder…
      </button>
      {recent.length > 0 && (
        <div className="recent">
          <h3>Terakhir dibuka</h3>
          <ul>
            {recent.map((p) => (
              <li key={p}>
                <button className="link" onClick={() => onOpen(p)}>
                  {p}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
