import type { Area } from "../api";

export type ModuleId = "tests" | Area;

export const MODULES: { id: ModuleId; label: string }[] = [
  { id: "tests", label: "Test Cases" },
  { id: "api", label: "API" },
  { id: "web", label: "Web" },
  { id: "mobile", label: "Mobile" },
];

interface Props {
  active: ModuleId;
  onChange: (id: ModuleId) => void;
  counts?: Record<string, number>;
}

/** Segmented switch between the four big features, like Claude's Chat / Code toggle. */
export function ModuleSwitch({ active, onChange }: Props) {
  return (
    <nav className="module-switch" role="tablist" aria-label="Modules">
      {MODULES.map((m, i) => (
        <button
          key={m.id}
          role="tab"
          aria-selected={active === m.id}
          className={active === m.id ? "active" : ""}
          onClick={() => onChange(m.id)}
          title={`${m.label} (⌘${i + 1})`}
        >
          {m.label}
        </button>
      ))}
    </nav>
  );
}
