import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPostOrganizationLibrarySelection,
  buildRefreshedLibrarySelection,
  buildSelectedLibraryPreview,
  deriveSelectedLibraryTitle,
  enrichLibraryRows,
  formatLibraryFolderLabel,
  hasLibraryRowEvidence,
  groupLibraryRows,
  libraryActionBlocked,
  libraryGroupFullPath,
  libraryRootFolderLabel,
  organizationUndoSelectionPaths,
  preserveReadOnlyLibraryNames,
  recursivePreviewCanvasClass,
  resolveOrganizationUndoVideoPaths,
  shouldApplyEpisodeRangeValidation,
  shouldShowRowSourceContext,
  selectedLibrarySourceFolders,
  sourceFolderCount,
  subtitleStateAfterLibraryRefresh,
} from "./libraryPreview.js";
test("enriches rows with source folder and warning evidence", () => {
  const [row] = enrichLibraryRows(
    [{ fullPath: "C:\\Anime\\Season 01\\Show.mkv" }],
    [
      {
        fullPath: "c:/anime/season 01/show.mkv",
        relativeDirectory: "Season 01",
        scanWarning: "Mismatch",
      },
    ],
  );
  assert.equal(row.relativeDirectory, "Season 01");
  assert.equal(row.scanWarning, "Mismatch");
});
test("blocks rename and organization for every recursive library preview", () => {
  assert.equal(libraryActionBlocked(true, [1, 2]), true);
  assert.equal(libraryActionBlocked(true, [2]), true);
  assert.equal(libraryActionBlocked(false, [1, 2]), false);
  assert.equal(libraryActionBlocked(false, [2]), false);
});

test("Test source folders counts unique media locations", () => {
  assert.equal(
    sourceFolderCount([
      { relativeDirectory: "Season 02" },
      { relativeDirectory: "season 02" },
      { relativeDirectory: "Specials" },
    ]),
    2,
  );
  assert.equal(sourceFolderCount([{ relativeDirectory: "Season 02" }]), 1);
});

test("keeps the empty filename canvas full height without a summary row", () => {
  assert.equal(
    recursivePreviewCanvasClass(null),
    "grid min-h-0 grid-rows-[minmax(0,1fr)]",
  );
});

test("reserves a compact summary row only for recursive previews", () => {
  assert.equal(
    recursivePreviewCanvasClass({ directoriesScanned: 1 }),
    "grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-2",
  );
});

test("groups recursive rows by source folder", () => {
  const groups = groupLibraryRows(
    [{ fullPath: "C:/Anime/S1/E01.mkv" }, { fullPath: "C:/Anime/S2/E01.mkv" }],
    [
      { fullPath: "C:/Anime/S1/E01.mkv", relativeDirectory: "Season 01" },
      { fullPath: "C:/Anime/S2/E01.mkv", relativeDirectory: "Season 02" },
    ],
  );
  assert.deepEqual(
    groups.map((group) => [group.label, group.rows.length]),
    [
      ["Season 01", 1],
      ["Season 02", 1],
    ],
  );
});

test("builds a selected read-only preview and respects ignored subtitles", () => {
  const preview = {
    root: "C:/Anime",
    summary: { videosFound: 2, subtitlesFound: 2 },
    evidence: [
      {
        fullPath: "C:/Anime/S1/E01.mkv",
        relativeDirectory: "Season 01",
        detectedFolderSeason: 1,
      },
      {
        fullPath: "C:/Anime/S2/E01.mkv",
        relativeDirectory: "Season 02",
        detectedFolderSeason: 2,
      },
    ],
    scanResult: {
      rows: [
        {
          fullPath: "C:/Anime/S1/E01.mkv",
          original: "S1E01.mkv",
          newName: "wrong.mkv",
          subtitleSidecars: [{ fullPath: "a.srt" }],
        },
        {
          fullPath: "C:/Anime/S2/E01.mkv",
          original: "S2E01.mkv",
          newName: "wrong2.mkv",
          subtitleSidecars: [{ fullPath: "b.srt" }],
        },
      ],
      subtitleMatched: 2,
      subtitleUnmatched: 0,
    },
  };
  const selected = buildSelectedLibraryPreview(
    preview,
    ["C:/Anime/S2/E01.mkv"],
    true,
  );
  assert.equal(selected.scanResult.rows.length, 1);
  assert.equal(selected.scanResult.rows[0].newName, "S2E01.mkv");
  assert.deepEqual(selected.scanResult.rows[0].subtitleSidecars, []);
  assert.equal(selected.scanResult.subtitleMatched, 0);
  assert.deepEqual(selected.scanResult.seasons, [2]);
});

