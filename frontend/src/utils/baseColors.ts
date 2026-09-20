export const BASE_COLOR_NAMES = [
  "neutral",
  "stone",
  "zinc",
  "mauve",
  "olive",
  "mist",
  "taupe",
] as const;

export type BaseColorName = (typeof BASE_COLOR_NAMES)[number];

export const baseColorChoices: Array<{
  value: BaseColorName;
  label: string;
  color: string;
}> = [
  { value: "neutral", label: "Neutral", color: "oklch(0.708 0 0)" },
  { value: "stone", label: "Stone", color: "oklch(0.709 0.01 56.259)" },
  { value: "zinc", label: "Zinc", color: "oklch(0.705 0.015 286.067)" },
  { value: "mauve", label: "Mauve", color: "oklch(0.711 0.019 323.02)" },
  { value: "olive", label: "Olive", color: "oklch(0.737 0.021 106.9)" },
  { value: "mist", label: "Mist", color: "oklch(0.723 0.014 214.4)" },
  { value: "taupe", label: "Taupe", color: "oklch(0.714 0.014 41.2)" },
];

export function normalizeBaseColor(value: unknown): BaseColorName {
  return typeof value === "string" &&
    BASE_COLOR_NAMES.includes(value as BaseColorName)
    ? (value as BaseColorName)
    : "neutral";
}
