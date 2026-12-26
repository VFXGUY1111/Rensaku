import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPostOrganizationLibrarySelection,
  buildRefreshedLibrarySelection,
  buildSelectedLibraryPreview,
  canUndoLibraryOrganizationForRoot,
  createLibraryPreviewWatcherCoordinator,
  deriveSelectedLibraryTitle,
  enrichLibraryRows,
  formatLibraryFolderLabel,
  hasLibraryRowEvidence,
  groupLibraryRows,
  libraryActionBlocked,
  libraryGroupFullPath,
  libraryRootFolderLabel,
  mergeRefreshedLibrarySelection,
  normalizeLibraryPath,
  organizationUndoSelectionPaths,
  preserveReadOnlyLibraryNames,
  recursivePreviewCanvasClass,
  resolveOrganizationUndoVideoPaths,
  sameLibraryPath,
  shouldApplyEpisodeRangeValidation,
  shouldShowRowSourceContext,
  selectedLibrarySourceFolders,
  buildLibraryOrganizationDiagnosticEntry,
  formatLibraryOrganizationFailureMessage,
  formatLibraryOrganizationRecoveryWarning,
  formatLibraryOrganizationUndoFailureMessage,
  formatLibraryOrganizationUndoRecoveryWarning,
  formatLibraryOrganizationUndoSuccessMessage,
  sanitizeLibraryOrganizationError,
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

test("normalizes Windows, POSIX, and UNC library paths without collisions", () => {
  assert.equal(normalizeLibraryPath("C:\\Show\\A.mkv"), "c:/show/a.mkv");
  assert.equal(normalizeLibraryPath("c:/Show//A.mkv/"), "c:/show/a.mkv");
  assert.equal(normalizeLibraryPath("C:\\"), "c:/");
  assert.equal(normalizeLibraryPath("C:///"), "c:/");
  assert.equal(
    normalizeLibraryPath("\\\\NAS\\Show\\A.mkv"),
    "//nas/show/a.mkv",
  );
  assert.equal(
    normalizeLibraryPath("\\\\NAS\\Show\\\\A.mkv\\"),
    "//nas/show/a.mkv",
  );
  assert.equal(normalizeLibraryPath("/NAS/Show/A.mkv"), "/nas/show/a.mkv");
  assert.equal(normalizeLibraryPath("///NAS/Show/A.mkv"), "/nas/show/a.mkv");
  assert.equal(normalizeLibraryPath("/"), "/");
  assert.notEqual(
    normalizeLibraryPath("C:\\Show\\A.mkv"),
    normalizeLibraryPath("\\\\NAS\\Show\\A.mkv"),
  );
  assert.notEqual(
    normalizeLibraryPath("\\\\NAS\\Show\\A.mkv"),
    normalizeLibraryPath("/NAS/Show/A.mkv"),
  );
  assert.equal(sameLibraryPath("C:\\Anime\\Show\\", "c:/anime//show"), true);
  assert.equal(
    sameLibraryPath("\\\\NAS\\Anime\\Show", "/NAS/Anime/Show"),
    false,
  );
  assert.equal(sameLibraryPath("", ""), false);
});

test("canUndoLibraryOrganizationForRoot enforces root match and recovery lockout", () => {
  assert.equal(
    canUndoLibraryOrganizationForRoot(
      {
        available: true,
        recoveryUnresolved: false,
        root: "C:\\Anime\\ShowA",
      },
      "c:/anime//showa/",
    ),
    true,
  );
  assert.equal(
    canUndoLibraryOrganizationForRoot(
      {
        available: true,
        recoveryUnresolved: false,
        root: "C:\\Anime\\ShowA",
      },
      "C:\\Anime\\ShowB",
    ),
    false,
  );
  assert.equal(
    canUndoLibraryOrganizationForRoot(
      {
        available: true,
        recoveryUnresolved: true,
        root: "C:\\Anime\\ShowA",
      },
      "C:\\Anime\\ShowA",
    ),
    false,
  );
  assert.equal(
    canUndoLibraryOrganizationForRoot(
      { available: false, recoveryUnresolved: false, root: "C:\\Anime\\ShowA" },
      "C:\\Anime\\ShowA",
    ),
    false,
  );
});