test("formats nested source folders as a readable hierarchy", () => {
  assert.equal(
    formatLibraryFolderLabel("Jujutsu Kaisen\\Season 02"),
    "Jujutsu Kaisen › Season 02",
  );
  assert.equal(formatLibraryFolderLabel("Season 02"), "Season 02");
});

test("uses the imported root name for the selected folder group", () => {
  const [group] = groupLibraryRows(
    [{ fullPath: "D:/Z/Anime/Jujutsu Kaisen Season 1/E16.mkv" }],
    [
      {
        fullPath: "D:/Z/Anime/Jujutsu Kaisen Season 1/E16.mkv",
        relativeDirectory: ".",
      },
    ],
    "D:\\Z\\Anime\\Jujutsu Kaisen Season 1",
  );
  assert.equal(group.label, "Jujutsu Kaisen Season 1");
  assert.equal(group.fullPath, "D:\\Z\\Anime\\Jujutsu Kaisen Season 1");
});

test("derives root labels for Windows Unix and fallback paths", () => {
  assert.equal(libraryRootFolderLabel("D:\\Z\\Anime\\Show"), "Show");
  assert.equal(libraryRootFolderLabel("/media/anime/Show/"), "Show");
  assert.equal(libraryRootFolderLabel("D:\\"), "Selected folder");
  assert.equal(libraryRootFolderLabel(""), "Selected folder");
});

test("preserves nested labels and builds complete source-folder paths", () => {
  const [group] = groupLibraryRows(
    [{ fullPath: "D:/Anime/Show/Season 02/E01.mkv" }],
    [
      {
        fullPath: "D:/Anime/Show/Season 02/E01.mkv",
        relativeDirectory: "Season 02",
      },
    ],
    "D:\\Anime\\Show",
  );
  assert.equal(group.label, "Season 02");
  assert.equal(group.fullPath, "D:\\Anime\\Show\\Season 02");
  assert.equal(
    libraryGroupFullPath("/media/anime/Show", "Extras/Creditless"),
    "/media/anime/Show/Extras/Creditless",
  );
});

test("restores recursive evidence after later filename previews", () => {
  const current = [{ fullPath: "C:/Anime/S2/E01.mkv" }];
  const enriched = [
    {
      fullPath: "C:/Anime/S2/E01.mkv",
      relativeDirectory: "Season 02",
      folderKind: "season",
      detectedFolderSeason: 2,
      scanWarning: "Mismatch",
    },
  ];
  assert.equal(hasLibraryRowEvidence(current, enriched), false);
  assert.equal(hasLibraryRowEvidence(enriched, enriched), true);
});

test("hides repeated source context for a single source folder", () => {
  assert.equal(shouldShowRowSourceContext(true, 1), false);
});

test("shows per-row source context for recursive previews with multiple folders", () => {
  assert.equal(shouldShowRowSourceContext(true, 2), true);
  assert.equal(shouldShowRowSourceContext(false, 2), false);
});

test("keeps original names in read-only multi-season previews", () => {
  const rows = preserveReadOnlyLibraryNames([
    { original: "S01E01.mkv", newName: "S01E01.mkv" },
    { original: "S02E01.mkv", newName: "S01E01 - Wrong.mkv" },
  ]);
  assert.equal(rows[0].newName, "S01E01.mkv");
  assert.equal(rows[1].newName, "S02E01.mkv");
});

test("skips provider episode-range validation for recursive library previews", () => {
  assert.equal(shouldApplyEpisodeRangeValidation(true, false), false);
});

test("keeps episode-range validation for ordinary editable series workflows", () => {
  assert.equal(shouldApplyEpisodeRangeValidation(false, false), true);
  assert.equal(shouldApplyEpisodeRangeValidation(false, true), false);
});

function selectionPreview() {
  return {
    root: "C:/Anime",
    summary: { videosFound: 3, subtitlesFound: 0 },
    evidence: [
      { fullPath: "C:/Anime/S1/E01.mkv", relativeDirectory: "Season 01" },
      { fullPath: "C:/Anime/S1/E02.mkv", relativeDirectory: "Season 01" },
      { fullPath: "C:/Anime/S2/E01.mkv", relativeDirectory: "Season 02" },
    ],
    scanResult: {
      rows: [
        { fullPath: "C:/Anime/S1/E01.mkv", original: "S1E01.mkv" },
        { fullPath: "C:/Anime/S1/E02.mkv", original: "S1E02.mkv" },
        { fullPath: "C:/Anime/S2/E01.mkv", original: "S2E01.mkv" },
      ],
      subtitleMatched: 0,
      subtitleUnmatched: 0,
    },
  };
}

