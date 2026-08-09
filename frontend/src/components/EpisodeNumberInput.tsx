type EpisodeNumberInputProps = {
  value: number;
  min?: number;
  max: number;
  disabled?: boolean;
  title?: string;
  onChange: (value: number) => void;
};

export function EpisodeNumberInput({
  value,
  min = 1,
  max,
  disabled = false,
  title,
  onChange,
}: EpisodeNumberInputProps) {
  const clamp = (requestedValue: number) =>
    Math.min(max, Math.max(min, Math.trunc(requestedValue || min)));

  const updateValue = (requestedValue: number) => {
    if (disabled) return;
    onChange(clamp(requestedValue));
  };

  return (
    <div
      title={title}
      className={`relative h-[62px]! w-[78px]! min-w-[78px]! max-w-[78px]! overflow-hidden rounded-lg! border! border-[var(--border)]! bg-[var(--surface)]! focus-within:border-[var(--accent)]! focus-within:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_16%,transparent)]! ${
        disabled ? "opacity-60" : ""
      }`}
    >
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        disabled={disabled}
        value={value}
        aria-label="First episode"
        className="h-full! w-full! min-w-0! max-w-none! border-0! bg-transparent! py-0! pr-[22px]! pl-1! text-center! text-[17px]! leading-none! font-semibold! text-[var(--text)]! shadow-none! outline-none! [font-variant-numeric:tabular-nums] disabled:cursor-default!"
        onKeyDown={(event) => {
          if (event.key === "ArrowUp") {
            event.preventDefault();
            updateValue(value + 1);
            return;
          }

          if (event.key === "ArrowDown") {
            event.preventDefault();
            updateValue(value - 1);
            return;
          }

          if (event.key.length === 1 && !/^\d$/.test(event.key)) {
            event.preventDefault();
          }
        }}
        onChange={(event) => {
          const digits = event.currentTarget.value.replace(/\D/g, "");
          updateValue(Number(digits || String(min)));
        }}
      />

      <span className="absolute! top-0! right-0! grid! h-full! w-5! grid-rows-2! border-l! border-[var(--border)]!">
        <button
          type="button"
          tabIndex={-1}
          aria-label="Increase first episode"
          disabled={disabled || value >= max}
          onClick={() => updateValue(value + 1)}
          className="grid! h-auto! min-h-0! w-5! min-w-5! place-items-center! rounded-none! border-0! border-b! border-[var(--border)]! bg-transparent! p-0! font-sans! text-[8px]! leading-none! text-[var(--muted)]! hover:bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]! hover:text-[var(--accent)]! disabled:cursor-default! disabled:opacity-30!"
        >
          ▲
        </button>

        <button
          type="button"
          tabIndex={-1}
          aria-label="Decrease first episode"
          disabled={disabled || value <= min}
          onClick={() => updateValue(value - 1)}
          className="grid! h-auto! min-h-0! w-5! min-w-5! place-items-center! rounded-none! border-0! bg-transparent! p-0! font-sans! text-[8px]! leading-none! text-[var(--muted)]! hover:bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]! hover:text-[var(--accent)]! disabled:cursor-default! disabled:opacity-30!"
        >
          ▼
        </button>
      </span>
    </div>
  );
}