test("mergeRefreshedLibrarySelection preserves user edits, checkboxes, and absolutes while updating disk fields", () => {
  const preview = {
    root: "C:/Anime",
    summary: { videosFound: 3, subtitlesFound: 2 },
    evidence: [
      {
        fullPath: "C:/Anime/Season 01/E01.mkv",
        relativeDirectory: "Season 01",
        folderKind: "season",
        detectedFolderSeason: 1,
        scanWarning: "Updated warning",
      },
      {
        fullPath: "C:/Anime/Season 01/E02.mkv",
        relativeDirectory: "Season 01",
        folderKind: "season",
        detectedFolderSeason: 1,
      },
      {
        fullPath: "C:/Anime/Season 01/E04.mkv",
        relativeDirectory: "Season 01",
        folderKind: "season",
        detectedFolderSeason: 1,
      },
    ],
    scanResult: {
      rows: [
        {
          fullPath: "C:/Anime/Season 01/E01.mkv",
          original: "E01.mkv",
          episodeTitle: "Disk Title",
          subtitleSidecars: [{ fullPath: "C:/Anime/Season 01/E01.en.srt" }],
        },
        {
          fullPath: "C:/Anime/Season 01/E02.mkv",
          original: "E02.mkv",
          episodeTitle: "Episode 2",
          subtitleSidecars: [],
        },
        {
          fullPath: "C:/Anime/Season 01/E04.mkv",
          original: "E04.mkv",
          episodeTitle: "Episode 4",
          subtitleSidecars: [{ fullPath: "C:/Anime/Season 01/E04.en.srt" }],
        },
      ],
      subtitleMatched: 2,
      subtitleUnmatched: 0,
    },
  };
  const currentRows = [
    {
      fullPath: "c:\\anime\\season 01\\e01.mkv",
      original: "E01.mkv",
      included: false,
      episodeTitle: "Manually Edited Title",
      absoluteEpisode: 25,
      absoluteEpisodeEnd: 26,
      absoluteEpisodeSource: "provider",
      newName: "Show S01E01 - Manually Edited Title.mkv",
      subtitleSidecars: [],
      scanWarning: "Old warning",
    },
    {
      fullPath: "C:/Anime/Season 01/E02.mkv",
      original: "E02.mkv",
      included: true,
      episodeTitle: "Loaded Provider Title",
      absoluteEpisode: 27,
      absoluteEpisodeSource: "derived",
      newName: "Show S01E02 - Loaded Provider Title.mkv",
      subtitleSidecars: [],
    },
    {
      fullPath: "C:/Anime/Season 01/E03.mkv",
      original: "E03.mkv",
      included: true,
      episodeTitle: "Deleted Episode",
      newName: "Deleted.mkv",
      subtitleSidecars: [],
    },
  ];
  const merged = mergeRefreshedLibrarySelection(
    preview,
    currentRows,
    currentRows.map((row) => row.fullPath),
    ["season 01"],
    false,
  );
  assert.deepEqual(
    merged.scanResult.rows.map((row) => row.original),
    ["E01.mkv", "E02.mkv", "E04.mkv"],
  );
  const [e01, e02, e04] = merged.scanResult.rows;
  assert.equal(e01.included, false);
  assert.equal(e01.episodeTitle, "Manually Edited Title");
  assert.equal(e01.absoluteEpisode, 25);
  assert.equal(e01.absoluteEpisodeEnd, 26);
  assert.equal(e01.absoluteEpisodeSource, "provider");
  assert.equal(e01.newName, "Show S01E01 - Manually Edited Title.mkv");
  assert.equal(e01.scanWarning, "Updated warning");
  assert.deepEqual(e01.subtitleSidecars, [
    {
      fullPath: "C:/Anime/Season 01/E01.en.srt",
      original: "",
      language: "und",
      flags: "",
      newName: "Show S01E01 - Manually Edited Title.und.srt",
    },
  ]);
  assert.equal(e02.included, true);
  assert.equal(e02.episodeTitle, "Loaded Provider Title");
  assert.equal(e02.absoluteEpisode, 27);
  assert.equal(e02.absoluteEpisodeSource, "derived");
  assert.equal(e04.included, true);
  assert.equal(e04.newName, "E04.mkv");
  assert.equal(e04.episodeTitle, "Episode 4");
});

