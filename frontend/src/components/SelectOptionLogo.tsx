import { useEffect, useMemo, useState } from "react";

type SelectOptionLogoProps = {
  src?: string;
  name: string;
  variant?: "trigger" | "option" | "details";
  className?: string;
};

const PROVIDER_INITIALS: Record<string, string> = {
  TVmaze: "TV",
  MyAnimeList: "MAL",
  AniList: "AL",
  Kitsu: "KI",
  TheMovieDB: "TM",
  TheTVDB: "TD",
  OMDb: "OM",
  AniDB: "AD",
};

export function SelectOptionLogo({
  src,
  name,
  variant = "option",
  className = "",
}: SelectOptionLogoProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const initials = useMemo(() => {
    const knownInitials = PROVIDER_INITIALS[name];
    if (knownInitials) return knownInitials;

    return (
      name
        .replace(/[^a-zA-Z0-9]+/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => word[0])
        .join("")
        .slice(0, 2)
        .toUpperCase() || "?"
    );
  }, [name]);

  const sizeClasses =
    variant === "details"
      ? "h-[60px]! min-h-[60px]! max-h-[60px]! w-[64px]! min-w-[64px]! max-w-[64px]! flex-[0_0_64px]!"
      : variant === "trigger"
        ? "h-6! min-h-6! max-h-6! w-[26px]! min-w-[26px]! max-w-[26px]! flex-[0_0_26px]!"
        : "h-[25px]! min-h-[25px]! max-h-[25px]! w-[30px]! min-w-[30px]! max-w-[30px]! flex-[0_0_30px]!";

  if (!src || failed) {
    return (
      <span
        className={`inline-flex! ${sizeClasses} box-border! items-center! justify-center! overflow-hidden! rounded-[5px]! border! border-[var(--border)]! bg-[var(--surface2)]! text-center! text-[9px]! leading-none! font-bold! text-[var(--secondary)]! ${className}`.trim()}
        aria-hidden="true"
        title={name}
      >
        {initials}
      </span>
    );
  }

  return (
    <img
      className={`block! ${sizeClasses} m-auto! rounded-[4px]! object-contain! object-center! ${className}`.trim()}
      src={src}
      alt=""
      aria-hidden="true"
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}
