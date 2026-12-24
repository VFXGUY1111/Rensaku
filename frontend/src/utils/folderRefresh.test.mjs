import test from "node:test";
import assert from "node:assert/strict";
import {
  applyDetectedSubtitlePreference,
  folderOrganizationTemplateError,
  hasPendingFolderOrganization,
  hasWatchedFolderContentsChanged,
  mergeFolderRows,
  normalizeFolderPath,
  DIRECT_UNDO_WATCHER_RESTART_ERROR_PREFIX,
  directUndoRestoredStatus,
  isDirectUndoWatcherRestartError,
  renderOrganizedDestination,
  isEmptySubtitleFolderError,
  resolveOrganizedRelativeSegments,
} from "./folderRefresh.js";

test("normalizes Windows paths case-insensitively", () => {
  assert.equal(
    normalizeFolderPath("C:\\Anime\\Show E01.mkv"),
    "c:/anime/show e01.mkv",
  );
});

test("preserves checkbox and edited title state for unchanged files", () => {
  const current = [
    {
      original: "Show E01.mkv",
      newName: "Show S01 E01 - Custom title.mkv",
      fullPath: "C:\\Anime\\Show E01.mkv",
      included: false,
      episode: 1,
      detectedEpisode: 1,
      episodeTitle: "Custom title",
    },
  ];

  const scanned = [
    {
      original: "Show E01.mkv",
      newName: "Show E01.mkv",
      fullPath: "c:\\anime\\show e01.mkv",
      included: true,
      episode: 1,
      detectedEpisode: 1,
      episodeTitle: "Episode 1",
    },
  ];

  const merged = mergeFolderRows(current, scanned);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].included, false);
  assert.equal(merged[0].episodeTitle, "Custom title");
});

test("treats an externally renamed path as a new file", () => {
  const current = [
    {
      original: "Show E05 - Wrong.mkv.mkv",
      newName: "old preview.mkv",
      fullPath: "C:\\Anime\\Show E05 - Wrong.mkv.mkv",
      included: false,
      episode: 5,
      detectedEpisode: 5,
      episodeTitle: "Wrong mkv",
    },
  ];

  const scanned = [
    {
      original: "Show E05 - Correct.mkv",
      newName: "Show E05 - Correct.mkv",
      fullPath: "C:\\Anime\\Show E05 - Correct.mkv",
      included: true,
      episode: 5,
      detectedEpisode: 5,
      episodeTitle: "Correct",
    },
  ];

  const merged = mergeFolderRows(current, scanned);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].included, true);
  assert.equal(merged[0].episodeTitle, "Correct");
  assert.equal(merged[0].newName, "Show E05 - Correct.mkv");
});

test("adds new files and removes deleted files", () => {
  const current = [
    {
      original: "Deleted E01.mkv",
      newName: "Deleted E01.mkv",
      fullPath: "C:\\Anime\\Deleted E01.mkv",
      included: true,
      episode: 1,
      detectedEpisode: 1,
      episodeTitle: "Episode 1",
    },
  ];

  const scanned = [
    {
      original: "Added E02.mkv",
      newName: "Added E02.mkv",
      fullPath: "C:\\Anime\\Added E02.mkv",
      included: true,
      episode: 2,
      detectedEpisode: 2,
      episodeTitle: "Episode 2",
    },
  ];

  const merged = mergeFolderRows(current, scanned);

  assert.deepEqual(
    merged.map((row) => row.original),
    ["Added E02.mkv"],
  );
});