test("resolveOrganizationUndoVideoPaths retains unchanged saved videos alongside restored moves", () => {
  const preview = selectionPreview();
  const paths = resolveOrganizationUndoVideoPaths(
    preview,
    [
      { targetPath: "c:/anime/s1/e01.mkv" },
      { targetPath: "C:/Anime/S1/E01.en.ass" },
    ],
    ["C:/Anime/S1/E01.mkv", "C:/Anime/S2/E01.mkv", "C:/Anime/missing.mkv"],
  );
  assert.deepEqual(paths, ["c:/anime/s1/e01.mkv", "C:/Anime/S2/E01.mkv"]);
});

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("watcher coordinator serializes Root A start followed by Clear list", async () => {
  const calls = [];
  let backendWatcher = "";
  const rootAStarted = createDeferred();
  const rootADeferred = createDeferred();
  const coordinator = createLibraryPreviewWatcherCoordinator({
    start: (root) => {
      calls.push(`start:${root}:begin`);
      if (root === "C:/RootA") {
        rootAStarted.resolve();
        return rootADeferred.promise.then(() => {
          backendWatcher = root;
          calls.push(`start:${root}:end`);
        });
      }
      backendWatcher = root;
      calls.push(`start:${root}:end`);
      return Promise.resolve();
    },
    stop: () => {
      calls.push("stop:begin");
      backendWatcher = "";
      calls.push("stop:end");
      return Promise.resolve();
    },
  });

  const pStartA = coordinator.syncStart(1, "C:/RootA");
  await rootAStarted.promise;
  const pStop = coordinator.syncStop(2);
  assert.deepEqual(coordinator.getState(), {
    latestSession: 2,
    desiredRoot: "",
  });
  assert.deepEqual(calls, ["start:C:/RootA:begin"]);

  rootADeferred.resolve();
  const [resA, resStop] = await Promise.all([pStartA, pStop]);
  assert.deepEqual(resA, { applied: false, stale: true, ok: false });
  assert.deepEqual(resStop, { applied: true, stale: false, ok: true });
  assert.equal(backendWatcher, "");
  assert.deepEqual(calls, [
    "start:C:/RootA:begin",
    "start:C:/RootA:end",
    "stop:begin",
    "stop:end",
  ]);
});

test("watcher coordinator serializes Root A start followed by Root B start", async () => {
  const calls = [];
  let backendWatcher = "";
  const rootAStarted = createDeferred();
  const rootADeferred = createDeferred();
  const rootBDeferred = createDeferred();
  const coordinator = createLibraryPreviewWatcherCoordinator({
    start: (root) => {
      calls.push(`start:${root}:begin`);
      if (root === "C:/RootA") {
        rootAStarted.resolve();
        return rootADeferred.promise.then(() => {
          backendWatcher = root;
          calls.push(`start:${root}:end`);
        });
      }
      return rootBDeferred.promise.then(() => {
        backendWatcher = root;
        calls.push(`start:${root}:end`);
      });
    },
    stop: () => {
      backendWatcher = "";
      return Promise.resolve();
    },
  });

  const pA = coordinator.syncStart(1, "C:/RootA");
  await rootAStarted.promise;
  const pB = coordinator.syncStart(2, "C:/RootB");
  assert.deepEqual(calls, ["start:C:/RootA:begin"]);

  rootADeferred.resolve();
  rootBDeferred.resolve();
  const [resA, resB] = await Promise.all([pA, pB]);
  assert.equal(resA.stale, true);
  assert.equal(resB.ok, true);
  assert.equal(backendWatcher, "C:/RootB");
  assert.deepEqual(calls, [
    "start:C:/RootA:begin",
    "start:C:/RootA:end",
    "start:C:/RootB:begin",
    "start:C:/RootB:end",
  ]);
});

