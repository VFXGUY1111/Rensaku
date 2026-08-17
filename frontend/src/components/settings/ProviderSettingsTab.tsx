import type {
  AppConfig,
  CredentialItem,
  CredentialKey,
} from "../../types/settings";
export function ProviderSettingsTab({
  draft,
  items,
  valid,
  onChange,
  onValidate,
}: {
  draft: AppConfig;
  items: CredentialItem[];
  valid: Record<string, string>;
  onChange: (v: AppConfig) => void;
  onValidate: (k: CredentialKey) => void;
}) {
  return (
    <section className="grid gap-3">
      <header>
        <h3 className="m-0 text-[15px] font-[650]">Provider credentials</h3>
        <p className="mt-1 mb-0 text-[11.5px] text-[var(--muted)]">
          Public providers do not need credentials. Saved values remain on this
          computer.
        </p>
      </header>
      <div className="grid gap-2">
        {items.map((item) => (
          <div
            key={item.key}
            className="grid grid-cols-[minmax(0,1fr)_88px] items-end gap-x-[9px] gap-y-[5px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5"
          >
            <label className="grid min-w-0 gap-1.5 text-[11.5px] font-[550] text-[var(--secondary)]">
              <span>{item.name}</span>
              <input
                type="password"
                autoComplete="off"
                className="h-8! min-h-8! min-w-0! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-2.5! font-mono! text-[11.5px]!"
                value={draft[item.key]}
                placeholder={item.placeholder}
                onChange={(e) =>
                  onChange({ ...draft, [item.key]: e.target.value })
                }
              />
            </label>
            <button
              type="button"
              className="h-8! min-h-8! w-[88px]! rounded-md! border! border-[var(--border)]! text-xs!"
              disabled={valid[item.key] === "Checking…"}
              onClick={() => onValidate(item.key)}
            >
              {valid[item.key] === "Checking…" ? "Checking..." : "Validate"}
            </button>
            <small
              className={`col-span-full min-h-3 text-[11px] ${valid[item.key]?.startsWith("✓") ? "text-[var(--success)]" : valid[item.key] ? "text-[var(--danger)]" : "text-[var(--muted)]"}`}
            >
              {valid[item.key] || " "}
            </small>
          </div>
        ))}
      </div>
    </section>
  );
}