test("keeps deselected source folders excluded during refresh", () => {
  const preview = selectionPreview();
  const selectedPaths = ["C:/Anime/S1/E01.mkv", "C:/Anime/S1/E02.mkv"];
  const selectedFolders = selectedLibrarySourceFolders(preview, selectedPaths);
  const refreshed = buildRefreshedLibrarySelection(
    preview,
    selectedPaths,
    selectedFolders,
    true,
  );
  assert.deepEqual(
    refreshed.scanResult.rows.map((row) => row.original),
    ["S1E01.mkv", "S1E02.mkv"],
  );
});

test("adds new files only inside a fully selected source folder", () => {
  const preview = selectionPreview();
  const selectedPaths = ["C:/Anime/S1/E01.mkv", "C:/Anime/S1/E02.mkv"];
  const selectedFolders = selectedLibrarySourceFolders(preview, selectedPaths);
  preview.evidence.push(
    { fullPath: "C:/Anime/S1/E03.mkv", relativeDirectory: "Season 01" },
    { fullPath: "C:/Anime/S2/E02.mkv", relativeDirectory: "Season 02" },
  );
  preview.scanResult.rows.push(
    { fullPath: "C:/Anime/S1/E03.mkv", original: "S1E03.mkv" },
    { fullPath: "C:/Anime/S2/E02.mkv", original: "S2E02.mkv" },
  );
  const refreshed = buildRefreshedLibrarySelection(
    preview,
    selectedPaths,
    selectedFolders,
    true,
  );
  assert.deepEqual(
    refreshed.scanResult.rows.map((row) => row.original),
    ["S1E01.mkv", "S1E02.mkv", "S1E03.mkv"],
  );
});

test("removes a deleted selected file and preserves individual selection", () => {
  const preview = selectionPreview();
  const selectedPaths = ["C:/Anime/S1/E01.mkv"];
  const selectedFolders = selectedLibrarySourceFolders(preview, selectedPaths);
  preview.evidence = preview.evidence.filter(
    (item) => !item.fullPath.endsWith("E01.mkv"),
  );
  preview.scanResult.rows = preview.scanResult.rows.filter(
    (row) => !row.fullPath.endsWith("E01.mkv"),
  );
  const refreshed = buildRefreshedLibrarySelection(
    preview,
    selectedPaths,
    selectedFolders,
    true,
  );
  assert.equal(refreshed.scanResult.rows.length, 0);
});

test("keeps ignored subtitle choice during automatic library refresh", () => {
  assert.equal(subtitleStateAfterLibraryRefresh(true, true, 0), "ignored");
  assert.equal(subtitleStateAfterLibraryRefresh(true, true, 9), "ignored");
});

test("asks for a subtitle choice on a new manual library load", () => {
  assert.equal(subtitleStateAfterLibraryRefresh(false, false, 9), "pending");
  assert.equal(subtitleStateAfterLibraryRefresh(false, false, 0), "none");
});

test("reloads only exact organized targets after Apply", () => {
  const preview = selectionPreview();
  preview.evidence.push({
    fullPath: "C:/Anime/Season 01/Unrelated.mkv",
    relativeDirectory: "Season 01",
  });
  preview.scanResult.rows.push({
    fullPath: "C:/Anime/Season 01/Unrelated.mkv",
    original: "Unrelated.mkv",
  });
  const refreshed = buildPostOrganizationLibrarySelection(
    preview,
    ["C:/Anime/S1/E01.mkv"],
    true,
  );
  assert.deepEqual(
    refreshed.scanResult.rows.map((row) => row.fullPath),
    ["C:/Anime/S1/E01.mkv"],
  );
});

test("matches organized target paths case-insensitively on Windows", () => {
  const refreshed = buildPostOrganizationLibrarySelection(
    selectionPreview(),
    ["c:/anime/s2/e01.mkv"],
    true,
  );
  assert.deepEqual(
    refreshed.scanResult.rows.map((row) => row.fullPath),
    ["C:/Anime/S2/E01.mkv"],
  );
});
test("keeps moved and unchanged organized targets after Apply", () => {
  const preview = selectionPreview();
  const refreshed = buildPostOrganizationLibrarySelection(
    preview,
    ["C:/Anime/S1/E01.mkv", "C:/Anime/S2/E01.mkv"],
    true,
  );
  assert.deepEqual(
    refreshed.scanResult.rows.map((row) => row.fullPath),
    ["C:/Anime/S1/E01.mkv", "C:/Anime/S2/E01.mkv"],
  );
});