test("watcher coordinator skips intermediate root on rapid A -> B -> C switch", async () => {
  const calls = [];
  let backendWatcher = "";
  const rootAStarted = createDeferred();
  const rootADeferred = createDeferred();
  const coordinator = createLibraryPreviewWatcherCoordinator({
    start: (root) => {
      calls.push(`start:${root}`);
      if (root === "C:/RootA") {
        rootAStarted.resolve();
        return rootADeferred.promise.then(() => {
          backendWatcher = root;
        });
      }
      backendWatcher = root;
      return Promise.resolve();
    },
    stop: () => {
      calls.push("stop");
      backendWatcher = "";
      return Promise.resolve();
    },
  });

  const pA = coordinator.syncStart(1, "C:/RootA");
  await rootAStarted.promise;
  const pB = coordinator.syncStart(2, "C:/RootB");
  const pC = coordinator.syncStart(3, "C:/RootC");
  assert.deepEqual(calls, ["start:C:/RootA"]);

  rootADeferred.resolve();
  const [resA, resB, resC] = await Promise.all([pA, pB, pC]);
  assert.equal(resA.stale, true);
  assert.equal(resB.stale, true);
  assert.equal(resC.ok, true);
  assert.equal(backendWatcher, "C:/RootC");
  assert.deepEqual(calls, ["start:C:/RootA", "start:C:/RootC"]);
});

test("watcher coordinator rejects obsolete sessions without calling backend", async () => {
  const calls = [];
  const coordinator = createLibraryPreviewWatcherCoordinator({
    start: (root) => {
      calls.push(`start:${root}`);
      return Promise.resolve();
    },
    stop: () => {
      calls.push("stop");
      return Promise.resolve();
    },
  });

  await coordinator.syncStart(2, "C:/RootB");
  const staleStart = await coordinator.syncStart(1, "C:/RootA");
  const staleStop = await coordinator.syncStop(1);
  assert.deepEqual(staleStart, { applied: false, stale: true, ok: false });
  assert.deepEqual(staleStop, { applied: false, stale: true, ok: false });
  assert.deepEqual(coordinator.getState(), {
    latestSession: 2,
    desiredRoot: "C:/RootB",
  });
  assert.deepEqual(calls, ["start:C:/RootB"]);
});

test("watcher coordinator recovers after active and stale start rejections", async () => {
  let backendWatcher = "";
  const staleStarted = createDeferred();
  const staleDeferred = createDeferred();
  const coordinator = createLibraryPreviewWatcherCoordinator({
    start: (root) => {
      if (root === "C:/FailActive") {
        return Promise.reject(new Error("watcher limit"));
      }
      if (root === "C:/FailStale") {
        staleStarted.resolve();
        return staleDeferred.promise;
      }
      backendWatcher = root;
      return Promise.resolve();
    },
    stop: () => {
      backendWatcher = "";
      return Promise.resolve();
    },
  });

  const failedActive = await coordinator.syncStart(1, "C:/FailActive");
  assert.equal(failedActive.applied, true);
  assert.equal(failedActive.stale, false);
  assert.equal(failedActive.ok, false);
  assert.match(String(failedActive.error), /watcher limit/);

  const recovered = await coordinator.syncStart(2, "C:/Good");
  assert.equal(recovered.ok, true);
  assert.equal(backendWatcher, "C:/Good");

  const stalePromise = coordinator.syncStart(3, "C:/FailStale");
  await staleStarted.promise;
  const nextPromise = coordinator.syncStart(4, "C:/Final");
  staleDeferred.reject(new Error("obsolete failure"));
  const [staleResult, nextResult] = await Promise.all([
    stalePromise,
    nextPromise,
  ]);
  assert.deepEqual(staleResult, { applied: false, stale: true, ok: false });
  assert.equal(nextResult.ok, true);
  assert.equal(backendWatcher, "C:/Final");
  assert.deepEqual(coordinator.getState(), {
    latestSession: 4,
    desiredRoot: "C:/Final",
  });
});

