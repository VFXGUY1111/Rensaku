import { useEffect, useRef } from "react";
import type {
  AppConfig,
  CredentialItem,
  CredentialKey,
} from "../../types/settings";
import { SelectOptionLogo } from "../SelectOptionLogo";
import { providers } from "../../data/providers";
import { PolishedSelect } from "../PolishedSelect";
export function ProviderSettingsTab({
  draft,
  items,
  valid,
  onChange,
  onValidate,
  focusCredential,
  aniDBPasswordSaved,
  onForgetAniDBPassword,
  selectCollisionBoundary,
}: {
  draft: AppConfig;
  items: CredentialItem[];
  valid: Record<string, string>;
  onChange: (v: AppConfig) => void;
  onValidate: (k: CredentialKey) => void;
  focusCredential: CredentialKey | null;
  aniDBPasswordSaved: boolean;
  onForgetAniDBPassword: () => void;
  selectCollisionBoundary?: HTMLElement | null;
}) {
  const credentialRefs = useRef<
    Partial<Record<CredentialKey, HTMLDivElement | null>>
  >({});
  useEffect(() => {
    if (!focusCredential) return;
    const timer = window.setTimeout(() => {
      const card = credentialRefs.current[focusCredential];
      if (!card) return;
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      card.animate(
        [
          { boxShadow: "0 0 0 0 transparent" },
          {
            boxShadow:
              "0 0 0 2px color-mix(in srgb, var(--accent) 65%, transparent)",
          },
          { boxShadow: "0 0 0 0 transparent" },
        ],
        { duration: 1200, easing: "ease-out" },
      );
      const inputs = Array.from(
        card.querySelectorAll<HTMLInputElement>("input"),
      );
      const target = inputs.find((input) => !input.value.trim()) ?? inputs[0];
      target?.focus({ preventScroll: true });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [focusCredential]);
  return (
    <section className="grid gap-3">
      <div className="grid gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
        <div>
          <h3 className="m-0 text-[13px] font-[650]">
            Default metadata provider
          </h3>
          <p className="mt-1 mb-0 text-[11.5px] text-[var(--muted)]">
            Choose the provider selected when Rensaku starts. Sidebar changes
            remain session-only.
          </p>
        </div>
        <div className="max-w-[380px]">
          <PolishedSelect
            value={draft.defaultMetadataProvider}
            className="provider-radix-select default-provider-select-trigger"
            contentClassName="provider-select-content default-provider-select-content"
            options={providers.map((provider) => ({
              value: provider.name,
              label: provider.name,
              detail: provider.note,
              logo: provider.logo,
            }))}
            onChange={(value) =>
              onChange({ ...draft, defaultMetadataProvider: value })
            }
            collisionBoundary={selectCollisionBoundary}
          />
        </div>
      </div>
      <header>
        <h3 className="m-0 text-[15px] font-[650]">Provider credentials</h3>
        <p className="mt-1 mb-0 text-[11.5px] text-[var(--muted)]">
          Public providers do not need credentials. Saved values remain on this
          computer.
        </p>
      </header>
      <div className="grid gap-2">
        {items.map((item) => {
          const isAniDB = item.key === "anidb";
          const providerInfo = providers.find(
            (provider) => provider.credential === item.key,
          );
          const aniDBUsernameReady = Boolean(draft.anidbUsername.trim());
          const aniDBPasswordReady =
            Boolean(draft.anidbPassword) || aniDBPasswordSaved;
          const aniDBUDPReady = aniDBUsernameReady && aniDBPasswordReady;
          const validationMessage = valid[item.key] || "";
          const validationChecking = validationMessage.startsWith("Checking");
          const validationSucceeded = validationMessage.startsWith("✓");
          const validationColorClass = validationChecking
            ? "text-[var(--accent-text)]"
            : validationSucceeded
              ? "text-[var(--success)]"
              : validationMessage
                ? "text-[var(--danger)]"
                : "text-[var(--muted)]";

          return (
            <div
              key={item.key}
              ref={(element) => {
                credentialRefs.current[item.key] = element;
              }}
              data-provider-credential={item.key}
              className="grid grid-cols-[minmax(0,1fr)_88px] items-end gap-x-[9px] gap-y-[5px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5"
            >
              <label className="grid min-w-0 gap-1.5 text-[11.5px] font-[550] text-[var(--secondary)]">
                <span className="flex min-w-0 items-center gap-2">
                  {providerInfo?.logo ? (
                    <span className="grid h-[26px] w-9 shrink-0 place-items-center overflow-visible rounded-[5px] border border-[var(--border)] bg-[var(--surface2)] px-0.5">
                      <SelectOptionLogo
                        src={providerInfo.logo}
                        name={providerInfo.name}
                        variant="trigger"
                        className="h-5! min-h-5! max-h-5! w-[30px]! min-w-[30px]! max-w-[30px]! object-contain! object-center!"
                      />
                    </span>
                  ) : null}
                  <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                    {item.name}
                  </span>
                </span>
                {item.key === "anidb" ? (
                  <span className="grid gap-1.5 md:col-span-2">
                    <input
                      type="text"
                      autoComplete="username"
                      className="h-8! min-h-8! min-w-0! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-2.5! text-[11.5px]!"
                      value={draft.anidbUsername}
                      placeholder="AniDB username"
                      onChange={(e) =>
                        onChange({ ...draft, anidbUsername: e.target.value })
                      }
                    />
                    <input
                      type="password"
                      autoComplete="current-password"
                      className="h-8! min-h-8! min-w-0! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-2.5! font-mono! text-[11.5px]!"
                      value={draft.anidbPassword}
                      placeholder={
                        aniDBPasswordSaved
                          ? "Saved securely for this Windows account"
                          : "Session password"
                      }
                      onChange={(e) =>
                        onChange({
                          ...draft,
                          anidbPassword: e.target.value,
                        })
                      }
                    />
                    <label className="flex cursor-pointer items-center gap-2 text-[11px] font-normal text-[var(--secondary)]">
                      <input
                        type="checkbox"
                        className="h-4! min-h-4! w-4! min-w-4! shrink-0! p-0!"
                        checked={draft.rememberAniDBPassword}
                        onChange={(event) =>
                          onChange({
                            ...draft,
                            rememberAniDBPassword: event.target.checked,
                          })
                        }
                      />
                      Remember session password securely on this device
                    </label>
                    {aniDBPasswordSaved ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-2">
                        <small className="font-normal text-[var(--success)]">
                          Saved securely for this Windows account
                        </small>
                        <button
                          type="button"
                          className="h-7! min-h-7! rounded-md! border! border-[var(--border)]! px-2.5! text-[11px]!"
                          onClick={onForgetAniDBPassword}
                        >
                          Remove saved password
                        </button>
                      </div>
                    ) : null}
                    <small className="font-normal text-[var(--muted)]">
                      Windows protects remembered passwords for the current
                      Windows account. When remembering is disabled, the
                      password remains in memory only until Rensaku closes.
                    </small>
                  </span>
                ) : (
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
                )}
              </label>
              <button
                type="button"
                className={`${isAniDB ? "col-span-full mt-1 w-full!" : "w-[88px]!"} h-8! min-h-8! rounded-md! border! border-[var(--border)]! text-xs!`}
                disabled={validationChecking}
                onClick={() => onValidate(item.key)}
              >
                {validationChecking
                  ? "Checking..."
                  : isAniDB
                    ? "Validate AniDB HTTP metadata"
                    : "Validate"}
              </button>
              {isAniDB ? (
                <div className="col-span-full grid gap-1 text-[11px] leading-4">
                  <span className={validationColorClass}>
                    HTTP metadata:{" "}
                    {validationMessage
                      ? validationMessage.replace(/^✓\s*/, "")
                      : "Not checked"}
                  </span>
                  <span
                    className={
                      aniDBUDPReady
                        ? "text-[var(--success)]"
                        : "text-[var(--warning)]"
                    }
                  >
                    UDP episode titles:{" "}
                    {aniDBUDPReady
                      ? "Username and session password entered; access is checked when episode titles are loaded"
                      : !aniDBUsernameReady && !aniDBPasswordReady
                        ? "Username and session password required"
                        : !aniDBUsernameReady
                          ? "Username required"
                          : "Session password required"}
                  </span>
                </div>
              ) : (
                <small
                  className={`col-span-full min-h-3 text-[11px] ${validationColorClass}`}
                >
                  {validationMessage || " "}
                </small>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