test("preserves external-directory matched subtitle sidecars during folder refresh", () => {
  const sidecar = {
    original: "Show S01E01_Track05.ass",
    newName: "Show S01E01.en.ass",
    fullPath: "C:\\Subs\\Show S01E01_Track05.ass",
    language: "en",
    matched: true,
  };
  const merged = mergeFolderRows(
    [
      {
        original: "Show S01E01.mkv",
        newName: "Show S01E01.mkv",
        fullPath: "C:\\Anime\\Show S01E01.mkv",
        included: true,
        episode: 1,
        subtitleSidecars: [sidecar],
      },
    ],
    [
      {
        original: "Show S01E01.mkv",
        newName: "Show S01E01.mkv",
        fullPath: "C:\\Anime\\Show S01E01.mkv",
        included: true,
        episode: 1,
      },
    ],
  );
  assert.equal(merged[0].subtitleSidecars.length, 1);
  assert.equal(merged[0].subtitleSidecars[0].language, "en");
  assert.equal(
    merged[0].subtitleSidecars[0].fullPath,
    "C:\\Subs\\Show S01E01_Track05.ass",
  );
});

test("preserves ignored detected subtitles across refresh", () => {
  const refreshed = applyDetectedSubtitlePreference(
    [
      {
        fullPath: "C:\\Anime\\Show S01E01.mkv",
        subtitleSidecars: [
          {
            original: "Show S01E01.en.ass",
            fullPath: "C:\\Anime\\Show S01E01.en.ass",
            matched: true,
          },
        ],
      },
    ],
    true,
  );
  assert.deepEqual(refreshed[0].subtitleSidecars, []);
});

test("keeps detected subtitles when ignore preference is off", () => {
  const rows = [
    { fullPath: "show.mkv", subtitleSidecars: [{ original: "show.ass" }] },
  ];
  assert.equal(applyDetectedSubtitlePreference(rows, false), rows);
});

test("renders the resolved destination without duplicating the selected series folder", () => {
  assert.equal(
    renderOrganizedDestination("{series_title}/Season {season:02}", {
      title: "Jujutsu Kaisen",
      season: 2,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath: "D:\\Test\\Jujutsu Kaisen\\Jujutsu Kaisen E01.mkv",
        },
      ],
    }),
    "Jujutsu Kaisen/Season 02",
  );
});

test("includes the series folder when the selected folder has another name", () => {
  assert.equal(
    renderOrganizedDestination("{series_title}/Season {season:02}", {
      title: "Jujutsu Kaisen",
      season: 2,
      provider: "TVmaze",
      rows: [
        { included: true, fullPath: "D:\\Test\\Downloads\\Episode 01.mkv" },
      ],
    }),
    "Downloads/Jujutsu Kaisen/Season 02",
  );
});

test("detects move-only organization when filenames already match", () => {
  assert.equal(
    hasPendingFolderOrganization("{series_title}/Season {season:02}", {
      title: "Jujutsu Kaisen",
      season: 2,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath: "D:\\Test\\Jujutsu Kaisen\\Jujutsu Kaisen S02 E01.mkv",
        },
      ],
    }),
    true,
  );
});

test("does not report organization when the resolved destination is the source folder", () => {
  assert.equal(
    hasPendingFolderOrganization("{series_title}", {
      title: "Jujutsu Kaisen",
      season: 2,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath: "D:\\Test\\Jujutsu Kaisen\\Jujutsu Kaisen S02 E01.mkv",
        },
      ],
    }),
    false,
  );
});

test("does not report organization after rows move into the resolved destination", () => {
  assert.equal(
    hasPendingFolderOrganization("{series_title}/Season {season:02}", {
      title: "Jujutsu Kaisen",
      season: 2,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath:
            "D:\\Test\\Jujutsu Kaisen\\Season 02\\Jujutsu Kaisen S02 E01.mkv",
        },
      ],
    }),
    false,
  );
});

test("detects different complete paths with the same leaf folder", () => {
  assert.equal(
    hasPendingFolderOrganization(
      "{provider}/{series_title}/Season {season:02}",
      {
        title: "Jujutsu Kaisen",
        season: 2,
        provider: "TVmaze",
        rows: [
          {
            included: true,
            fullPath:
              "D:\\Wrong Library\\Season 02\\Jujutsu Kaisen S02 E01.mkv",
          },
        ],
      },
    ),
    true,
  );
});

