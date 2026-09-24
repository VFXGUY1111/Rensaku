const knownLanguagePattern =
  /^(?:en(?:-us|-gb)?|ja|hi|es|fr|de|pt|ar|zh|ko|und)$/i;

export function applySubtitleLanguage(rows, language) {
  const fallback = String(language || "und")
    .trim()
    .toLowerCase();
  return rows.map((row) => {
    const subtitleOnlyLanguage = row.subtitleOnly
      ? knownLanguagePattern.test(String(row.subtitleLanguage || "")) &&
        row.subtitleLanguage !== "und"
        ? row.subtitleLanguage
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
        const currentLanguage = String(subtitle.language || "").toLowerCase();
        const resolvedLanguage =
          knownLanguagePattern.test(currentLanguage) &&
          currentLanguage !== "und"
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