test("watcher coordinator reconciles backend transaction watcher restarts", async () => {
  let backendWatcher = "";
  const coordinator = createLibraryPreviewWatcherCoordinator({
    start: (root) => {
      backendWatcher = root;
      return Promise.resolve();
    },
    stop: () => {
      backendWatcher = "";
      return Promise.resolve();
    },
  });

  await coordinator.syncStop(2);
  // Simulate backend Execute/Undo restoreOrganizationWatchers restarting Root A.
  backendWatcher = "C:/RootA";
  const stoppedAgain = await coordinator.reconcileCurrent();
  assert.equal(stoppedAgain.ok, true);
  assert.equal(backendWatcher, "");

  await coordinator.syncStart(3, "C:/RootB");
  // Simulate backend restoring obsolete Root A over active Root B.
  backendWatcher = "C:/RootA";
  const restoredB = await coordinator.reconcileCurrent();
  assert.equal(restoredB.ok, true);
  assert.equal(backendWatcher, "C:/RootB");
});

test("watcher coordinator skips stale reconciliation when another switch overlaps", async () => {
  const calls = [];
  let backendWatcher = "";
  const rootAStarted = createDeferred();
  const rootADeferred = createDeferred();
  const coordinator = createLibraryPreviewWatcherCoordinator({
    start: (root) => {
      calls.push(`start:${root}`);
      if (root === "C:/RootA") {
        rootAStarted.resolve();
        return rootADeferred.promise.then(() => {
          backendWatcher = root;
        });
      }
      backendWatcher = root;
      return Promise.resolve();
    },
    stop: () => {
      calls.push("stop");
      backendWatcher = "";
      return Promise.resolve();
    },
  });

  const pA = coordinator.syncStart(1, "C:/RootA");
  await rootAStarted.promise;
  const pStop2 = coordinator.syncStop(2);
  const pReconcile2 = coordinator.reconcileCurrent();
  const pC = coordinator.syncStart(3, "C:/RootC");
  assert.deepEqual(calls, ["start:C:/RootA"]);

  rootADeferred.resolve();
  const [resA, resStop2, resReconcile2, resC] = await Promise.all([
    pA,
    pStop2,
    pReconcile2,
    pC,
  ]);
  assert.equal(resA.stale, true);
  assert.equal(resStop2.stale, true);
  assert.equal(resReconcile2.stale, true);
  assert.equal(resC.ok, true);
  assert.equal(backendWatcher, "C:/RootC");
  assert.deepEqual(calls, ["start:C:/RootA", "start:C:/RootC"]);
});