test("reloads exact original paths after organization Undo", () => {
  const paths = organizationUndoSelectionPaths([
    { sourcePath: "C:/Anime/Downloads/S1/E01.mkv", action: "move" },
    { sourcePath: "C:/Anime/Season 02/E01.mkv", action: "unchanged" },
    { sourcePath: "C:/Anime/Blocked/E01.mkv", action: "blocked" },
    { sourcePath: "C:/Anime/Skipped/E01.mkv", action: "skipped" },
  ]);
  assert.deepEqual(paths, [
    "C:/Anime/Downloads/S1/E01.mkv",
    "C:/Anime/Season 02/E01.mkv",
  ]);
  const preview = selectionPreview();
  preview.evidence = [
    {
      fullPath: "C:/Anime/Downloads/S1/E01.mkv",
      relativeDirectory: "Downloads/S1",
    },
    { fullPath: "C:/Anime/Season 02/E01.mkv", relativeDirectory: "Season 02" },
    {
      fullPath: "C:/Anime/Downloads/S1/Unrelated.mkv",
      relativeDirectory: "Downloads/S1",
    },
  ];
  preview.scanResult.rows = [
    { fullPath: "C:/Anime/Downloads/S1/E01.mkv", original: "S1E01.mkv" },
    { fullPath: "C:/Anime/Season 02/E01.mkv", original: "S2E01.mkv" },
    {
      fullPath: "C:/Anime/Downloads/S1/Unrelated.mkv",
      original: "Unrelated.mkv",
    },
  ];
  const refreshed = buildPostOrganizationLibrarySelection(
    preview,
    paths.map((path) => path.toLowerCase()),
    true,
  );
  assert.deepEqual(
    refreshed.scanResult.rows.map((row) => row.fullPath),
    ["C:/Anime/Downloads/S1/E01.mkv", "C:/Anime/Season 02/E01.mkv"],
  );
});

test("recovers restored video paths from backend Undo after frontend refresh", () => {
  const preview = selectionPreview();
  const paths = resolveOrganizationUndoVideoPaths(
    preview,
    [
      { targetPath: "c:/anime/s1/e01.mkv" },
      { targetPath: "C:/Anime/S1/E01.en.ass" },
      { targetPath: "C:/Anime/S2/E01.mkv" },
    ],
    [],
  );
  assert.deepEqual(paths, ["c:/anime/s1/e01.mkv", "C:/Anime/S2/E01.mkv"]);
});

test("uses saved Undo paths when backend restored paths are unavailable", () => {
  assert.deepEqual(
    resolveOrganizationUndoVideoPaths(
      selectionPreview(),
      [],
      ["c:/anime/s1/e02.mkv", "C:/Anime/missing.mkv"],
    ),
    ["c:/anime/s1/e02.mkv"],
  );
});

test("falls back to all rescanned videos instead of accepting an empty Undo reload", () => {
  assert.deepEqual(
    resolveOrganizationUndoVideoPaths(selectionPreview(), undefined, []),
    ["C:/Anime/S1/E01.mkv", "C:/Anime/S1/E02.mkv", "C:/Anime/S2/E01.mkv"],
  );
});
test("derives series title for nested episode-only multi-season selection and recomputes needsMetadata", () => {
  const preview = {
    root: "C:/Anime/Jujutsu Kaisen",
    summary: { videosFound: 3, subtitlesFound: 0 },
    evidence: [
      {
        fullPath: "C:/Anime/Jujutsu Kaisen/Season 1/S01E01 - Ryomen Sukuna.mkv",
        relativeDirectory: "Season 1",
        detectedFolderSeason: 1,
      },
      {
        fullPath:
          "C:/Anime/Jujutsu Kaisen/Season 2/S02E01 - Hidden Inventory.mkv",
        relativeDirectory: "Season 2",
        detectedFolderSeason: 2,
      },
      {
        fullPath: "C:/Anime/Jujutsu Kaisen/Season 3/Mystery.mkv",
        relativeDirectory: "Season 3",
        detectedFolderSeason: 3,
      },
    ],
    scanResult: {
      title: "S01E01 - Ryomen Sukuna",
      needsMetadata: true,
      rows: [
        {
          fullPath:
            "C:/Anime/Jujutsu Kaisen/Season 1/S01E01 - Ryomen Sukuna.mkv",
          original: "S01E01 - Ryomen Sukuna.mkv",
          detectedSeason: 1,
          numberingConfidence: "high",
        },
        {
          fullPath:
            "C:/Anime/Jujutsu Kaisen/Season 2/S02E01 - Hidden Inventory.mkv",
          original: "S02E01 - Hidden Inventory.mkv",
          detectedSeason: 2,
          numberingConfidence: "high",
        },
        {
          fullPath: "C:/Anime/Jujutsu Kaisen/Season 3/Mystery.mkv",
          original: "Mystery.mkv",
          detectedSeason: 0,
          numberingConfidence: "unresolved",
        },
      ],
    },
  };
  const selected = buildSelectedLibraryPreview(
    preview,
    [
      "C:/Anime/Jujutsu Kaisen/Season 1/S01E01 - Ryomen Sukuna.mkv",
      "C:/Anime/Jujutsu Kaisen/Season 2/S02E01 - Hidden Inventory.mkv",
    ],
    false,
  );
  assert.equal(selected.scanResult.title, "Jujutsu Kaisen");
  assert.equal(selected.scanResult.needsMetadata, false);
});

