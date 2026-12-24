const validLanguagePattern = /^[a-z]{2,3}(?:-[a-z]{2})?$/i;

function isConfirmedLanguageCode(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  return (
    Boolean(normalized) &&
    normalized !== "und" &&
    validLanguagePattern.test(normalized)
  );
}

export function applySubtitleLanguage(rows, language) {
  const fallback = String(language || "und")
    .trim()
    .toLowerCase();
  return rows.map((row) => {
    const existingSubtitleOnlyLanguage = String(row.subtitleLanguage || "")
      .trim()
      .toLowerCase();
    const subtitleOnlyLanguage = row.subtitleOnly
      ? isConfirmedLanguageCode(existingSubtitleOnlyLanguage)
        ? existingSubtitleOnlyLanguage
        : fallback
      : row.subtitleLanguage;
    const subtitleOnlyExtension = row.subtitleOnly
      ? (row.original.match(/(\.[^.]+)$/)?.[1] || ".srt").toLowerCase()
      : "";
    const subtitleOnlyBase = row.subtitleOnly
      ? row.newName.replace(
          /(?:\.[a-z]{2,3}(?:-[a-z]{2})?)?(?:\.(?:forced|default|sdh))*\.[^.]+$/i,
          "",
        )
      : "";
    const subtitleOnlyFlags = row.subtitleFlags ? `.${row.subtitleFlags}` : "";
    return {
      ...row,
      subtitleLanguage: subtitleOnlyLanguage,
      newName: row.subtitleOnly
        ? `${subtitleOnlyBase}.${subtitleOnlyLanguage}${subtitleOnlyFlags}${subtitleOnlyExtension}`
        : row.newName,
      subtitleSidecars: (row.subtitleSidecars || []).map((subtitle) => {
        const currentLanguage = String(subtitle.language || "")
          .trim()
          .toLowerCase();
        const resolvedLanguage = isConfirmedLanguageCode(currentLanguage)
          ? currentLanguage
          : fallback;
        const extensionMatch = subtitle.original.match(/(\.[^.]+)$/);
        const extension = extensionMatch
          ? extensionMatch[1].toLowerCase()
          : ".srt";
        const videoBase = row.newName.replace(/\.[^.]+$/, "");
        const flags = subtitle.flags ? `.${subtitle.flags}` : "";
        return {
          ...subtitle,
          language: resolvedLanguage,
          newName: `${videoBase}.${resolvedLanguage}${flags}${extension}`,
        };
      }),
    };
  });
}
