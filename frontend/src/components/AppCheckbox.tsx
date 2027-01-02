import * as Checkbox from "@radix-ui/react-checkbox";

type AppCheckboxProps = {
  checked: boolean | "indeterminate";
  disabled?: boolean;
  label: string;
  onCheckedChange: (checked: boolean) => void;
  className?: string;
};

export function AppCheckbox({
  checked,
  disabled = false,
  label,
  onCheckedChange,
  className = "",
}: AppCheckboxProps) {
  return (
    <Checkbox.Root
      className={`rensaku-checkbox relative! isolate! inline-grid! h-[17px]! min-h-0! w-[17px]! min-w-[17px]! place-items-center! rounded-[4px]! border! border-[var(--border)]! bg-[var(--surface)]! p-0! text-[var(--on-accent)]! outline-none! transition-[background-color,border-color,box-shadow,opacity]! duration-300! focus-visible:border-[var(--accent)]! focus-visible:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_28%,transparent)]! disabled:cursor-not-allowed! disabled:opacity-45! ${className}`.trim()}
      checked={checked}
      disabled={disabled}
      onCheckedChange={(value) => onCheckedChange(value === true)}
      aria-label={label}
    >
      <Checkbox.Indicator
        forceMount
        className="pointer-events-none! relative! z-[1]! grid! place-items-center!"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-[14px]! w-[14px]! overflow-visible!"
          fill="none"
          aria-hidden="true"
        >
          <path
            className="rensaku-checkbox-tick"
            d="M5 14L8.5 17.5L19 6.5"
            pathLength={1}
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            className="rensaku-checkbox-dash"
            d="M5.5 12H18.5"
            pathLength={1}
            stroke="currentColor"
            strokeLinecap="round"
          />
        </svg>
      </Checkbox.Indicator>
    </Checkbox.Root>
  );
}