test("renders year type and language tokens from the selected row", () => {
  assert.equal(
    renderOrganizedDestination("{year}/{type}/{language}/{series_title}", {
      title: "Jujutsu Kaisen",
      season: 2,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath: "D:\\Downloads\\Jujutsu Kaisen S02 E01.mkv",
          templateYear: "2020",
          templateType: "Series",
          templateLanguage: "Japanese",
        },
      ],
    }),
    "Downloads/2020/Series/Japanese/Jujutsu Kaisen",
  );
});

test("blocks invalid folder organization templates", () => {
  assert.equal(folderOrganizationTemplateError(""), "Enter a folder template.");
  assert.equal(
    folderOrganizationTemplateError("../Outside"),
    "The folder template cannot leave the selected folder.",
  );
  assert.equal(
    folderOrganizationTemplateError("{unknown}"),
    "Unsupported folder token: {unknown}",
  );
  assert.equal(
    hasPendingFolderOrganization("../Outside", {
      title: "Jujutsu Kaisen",
      season: 2,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath: "D:\\Downloads\\Jujutsu Kaisen S02 E01.mkv",
        },
      ],
    }),
    false,
  );
});
test("reuses full multi-segment organized path without duplication and guards partial or generic matches", () => {
  // Already organized Jujutsu Kaisen/Season 01 with template Jujutsu Kaisen/Season 01
  assert.equal(
    renderOrganizedDestination("{series_title}/Season {season:02}", {
      title: "Jujutsu Kaisen",
      season: 1,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath: "C:\\Media\\Jujutsu Kaisen\\Season 01\\S01E01.mkv",
        },
      ],
    }),
    "Jujutsu Kaisen/Season 01",
  );
  assert.equal(
    hasPendingFolderOrganization("{series_title}/Season {season:02}", {
      title: "Jujutsu Kaisen",
      season: 1,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath: "C:\\Media\\Jujutsu Kaisen\\Season 01\\S01E01.mkv",
        },
      ],
    }),
    false,
  );

  // Downloads/Season 01 with Jujutsu Kaisen/Season 01 must NOT discard Jujutsu Kaisen
  assert.equal(
    renderOrganizedDestination("{series_title}/Season {season:02}", {
      title: "Jujutsu Kaisen",
      season: 1,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath: "C:\\Downloads\\Season 01\\S01E01.mkv",
        },
      ],
    }),
    "Season 01/Jujutsu Kaisen/Season 01",
  );
  assert.equal(
    hasPendingFolderOrganization("{series_title}/Season {season:02}", {
      title: "Jujutsu Kaisen",
      season: 1,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath: "C:\\Downloads\\Season 01\\S01E01.mkv",
        },
      ],
    }),
    true,
  );

  // Partial series name My Jujutsu Kaisen/Season 01 must NOT match Jujutsu Kaisen
  assert.equal(
    hasPendingFolderOrganization("{series_title}/Season {season:02}", {
      title: "Jujutsu Kaisen",
      season: 1,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath: "C:\\My Jujutsu Kaisen\\Season 01\\S01E01.mkv",
        },
      ],
    }),
    true,
  );

  // Three-segment template overlap
  assert.equal(
    renderOrganizedDestination("{provider}/{series_title}/Season {season:02}", {
      title: "Jujutsu Kaisen",
      season: 2,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath: "C:\\Media\\TVmaze\\Jujutsu Kaisen\\S02E01.mkv",
        },
      ],
    }),
    "TVmaze/Jujutsu Kaisen/Season 02",
  );
  assert.equal(
    hasPendingFolderOrganization(
      "{provider}/{series_title}/Season {season:02}",
      {
        title: "Jujutsu Kaisen",
        season: 2,
        provider: "TVmaze",
        rows: [
          {
            included: true,
            fullPath:
              "C:\\Media\\TVmaze\\Jujutsu Kaisen\\Season 02\\S02E01.mkv",
          },
        ],
      },
    ),
    false,
  );

  // Windows drive roots and UNC shares must never match as folder segments
  assert.deepEqual(
    resolveOrganizedRelativeSegments("C:\\", "C/Season 01").remainingSegments,
    ["C", "Season 01"],
  );
  assert.deepEqual(
    resolveOrganizedRelativeSegments("\\\\NAS\\Anime", "Anime/Season 01")
      .remainingSegments,
    ["Anime", "Season 01"],
  );
  assert.deepEqual(
    resolveOrganizedRelativeSegments(
      "\\\\NAS\\Anime\\Jujutsu Kaisen\\Season 01",
      "Jujutsu Kaisen/Season 01",
    ).remainingSegments,
    [],
  );

  // Matched external subtitle sidecar in another folder still marks organization pending
  assert.equal(
    hasPendingFolderOrganization("{series_title}/Season {season:02}", {
      title: "Jujutsu Kaisen",
      season: 1,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath: "C:\\Media\\Jujutsu Kaisen\\Season 01\\S01E01.mkv",
          subtitleSidecars: [
            {
              matched: true,
              newName: "Jujutsu Kaisen S01 E01.en.ass",
              fullPath: "C:\\Downloads\\Subs\\S01E01.en.ass",
            },
          ],
        },
      ],
    }),
    true,
  );
});

