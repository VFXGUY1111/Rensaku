export function kitsuBaseTitle(value) {
  return String(value ?? "")
    .replace(/\s+Season\s+\d+\b.*$/i, "")
    .replace(/\s+\d+(?:st|nd|rd|th)\s+Season\b.*$/i, "")
    .replace(/\s+(?:Part|Cour)\s+\d+\b.*$/i, "")
    .trim();
}

export function kitsuSeasonNumber(value) {
  const text = String(value ?? "");
  const explicit = text.match(/\bSeason\s+(\d+)\b/i);
  if (explicit) return Math.max(1, Number(explicit[1]) || 1);
  const ordinal = text.match(/\b(\d+)(?:st|nd|rd|th)\s+Season\b/i);
  if (ordinal) return Math.max(1, Number(ordinal[1]) || 1);
  const part = text.match(/\b(?:Part|Cour)\s+(\d+)\b/i);
  if (part) return Math.max(1, Number(part[1]) || 1);
  return 1;
}

export function relatedKitsuReleases(hits, selectedTitle) {
  const normalizedBase = normalize(kitsuBaseTitle(selectedTitle));
  const bySeason = new Map();

  for (const hit of Array.isArray(hits) ? hits : []) {
    if (hit?.provider !== "Kitsu") continue;
    if (String(hit?.mediaType ?? "").toUpperCase() !== "TV") continue;
    if (normalize(kitsuBaseTitle(hit?.title)) !== normalizedBase) continue;
    const season = kitsuSeasonNumber(hit?.title);
    if (!bySeason.has(season)) bySeason.set(season, hit);
  }

  return [...bySeason.entries()]
    .sort(([left], [right]) => left - right)
    .map(([season, hit]) => ({ season, hit }));
}

function normalize(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function findKitsuReleaseForSeason(hits, referenceTitle, season) {
  const targetSeason = Math.max(1, Number(season) || 1);
  return (
    relatedKitsuReleases(hits, referenceTitle).find(
      (release) => release.season === targetSeason,
    )?.hit ?? null
  );
}