test("mergeRefreshedLibrarySelection drops deleted same-folder subtitles, keeps external ones, and preserves languages", () => {
  const preview = {
    root: "C:/Anime",
    summary: { videosFound: 1, subtitlesFound: 2 },
    evidence: [
      {
        fullPath: "C:/Anime/Season 01/E01.mkv",
        relativeDirectory: "Season 01",
      },
    ],
    scanResult: {
      rows: [
        {
          fullPath: "C:/Anime/Season 01/E01.mkv",
          original: "E01.mkv",
          subtitleSidecars: [
            {
              original: "E01_Track02.ass",
              newName: "E01.und.ass",
              fullPath: "C:/Anime/Season 01/E01_Track02.ass",
              language: "und",
              matched: true,
            },
            {
              original: "E01_New.srt",
              newName: "E01.und.srt",
              fullPath: "C:/Anime/Season 01/E01_New.srt",
              language: "und",
              matched: true,
            },
            {
              original: "E01.ja.srt",
              newName: "E01.ja.srt",
              fullPath: "C:/Anime/Season 01/E01.ja.srt",
              language: "ja",
              matched: true,
            },
          ],
        },
      ],
      subtitleMatched: 3,
      subtitleUnmatched: 0,
    },
  };
  const currentRows = [
    {
      fullPath: "C:/Anime/Season 01/E01.mkv",
      original: "E01.mkv",
      newName: "Show S01E01.mkv",
      included: true,
      subtitleSidecars: [
        {
          original: "E01_Deleted.srt",
          newName: "Show S01E01.en.srt",
          fullPath: "C:/Anime/Season 01/E01_Deleted.srt",
          language: "en",
          matched: true,
        },
        {
          original: "E01_Track02.ass",
          newName: "Show S01E01.pt-br.ass",
          fullPath: "C:/Anime/Season 01/E01_Track02.ass",
          language: "pt-br",
          matched: true,
        },
        {
          original: "E01_Ext.ass",
          newName: "Show S01E01.it.ass",
          fullPath: "D:/Subs/E01_Ext.ass",
          language: "it",
          matched: true,
        },
      ],
    },
  ];
  const merged = mergeRefreshedLibrarySelection(
    preview,
    currentRows,
    ["C:/Anime/Season 01/E01.mkv"],
    ["season 01"],
    false,
    "en",
  );
  assert.deepEqual(
    merged.scanResult.rows[0].subtitleSidecars.map((s) => [
      s.original,
      s.language,
      s.newName,
    ]),
    [
      ["E01_Track02.ass", "pt-br", "Show S01E01.pt-br.ass"],
      ["E01_New.srt", "en", "Show S01E01.en.srt"],
      ["E01.ja.srt", "ja", "Show S01E01.ja.srt"],
      ["E01_Ext.ass", "it", "Show S01E01.it.ass"],
    ],
  );
  assert.equal(merged.scanResult.subtitleMatched, 4);
});

test("fresh manual library selection keeps subtitles independently of prior ignore state", () => {
  const preview = {
    root: "C:/FolderB",
    summary: { videosFound: 1, subtitlesFound: 1 },
    evidence: [{ fullPath: "C:/FolderB/E01.mkv", relativeDirectory: "." }],
    scanResult: {
      rows: [
        {
          fullPath: "C:/FolderB/E01.mkv",
          original: "E01.mkv",
          subtitleSidecars: [
            {
              original: "E01.en.srt",
              fullPath: "C:/FolderB/E01.en.srt",
              language: "en",
              matched: true,
            },
          ],
        },
      ],
      subtitleMatched: 1,
      subtitleUnmatched: 0,
    },
  };
  const selected = buildSelectedLibraryPreview(
    preview,
    ["C:/FolderB/E01.mkv"],
    false,
  );
  assert.equal(selected.scanResult.subtitleMatched, 1);
  assert.equal(selected.scanResult.rows[0].subtitleSidecars.length, 1);
  assert.equal(
    subtitleStateAfterLibraryRefresh(
      false,
      false,
      selected.scanResult.subtitleMatched,
    ),
    "pending",
  );
});
test("sanitizes Windows, UNC, POSIX, and temp paths while preserving OS error reasons", () => {
  assert.equal(
    sanitizeLibraryOrganizationError(
      "Error: lstat D:\\Users\\Alice\\My Hero Academia\\Ep 01.mkv: Access is denied.",
    ),
    "lstat Ep 01.mkv: Access is denied.",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "rename \\\\NAS\\Anime Share\\Show\\Ep 01.mkv \\\\NAS\\Anime Share\\Show\\.aniloom-transaction-deadbeef-0-0.tmp: permission denied",
    ),
    "rename Ep 01.mkv temporary staging file: permission denied",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "open /home/alice/My Anime/Ep 02.mkv: no such file or directory",
    ),
    "open Ep 02.mkv: no such file or directory",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "remove .aniloom-transaction-a1b2c3-0-0.tmp: resource busy",
    ),
    "remove temporary staging file: resource busy",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "https://example.com/a/b and read/write failed",
    ),
    "https://example.com/a/b and read/write failed",
  );
});