test("isEmptySubtitleFolderError classifies only exact empty subtitle-folder message", () => {
  assert.equal(
    isEmptySubtitleFolderError(
      new Error(
        "the selected folder does not contain supported subtitle files",
      ),
    ),
    true,
  );
  assert.equal(isEmptySubtitleFolderError("Access is denied."), false);
  assert.equal(
    isEmptySubtitleFolderError(
      "the selected folder does not contain supported subtitle files: Access is denied",
    ),
    false,
  );
  assert.equal(
    isEmptySubtitleFolderError(
      "no subtitle files matched the loaded videos; 3 left unchanged",
    ),
    false,
  );
});
test("hasPendingFolderOrganization inspects every included video row rather than only the first row", () => {
  assert.equal(
    hasPendingFolderOrganization("{series_title}/Season {season:02}", {
      title: "Jujutsu Kaisen",
      season: 1,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          fullPath: "C:\\Media\\Jujutsu Kaisen\\Season 01\\S01E01.mkv",
        },
        {
          included: true,
          fullPath: "C:\\Media\\Unsorted\\S01E02.mkv",
        },
      ],
    }),
    true,
  );
});

test("drops deleted and renamed same-folder subtitles without resurrecting ghosts", () => {
  const current = [
    {
      original: "Show S01E01.mkv",
      newName: "Show S01 E01 - Pilot.mkv",
      fullPath: "C:\\Anime\\Show S01E01.mkv",
      included: true,
      episode: 1,
      subtitleSidecars: [
        {
          original: "Show S01E01.en.srt",
          newName: "Show S01 E01 - Pilot.en.srt",
          fullPath: "C:\\Anime\\Show S01E01.en.srt",
          language: "en",
          matched: true,
        },
        {
          original: "External.pt-br.ass",
          newName: "Show S01 E01 - Pilot.pt-br.ass",
          fullPath: "C:\\ExternalSubs\\External.pt-br.ass",
          language: "pt-br",
          matched: true,
        },
      ],
    },
  ];
  const deletedSameFolder = mergeFolderRows(current, [
    {
      original: "Show S01E01.mkv",
      newName: "Show S01E01.mkv",
      fullPath: "C:\\Anime\\Show S01E01.mkv",
      included: true,
      episode: 1,
    },
  ]);
  assert.deepEqual(
    deletedSameFolder[0].subtitleSidecars.map((s) => s.fullPath),
    ["C:\\ExternalSubs\\External.pt-br.ass"],
  );

  const renamedSameFolder = mergeFolderRows(current, [
    {
      original: "Show S01E01.mkv",
      newName: "Show S01E01.mkv",
      fullPath: "C:\\Anime\\Show S01E01.mkv",
      included: true,
      episode: 1,
      subtitleSidecars: [
        {
          original: "Show S01E01.ja.srt",
          newName: "Show S01E01.ja.srt",
          fullPath: "C:\\Anime\\Show S01E01.ja.srt",
          language: "ja",
          matched: true,
        },
      ],
    },
  ]);
  assert.deepEqual(
    renamedSameFolder[0].subtitleSidecars.map((s) => s.original),
    ["Show S01E01.ja.srt", "External.pt-br.ass"],
  );
});

