import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import type { ReactNode } from "react";
import { SelectOptionLogo } from "./SelectOptionLogo";

export type SelectOption = {
  value: string;
  label: string;
  detail?: string;
  logo?: string;
  color?: string;
  fontFamily?: string;
};

type PolishedSelectProps = {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  collisionBoundary?: HTMLElement | null;
  triggerAccessory?: ReactNode;
  contentClassName?: string;
  triggerLabelOnly?: boolean;
  onPreview?: (value: string) => void;
  onPreviewEnd?: () => void;
};

export function PolishedSelect({
  value,
  options,
  onChange,
  placeholder = "Select an option",
  className = "",
  collisionBoundary,
  triggerAccessory,
  contentClassName = "",
  triggerLabelOnly = false,
  onPreview,
  onPreviewEnd,
}: PolishedSelectProps) {
  const selectedOption =
    options.find((option) => option.value === value) ?? null;

  return (
    <Select.Root
      value={value || undefined}
      onValueChange={onChange}
      onOpenChange={(open) => {
        if (!open) onPreviewEnd?.();
      }}
    >
      <div className={`relative w-full min-w-0 ${className}`.trim()}>
        <Select.Trigger
          className={`polished-select-trigger ${triggerAccessory ? "pr-[58px]!" : ""}`.trim()}
          aria-label={placeholder}
        >
          <span className="flex min-w-0 items-center gap-[9px] overflow-hidden">
            {selectedOption?.logo ? (
              <SelectOptionLogo
                src={selectedOption.logo}
                name={selectedOption.label}
                variant="trigger"
              />
            ) : null}

            {selectedOption?.color && (
              <span
                className="h-[11px] min-h-[11px] w-[11px] min-w-[11px] flex-[0_0_11px] rounded-full shadow-[0_0_0_1px_color-mix(in_srgb,currentColor_18%,transparent),inset_0_0_0_1px_rgb(255_255_255_/_12%)]"
                style={{ background: selectedOption.color }}
                aria-hidden="true"
              />
            )}

            <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
              {triggerLabelOnly && selectedOption ? (
                selectedOption.label
              ) : (
                <Select.Value placeholder={placeholder} />
              )}
            </span>
          </span>

          <Select.Icon
            className={
              triggerAccessory
                ? "absolute! top-1/2! right-[12px]! -translate-y-1/2!"
                : undefined
            }
            asChild
          >
            <ChevronDown />
          </Select.Icon>
        </Select.Trigger>
        {triggerAccessory ? (
          <span
            className="absolute top-1/2 right-[40px] z-10 -translate-y-1/2"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            {triggerAccessory}
          </span>
        ) : null}
      </div>

      <Select.Portal>
        <Select.Content
          className={`polished-select-content ${contentClassName}`.trim()}
          position="popper"
          sideOffset={6}
          collisionBoundary={collisionBoundary ?? undefined}
          collisionPadding={12}
          avoidCollisions
          onPointerLeave={() => onPreviewEnd?.()}
        >
          <Select.ScrollUpButton className="polished-select-scroll-button">
            <ChevronUp />
          </Select.ScrollUpButton>

          <Select.Viewport className="polished-select-viewport">
            {options.map((option) => (
              <Select.Item
                key={option.value}
                value={option.value}
                onPointerMove={() => onPreview?.(option.value)}
                onFocus={() => onPreview?.(option.value)}
                className={`polished-select-item ${
                  option.logo
                    ? "polished-select-item-with-logo min-h-11! py-[7px]! px-2!"
                    : ""
                }`}
              >
                {option.logo ? (
                  <span className="polished-select-logo-cell">
                    <SelectOptionLogo
                      src={option.logo}
                      name={option.label}
                      variant="option"
                    />
                  </span>
                ) : null}

                {option.color && (
                  <span
                    className="h-[10px] w-[10px] flex-[0_0_10px] rounded-full shadow-[0_0_0_1px_rgb(255_255_255_/_20%)]"
                    style={{ background: option.color }}
                    aria-hidden="true"
                  />
                )}

                <Select.ItemText>
                  <span
                    className="polished-select-copy"
                    style={
                      option.fontFamily
                        ? { fontFamily: `"${option.fontFamily}", sans-serif` }
                        : undefined
                    }
                  >
                    <strong>{option.label}</strong>
                    {option.detail && <small>{option.detail}</small>}
                  </span>
                </Select.ItemText>

                <Select.ItemIndicator className="polished-select-indicator">
                  <Check />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>

          <Select.ScrollDownButton className="polished-select-scroll-button">
            <ChevronDown />
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