test("formats Fix B execution failures without duplicate restoration text or bad punctuation", () => {
  assert.equal(
    formatLibraryOrganizationFailureMessage({
      rollbackComplete: true,
      rolledBack: ["C:\\Show\\Ep 01.mkv"],
      message:
        "Could not apply file changes (Ep 01.mkv: Access is denied). All original files were restored.",
    }),
    "Could not apply file changes (Ep 01.mkv: Access is denied). All original files were restored.",
  );
  assert.equal(
    formatLibraryOrganizationFailureMessage({
      rollbackComplete: true,
      rolledBack: ["C:\\Show\\Ep 01.mkv"],
      message: "Ep 01.mkv is locked by another process",
    }),
    "Ep 01.mkv is locked by another process. All original files were restored.",
  );
  assert.equal(
    formatLibraryOrganizationFailureMessage({
      rollbackComplete: true,
      rolledBack: [],
      message: "source is unavailable: Ep 01.mkv",
    }),
    "source is unavailable: Ep 01.mkv. No files were changed.",
  );
  assert.equal(
    formatLibraryOrganizationFailureMessage(
      null,
      new Error(
        "lstat C:\\Users\\Alice\\Show\\Ep 01.mkv: The system cannot find the file specified.",
      ),
    ),
    "Could not apply file changes: lstat Ep 01.mkv: The system cannot find the file specified.",
  );
  assert.equal(
    formatLibraryOrganizationRecoveryWarning({
      rollbackComplete: false,
      rollbackFailures: [{ sourcePath: "C:\\Show\\Ep 01.mkv" }],
      leftoverTemporaryPaths: ["C:\\Show\\.aniloom-transaction-1-0-0.tmp"],
    }),
    "Automatic recovery did not finish (1 file could not be restored, 1 temporary recovery file remains). Do not start another organization operation.",
  );
});