test("preserves confirmed and custom languages while prioritizing disk tags and fallback", () => {
  const merged = mergeFolderRows(
    [
      {
        original: "Show S01E01.mkv",
        newName: "Show S01 E01 - Pilot.mkv",
        fullPath: "C:\\Anime\\Show S01E01.mkv",
        included: true,
        episode: 1,
        subtitleSidecars: [
          {
            original: "Show S01E01_Track05.ass",
            newName: "Show S01 E01 - Pilot.pt-br.ass",
            fullPath: "C:\\Anime\\Show S01E01_Track05.ass",
            language: "pt-br",
            matched: true,
          },
        ],
      },
    ],
    [
      {
        original: "Show S01E01.mkv",
        newName: "Show S01E01.mkv",
        fullPath: "C:\\Anime\\Show S01E01.mkv",
        included: true,
        episode: 1,
        subtitleSidecars: [
          {
            original: "Show S01E01_Track05.ass",
            newName: "Show S01E01.und.ass",
            fullPath: "c:/anime/show s01e01_track05.ass",
            language: "und",
            matched: true,
          },
          {
            original: "Show S01E01_Track06.srt",
            newName: "Show S01E01.und.srt",
            fullPath: "C:\\Anime\\Show S01E01_Track06.srt",
            language: "und",
            matched: true,
          },
          {
            original: "Show S01E01.ja.forced.srt",
            newName: "Show S01E01.ja.forced.srt",
            fullPath: "C:\\Anime\\Show S01E01.ja.forced.srt",
            language: "ja",
            flags: "forced",
            matched: true,
          },
        ],
      },
    ],
    { fallbackLanguage: "en" },
  );
  assert.deepEqual(
    merged[0].subtitleSidecars.map((s) => [s.language, s.newName]),
    [
      ["pt-br", "Show S01 E01 - Pilot.pt-br.ass"],
      ["en", "Show S01 E01 - Pilot.en.srt"],
      ["ja", "Show S01 E01 - Pilot.ja.forced.srt"],
    ],
  );
});

test("hasWatchedFolderContentsChanged detects subtitle-only edits and ignores unchanged state", () => {
  const base = [
    {
      original: "Show S01E01.mkv",
      fullPath: "C:\\Anime\\Show S01E01.mkv",
      subtitleSidecars: [
        {
          original: "Show S01E01.en.srt",
          fullPath: "C:\\Anime\\Show S01E01.en.srt",
          language: "en",
          flags: "",
        },
      ],
    },
  ];
  assert.equal(
    hasWatchedFolderContentsChanged(base, structuredClone(base)),
    false,
  );
  assert.equal(
    hasWatchedFolderContentsChanged(base, [
      { ...base[0], subtitleSidecars: [] },
    ]),
    true,
  );
  assert.equal(
    hasWatchedFolderContentsChanged(base, [
      {
        ...base[0],
        subtitleSidecars: [
          {
            ...base[0].subtitleSidecars[0],
            original: "Show S01E01.en.forced.srt",
            fullPath: "C:\\Anime\\Show S01E01.en.forced.srt",
            flags: "forced",
          },
        ],
      },
    ]),
    true,
  );
  assert.equal(
    hasWatchedFolderContentsChanged(base, [
      {
        ...base[0],
        subtitleSidecars: [{ ...base[0].subtitleSidecars[0], language: "ja" }],
      },
    ]),
    true,
  );
  assert.equal(
    hasWatchedFolderContentsChanged(
      [{ ...base[0], subtitleSidecars: [] }],
      [{ ...base[0], subtitleSidecars: [] }],
    ),
    false,
  );
});

