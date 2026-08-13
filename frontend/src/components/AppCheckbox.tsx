import * as Checkbox from "@radix-ui/react-checkbox";
import { Check, Minus } from "lucide-react";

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
      className={`inline-grid! h-[17px]! min-h-0! w-[17px]! min-w-[17px]! place-items-center! rounded-[4px]! border! border-[var(--border)]! bg-[var(--surface)]! p-0! text-[var(--on-accent)]! outline-none! transition-[background-color,border-color,box-shadow,opacity]! duration-150! data-[state=checked]:border-[var(--accent)]! data-[state=checked]:bg-[var(--accent)]! data-[state=indeterminate]:border-[var(--accent)]! data-[state=indeterminate]:bg-[var(--accent)]! focus-visible:border-[var(--accent)]! focus-visible:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_28%,transparent)]! disabled:cursor-not-allowed! disabled:opacity-45! ${className}`.trim()}
      checked={checked}
      disabled={disabled}
      onCheckedChange={(value) => onCheckedChange(value === true)}
      aria-label={label}
    >
      <Checkbox.Indicator className="grid! place-items-center!">
        {checked === "indeterminate" ? (
          <Minus className="h-3! w-3! stroke-[3]!" />
        ) : (
          <Check className="h-[13px]! w-[13px]! stroke-[3]!" />
        )}
      </Checkbox.Indicator>
    </Checkbox.Root>
  );
}