test("formats Undo failures and builds sanitized diagnostic entries", () => {
  assert.equal(
    formatLibraryOrganizationUndoFailureMessage({
      recoveryComplete: true,
      message:
        "Could not undo file changes (Ep 01.mkv: Access is denied). Your organized files were restored.",
    }),
    "Could not undo file changes (Ep 01.mkv: Access is denied). Your organized files were restored.",
  );
  assert.equal(
    formatLibraryOrganizationUndoFailureMessage(
      null,
      new Error("Error: target already exists: C:\\Show\\Ep 01.mkv"),
    ),
    "Could not undo file changes: target already exists: Ep 01.mkv.",
  );
  assert.equal(
    formatLibraryOrganizationUndoRecoveryWarning({
      recoveryComplete: false,
      recoveryFailures: [{ sourcePath: "C:\\Show\\Ep 01.mkv" }],
      leftoverTemporaryPaths: [],
    }),
    "Automatic Undo recovery did not finish (1 file could not be recovered). Do not start another organization operation.",
  );
  assert.deepEqual(
    buildLibraryOrganizationDiagnosticEntry({
      operation: "Recover library organization",
      conflictBehavior: "stop",
      result: {
        rollbackComplete: false,
        rollbackFailures: [
          {
            sourcePath: "C:\\Users\\Alice\\Show\\Ep 01.mkv",
            error: "rollback destination is occupied",
          },
        ],
        message:
          "Could not apply file changes (Ep 01.mkv: Access is denied), and automatic recovery was incomplete.",
      },
    }),
    {
      operation: "Recover library organization",
      originalFile: "Ep 01.mkv",
      conflictBehavior: "stop",
      reason:
        "Could not apply file changes (Ep 01.mkv: Access is denied), and automatic recovery was incomplete.",
    },
  );
  assert.deepEqual(
    buildLibraryOrganizationDiagnosticEntry({
      operation: "Organize library files",
      error: new Error(
        "Error: lstat D:\\Users\\Alice\\Ep 02.mkv: permission denied",
      ),
      conflictBehavior: "skip",
    }),
    {
      operation: "Organize library files",
      conflictBehavior: "skip",
      reason: "lstat Ep 02.mkv: permission denied",
    },
  );
});
test("Finding 1: handles parenthesized paths, prose after filenames, arbitrary extensions, spaces, and URLs", () => {
  assert.equal(
    sanitizeLibraryOrganizationError(
      "Could not apply file changes (C:\\Users\\Alice\\Show\\Ep 01.mkv). Read/write error.",
    ),
    "Could not apply file changes (Ep 01.mkv). Read/write error.",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "open C:\\Users\\Alice\\Show\\Ep 01.mkv. Read/write error.",
    ),
    "open Ep 01.mkv. Read/write error.",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "open /home/alice/Show/Ep 01.mkv Read/write error.",
    ),
    "open Ep 01.mkv Read/write error.",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "rename C:\\Users\\Alice\\Show\\Ep 01.mkv failed (exit 1) / retry",
    ),
    "rename Ep 01.mkv failed (exit 1) / retry",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "rename /home/alice/Show/Ep 01.mkv failed (exit 1) / retry",
    ),
    "rename Ep 01.mkv failed (exit 1) / retry",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "Could not apply file changes (C:\\Users\\Alice\\Show (2024)\\Ep 01 (1080p).mkv). Read/write error.",
    ),
    "Could not apply file changes (Ep 01 (1080p).mkv). Read/write error.",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "rename \\\\NAS-01\\My Anime Share\\Show (2024)\\Ep 01.mkv \\\\NAS-01\\My Anime Share\\Show (2024)\\.aniloom-transaction-deadbeef-0-0.tmp: Access is denied.",
    ),
    "rename Ep 01.mkv temporary staging file: Access is denied.",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "open /home/alice/My Anime/Show (2024)/Ep 01 (1080p).mkv: permission denied",
    ),
    "open Ep 01 (1080p).mkv: permission denied",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "mkdir C:\\Users\\Alice\\Show\\Season 01 and /home/alice/Show/Season 02: permission denied",
    ),
    "mkdir Season 01 and Season 02: permission denied",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "open C:\\Users\\Alice\\Show\\custom.nfo failed (exit 1) / retry",
    ),
    "open custom.nfo failed (exit 1) / retry",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "Could not apply file changes (C:\\Users\\Alice\\Show\\Season 01). Read/write error.",
    ),
    "Could not apply file changes (Season 01). Read/write error.",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "Could not apply file changes (C:\\Users\\Alice\\Show\\.aniloom-transaction-1-0-0.tmp). Read/write failed.",
    ),
    "Could not apply file changes (temporary staging file). Read/write failed.",
  );
  assert.equal(
    sanitizeLibraryOrganizationError(
      "outer wrapper: stage Ep 01.mkv: lstat C:\\Users\\Alice\\Dr. Stone\\Ep 01.mkv: permission denied (https://example.com/a/b)",
    ),
    "outer wrapper: stage Ep 01.mkv: lstat Ep 01.mkv: permission denied (https://example.com/a/b)",
  );
});

test("Finding 2 & wording: sanitizes Undo success cleanup warnings and avoids false restoration/prefix matches", () => {
  assert.equal(
    formatLibraryOrganizationUndoSuccessMessage({
      message:
        "Organization was undone successfully. (directory cleanup warnings: remove empty directory C:\\Users\\Alice\\Show\\Season 01: Access is denied)",
    }),
    "Organization was undone successfully. (directory cleanup warnings: remove empty directory Season 01: Access is denied)",
  );
  assert.equal(
    formatLibraryOrganizationUndoSuccessMessage(null),
    "Organization was undone successfully.",
  );
  assert.equal(
    formatLibraryOrganizationFailureMessage(
      null,
      new Error("organization transaction has already been executed"),
    ),
    "Could not apply file changes: organization transaction has already been executed.",
  );
  assert.equal(
    formatLibraryOrganizationFailureMessage({
      rollbackComplete: true,
      rolledBack: ["C:\\Show\\The Restored Hero - 01.mkv"],
      message:
        "Could not apply file changes (The Restored Hero - 01.mkv: locked)",
    }),
    "Could not apply file changes (The Restored Hero - 01.mkv: locked). All original files were restored.",
  );
});
