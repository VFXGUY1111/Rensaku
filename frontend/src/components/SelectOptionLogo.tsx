import { useMemo, useState } from "react";

type SelectOptionLogoProps = {
  src?: string;
  name: string;
  className?: string;
};

const PROVIDER_INITIALS: Record<string, string> = {
  TVmaze: "TV",
  "Jikan / MyAnimeList": "MAL",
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
  className = "",
}: SelectOptionLogoProps) {
  const [failed, setFailed] = useState(false);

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

  if (!src || failed) {
    return (
      <span
        className={`select-option-logo select-option-logo-fallback ${
          name === "TheMovieDB" ? "select-option-logo-wide" : ""
        } ${className}`.trim()}
        aria-hidden="true"
        title={name}
      >
        {initials}
      </span>
    );
  }

  return (
    <img
      className={`select-option-logo ${
        name === "TheMovieDB" ? "select-option-logo-wide" : ""
      } ${className}`.trim()}
      src={src}
      alt=""
      aria-hidden="true"
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}
