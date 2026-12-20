import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import type { ReactNode } from "react";
import { SelectOptionLogo } from "./SelectOptionLogo";

export type SelectOption = {
  value: string;
  label: string;
  detail?: string;
  title?: string;
  itemTitle?: string;
  group?: string;
  logo?: string;
  color?: string;
  fontFamily?: string;
};

type PolishedSelectProps = {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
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
  disabled = false,
  placeholder = "Select an option",
  ariaLabel,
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
  const hasGroups = options.some((option) => Boolean(option.group));

  const renderItem = (option: SelectOption) => (
    <Select.Item
      key={option.value}
      value={option.value}
      title={
        option.itemTitle !== undefined
          ? option.itemTitle || undefined
          : option.title || undefined
      }
      onPointerMove={() => onPreview?.(option.value)}
      onFocus={() => onPreview?.(option.value)}
      className={`polished-select-item ${option.logo ? "polished-select-item-with-logo min-h-11! py-[7px]! px-2!" : ""}`}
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
  );

  const groupedBuckets = (() => {
    if (!hasGroups) return [];
    const buckets: Array<{ group: string; items: SelectOption[] }> = [];
    for (const option of options) {
      const grp = option.group || "";
      const last = buckets[buckets.length - 1];
      if (!last || last.group !== grp)
        buckets.push({ group: grp, items: [option] });
      else last.items.push(option);
    }
    return buckets;
  })();

  return (
    <Select.Root
      value={value || undefined}
      disabled={disabled}
      onValueChange={onChange}
      onOpenChange={(open) => {
        if (!open) onPreviewEnd?.();
      }}
    >
      <div className={`relative w-full min-w-0 ${className}`.trim()}>
        <Select.Trigger
          disabled={disabled}
          className={`polished-select-trigger ${triggerAccessory ? "pr-[58px]!" : ""}`.trim()}
          aria-label={ariaLabel || placeholder}
          title={selectedOption?.title || undefined}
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
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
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
            {hasGroups
              ? groupedBuckets.map((b, i) =>
                  b.group ? (
                    <Select.Group
                      key={`${b.group}-${i}`}
                      className={
                        i > 0 ? "polished-select-group-sep" : undefined
                      }
                    >
                      <Select.Label className="polished-select-group-label">
                        {b.group}
                      </Select.Label>
                      {b.items.map(renderItem)}
                    </Select.Group>
                  ) : (
                    b.items.map(renderItem)
                  ),
                )
              : options.map(renderItem)}
          </Select.Viewport>
          <Select.ScrollDownButton className="polished-select-scroll-button">
            <ChevronDown />
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