test("handles multi-series library roots and single-series subset selection safely", () => {
  const preview = {
    root: "C:/Library",
    summary: { videosFound: 2, subtitlesFound: 0 },
    evidence: [
      {
        fullPath:
          "C:/Library/Jujutsu Kaisen/Season 1/S01E01 - Ryomen Sukuna.mkv",
        relativeDirectory: "Jujutsu Kaisen/Season 1",
        detectedFolderSeason: 1,
      },
      {
        fullPath: "C:/Library/Attack on Titan/Season 1/S01E01 - To You.mkv",
        relativeDirectory: "Attack on Titan/Season 1",
        detectedFolderSeason: 1,
      },
    ],
    scanResult: {
      title: "",
      needsMetadata: false,
      rows: [
        {
          fullPath:
            "C:/Library/Jujutsu Kaisen/Season 1/S01E01 - Ryomen Sukuna.mkv",
          original: "S01E01 - Ryomen Sukuna.mkv",
          detectedSeason: 1,
          numberingConfidence: "high",
        },
        {
          fullPath: "C:/Library/Attack on Titan/Season 1/S01E01 - To You.mkv",
          original: "S01E01 - To You.mkv",
          detectedSeason: 1,
          numberingConfidence: "high",
        },
      ],
    },
  };
  const both = buildSelectedLibraryPreview(
    preview,
    preview.scanResult.rows.map((r) => r.fullPath),
    false,
  );
  assert.equal(both.scanResult.title, "");
  const single = buildSelectedLibraryPreview(
    preview,
    ["C:/Library/Jujutsu Kaisen/Season 1/S01E01 - Ryomen Sukuna.mkv"],
    false,
  );
  assert.equal(single.scanResult.title, "Jujutsu Kaisen");
  assert.equal(
    deriveSelectedLibraryTitle(
      [
        {
          fullPath:
            "C:/Anime/Jujutsu Kaisen/Season 1/S01E01 - Ryomen Sukuna.mkv",
          original: "S01E01 - Ryomen Sukuna.mkv",
        },
      ],
      "C:/Anime/Jujutsu Kaisen/Season 1",
      "Season 1",
    ),
    "Jujutsu Kaisen",
  );
});
test("derives series title for 4-digit year-based season folders like Naruto and One Piece", () => {
  assert.equal(
    deriveSelectedLibraryTitle(
      [
        {
          fullPath:
            "C:/Anime/Naruto/Season 2002/S2002E01 - Enter Naruto Uzumaki!.mkv",
          original: "S2002E01 - Enter Naruto Uzumaki!.mkv",
        },
        {
          fullPath: "C:/Anime/Naruto/Season 2003/S2003E01 - Next.mkv",
          original: "S2003E01 - Next.mkv",
        },
      ],
      "C:/Anime/Naruto",
      "Naruto",
    ),
    "Naruto",
  );
  assert.equal(
    deriveSelectedLibraryTitle(
      [
        {
          fullPath: "C:/Anime/One Piece/Season 1999/S1999E01 - I'm Luffy!.mkv",
          original: "S1999E01 - I'm Luffy!.mkv",
        },
        {
          fullPath: "C:/Anime/One Piece/Season 2000/S2000E01 - Usopp.mkv",
          original: "S2000E01 - Usopp.mkv",
        },
      ],
      "C:/Anime/One Piece",
      "One Piece",
    ),
    "One Piece",
  );
});