test("isDirectUndoWatcherRestartError matches exact prefix and Wails wrapping only", () => {
  const base = `${DIRECT_UNDO_WATCHER_RESTART_ERROR_PREFIX} folder watcher is unavailable`;
  assert.equal(isDirectUndoWatcherRestartError(base), true);
  assert.equal(
    isDirectUndoWatcherRestartError(
      "All Files Were Restored, But Failed To Restore Original Folder Watcher: access denied",
    ),
    true,
  );
  assert.equal(isDirectUndoWatcherRestartError(new Error(base)), true);
  assert.equal(
    isDirectUndoWatcherRestartError(new Error(`Error: ${base}`)),
    true,
  );
  assert.equal(isDirectUndoWatcherRestartError(`  error:  ${base}`), true);
  assert.equal(
    isDirectUndoWatcherRestartError({ message: `Error: ${base}` }),
    true,
  );

  // Must reject non-prefix substring matches and unrelated Undo failures.
  assert.equal(isDirectUndoWatcherRestartError(`Undo failed: ${base}`), false);
  assert.equal(
    isDirectUndoWatcherRestartError(
      "original filename already exists: Ep1.mkv",
    ),
    false,
  );
  assert.equal(
    isDirectUndoWatcherRestartError("renamed file no longer exists: Ep1.mkv"),
    false,
  );
  assert.equal(
    isDirectUndoWatcherRestartError("there is no rename to undo"),
    false,
  );
  assert.equal(
    isDirectUndoWatcherRestartError(
      "undo failed and recovery is incomplete: simulated failure",
    ),
    false,
  );
  assert.equal(
    isDirectUndoWatcherRestartError(
      "failed to restore original folder watcher: unavailable",
    ),
    false,
  );
  assert.equal(
    isDirectUndoWatcherRestartError("all files were restored, something else"),
    false,
  );
  assert.equal(isDirectUndoWatcherRestartError(""), false);
  assert.equal(isDirectUndoWatcherRestartError(null), false);
  assert.equal(isDirectUndoWatcherRestartError(undefined), false);
  assert.equal(isDirectUndoWatcherRestartError({}), false);
});

test("directUndoRestoredStatus reports truthful wording for normal and watcher-warning restores", () => {
  assert.equal(
    directUndoRestoredStatus("Renamed 2 files."),
    "Last rename undone.",
  );
  assert.equal(
    directUndoRestoredStatus("Organized 2 files."),
    "Last organization undone.",
  );
  assert.equal(
    directUndoRestoredStatus("Renamed and organized 3 files."),
    "Last rename and organization undone.",
  );

  const renameWarn = directUndoRestoredStatus("Renamed 2 files.", {
    watcherRestartFailed: true,
  });
  const orgWarn = directUndoRestoredStatus("Organized 2 files.", {
    watcherRestartFailed: true,
  });
  const combinedWarn = directUndoRestoredStatus(
    "Renamed and organized 3 files.",
    { watcherRestartFailed: true },
  );

  assert.equal(
    renameWarn,
    "Last rename undone, but automatic folder monitoring could not be restarted. Select the folder again to resume monitoring.",
  );
  assert.equal(
    orgWarn,
    "Last organization undone, but automatic folder monitoring could not be restarted. Select the folder again to resume monitoring.",
  );
  assert.equal(
    combinedWarn,
    "Last rename and organization undone, but automatic folder monitoring could not be restarted. Select the folder again to resume monitoring.",
  );

  for (const msg of [renameWarn, orgWarn, combinedWarn]) {
    assert.doesNotMatch(msg, /\b(?:failed|active|running)\b/i);
    assert.match(msg, /Select the folder again to resume monitoring\./);
  }
});
