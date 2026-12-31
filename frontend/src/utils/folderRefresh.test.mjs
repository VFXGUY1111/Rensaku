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
  classifyDirectRenameWatcherRollbackError,
  directRenameWatcherRollbackStatus,
  directUndoRestoredStatus,
  isDirectIncompleteRecoveryError,
  isDirectUndoWatcherRestartError,
  isWatchedFolderRefreshStale,
  shouldRunWatchedFolderRefresh,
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

test("renders multiple season folders and sanitizes slash titles in confirm destinations", () => {
  assert.equal(
    renderOrganizedDestination("{series_title}/Season {season:02}", {
      title: "My Hero Academia",
      season: 2,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          detectedSeason: 1,
          fullPath: "C:\\Media\\inbox\\S01E01.mkv",
        },
        {
          included: true,
          detectedSeason: 2,
          fullPath: "C:\\Media\\inbox\\S02E01.mkv",
        },
      ],
    }),
    "inbox/My Hero Academia (Season 01, Season 02)",
  );
  assert.equal(
    renderOrganizedDestination("{series_title}/Season {season:02}", {
      title: "Fate/stay night: Unlimited",
      season: 1,
      provider: "TheMovieDB",
      rows: [
        {
          included: true,
          detectedSeason: 1,
          fullPath: "C:\\Media\\Downloads\\S01E01.mkv",
        },
      ],
    }),
    "Downloads/Fatestay night Unlimited/Season 01",
  );
});

test("hasPendingFolderOrganization evaluates each row's detectedSeason independently", () => {
  assert.equal(
    hasPendingFolderOrganization("{series_title}/Season {season:02}", {
      title: "My Hero Academia",
      season: 1,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          detectedSeason: 1,
          fullPath: "C:\\Media\\inbox\\My Hero Academia\\Season 01\\S01E01.mkv",
        },
        {
          included: true,
          detectedSeason: 2,
          fullPath: "C:\\Media\\inbox\\My Hero Academia\\Season 02\\S02E01.mkv",
        },
      ],
    }),
    false,
  );
  assert.equal(
    hasPendingFolderOrganization("{series_title}/Season {season:02}", {
      title: "My Hero Academia",
      season: 1,
      provider: "TVmaze",
      rows: [
        {
          included: true,
          detectedSeason: 2,
          fullPath: "C:\\Media\\inbox\\My Hero Academia\\Season 01\\S02E01.mkv",
        },
      ],
    }),
    true,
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

test("classifyDirectRenameWatcherRollbackError handles all four outcomes and rejects spoofs", () => {
  const cleanOk =
    "watch organized destination: watch folder cannot be a symbolic link, junction, or reparse point";
  const cleanStopped =
    "watch organized destination: denied (and failed to restore original folder watcher: unavailable)";
  const incOk =
    "rename failed and recovery is incomplete: watch organized destination: denied | failures: a -> b: rollback destination is occupied | remaining paths: C:\\Show\\Season 01\\Pilot.mkv | further direct Rename and Undo operations are blocked until resolved";
  const incStopped =
    "rename failed and recovery is incomplete: watch organized destination: denied (and failed to restore original folder watcher: unavailable) | failures: a -> b: rollback destination is occupied | remaining paths: C:\\Show\\Season 01\\Pilot.mkv | further direct Rename and Undo operations are blocked until resolved";

  assert.equal(
    classifyDirectRenameWatcherRollbackError(cleanOk),
    "rolled-back-watcher-ok",
  );
  assert.equal(
    classifyDirectRenameWatcherRollbackError(new Error(`  Error: ${cleanOk}`)),
    "rolled-back-watcher-ok",
  );
  assert.equal(
    classifyDirectRenameWatcherRollbackError(cleanStopped),
    "rolled-back-watcher-stopped",
  );
  assert.equal(
    classifyDirectRenameWatcherRollbackError({
      message: `Error: ${cleanStopped}`,
    }),
    "rolled-back-watcher-stopped",
  );
  assert.equal(
    classifyDirectRenameWatcherRollbackError(incOk),
    "incomplete-recovery-watcher-ok",
  );
  assert.equal(
    classifyDirectRenameWatcherRollbackError(new Error(`Error: ${incOk}`)),
    "incomplete-recovery-watcher-ok",
  );
  assert.equal(
    classifyDirectRenameWatcherRollbackError(incStopped),
    "incomplete-recovery-watcher-stopped",
  );
  assert.equal(
    classifyDirectRenameWatcherRollbackError({
      message: `  error: ${incStopped}`,
    }),
    "incomplete-recovery-watcher-stopped",
  );

  // Spoof inside remaining paths must NOT flip watcher-ok to watcher-stopped.
  const spoofInArtifacts =
    "rename failed and recovery is incomplete: watch organized destination: denied | remaining paths: C:\\Show (and failed to restore original folder watcher: fake).mkv | further direct Rename and Undo operations are blocked until resolved";
  assert.equal(
    classifyDirectRenameWatcherRollbackError(spoofInArtifacts),
    "incomplete-recovery-watcher-ok",
  );

  // Unclosed restore clause must NOT report watcher stopped.
  assert.equal(
    classifyDirectRenameWatcherRollbackError(
      "watch organized destination: denied (and failed to restore original folder watcher: unclosed",
    ),
    "rolled-back-watcher-ok",
  );

  // Non-prefix substrings and unrelated errors must return "none".
  for (const unrelated of [
    `Rename failed: ${cleanStopped}`,
    "all files were restored, but failed to restore original folder watcher: unavailable",
    "target already exists: (and failed to restore original folder watcher: x)",
    "rename failed and recovery is incomplete: missing suffix",
    "rename failed and recovery is incomplete: finalize Pilot.mkv: denied | failures: a | remaining paths: b | further direct Rename and Undo operations are blocked until resolved",
    "",
    null,
    undefined,
    {},
  ]) {
    assert.equal(classifyDirectRenameWatcherRollbackError(unrelated), "none");
  }

  // Incomplete-recovery detector covers both Rename and Undo recovery lockouts strictly.
  assert.equal(isDirectIncompleteRecoveryError(incOk), true);
  assert.equal(isDirectIncompleteRecoveryError(incStopped), true);
  assert.equal(
    isDirectIncompleteRecoveryError(
      "Error: rename failed and recovery is incomplete: finalize Pilot.mkv: denied | remaining paths: b | further direct Rename and Undo operations are blocked until resolved",
    ),
    true,
  );
  assert.equal(
    isDirectIncompleteRecoveryError(
      "undo failed and recovery is incomplete: finalize Ep1.mkv: denied | remaining paths: b | further direct Rename and Undo operations are blocked until resolved",
    ),
    true,
  );
  assert.equal(isDirectIncompleteRecoveryError(cleanStopped), false);
  assert.equal(
    isDirectIncompleteRecoveryError(
      "rename failed and recovery is incomplete: missing envelope",
    ),
    false,
  );
});

test("directRenameWatcherRollbackStatus preserves artifact details and gives truthful monitoring guidance", () => {
  const cleanOk = "watch organized destination: denied";
  const cleanStopped =
    "watch organized destination: denied (and failed to restore original folder watcher: unavailable)";
  const incOk =
    "rename failed and recovery is incomplete: watch organized destination: denied | remaining paths: C:\\Show\\Season 01\\Pilot.mkv | further direct Rename and Undo operations are blocked until resolved";
  const incStopped =
    "rename failed and recovery is incomplete: watch organized destination: denied (and failed to restore original folder watcher: unavailable) | remaining paths: C:\\Show\\Season 01\\Pilot.mkv | further direct Rename and Undo operations are blocked until resolved";

  const msgCleanOk = directRenameWatcherRollbackStatus(
    cleanOk,
    "rolled-back-watcher-ok",
  );
  assert.match(msgCleanOk, /all files were restored to the original folder/i);
  assert.doesNotMatch(msgCleanOk, /monitoring stopped/i);
  assert.match(msgCleanOk, /watch organized destination: denied/);

  const msgCleanStopped = directRenameWatcherRollbackStatus(
    `Error: ${cleanStopped}`,
    "rolled-back-watcher-stopped",
  );
  assert.match(
    msgCleanStopped,
    /all files were restored to the original folder/i,
  );
  assert.match(msgCleanStopped, /monitoring stopped/i);
  assert.match(
    msgCleanStopped,
    /Select the folder again to resume monitoring\./,
  );
  assert.doesNotMatch(msgCleanStopped, /\b(?:active|running)\b/i);
  assert.match(msgCleanStopped, /unavailable/);

  const msgIncOk = directRenameWatcherRollbackStatus(
    incOk,
    "incomplete-recovery-watcher-ok",
  );
  assert.match(msgIncOk, /filesystem recovery is incomplete/i);
  assert.doesNotMatch(msgIncOk, /monitoring stopped/i);
  assert.match(msgIncOk, /C:\\Show\\Season 01\\Pilot\.mkv/);
  assert.match(msgIncOk, /blocked until resolved/i);

  const msgIncStopped = directRenameWatcherRollbackStatus(
    `Error: ${incStopped}`,
    "incomplete-recovery-watcher-stopped",
  );
  assert.match(msgIncStopped, /filesystem recovery is incomplete/i);
  assert.match(msgIncStopped, /monitoring stopped/i);
  assert.match(msgIncStopped, /select the folder again after resolving/i);
  assert.doesNotMatch(msgIncStopped, /\b(?:active|running)\b/i);
  assert.match(msgIncStopped, /C:\\Show\\Season 01\\Pilot\.mkv/);
  assert.match(msgIncStopped, /unavailable/);
});

test("watched-folder refresh guards stay suppressed until workspace replacement and reject stale runs", () => {
  assert.equal(
    shouldRunWatchedFolderRefresh({
      folderWatchActive: true,
      suppressedSession: null,
      currentSession: 3,
      activeRunId: 0,
      blocked: false,
    }),
    true,
  );
  // Same workspace session remains suppressed even after rerenders, unblocking, or activeRunId=0.
  assert.equal(
    shouldRunWatchedFolderRefresh({
      folderWatchActive: true,
      suppressedSession: 3,
      currentSession: 3,
      activeRunId: 0,
      blocked: false,
    }),
    false,
  );
  // Workspace replacement increments session and lifts suppression for the new workspace.
  assert.equal(
    shouldRunWatchedFolderRefresh({
      folderWatchActive: true,
      suppressedSession: 3,
      currentSession: 4,
      activeRunId: 0,
      blocked: false,
    }),
    true,
  );
  assert.equal(
    shouldRunWatchedFolderRefresh({
      folderWatchActive: false,
      suppressedSession: null,
      currentSession: 4,
      activeRunId: 0,
      blocked: false,
    }),
    false,
  );

  // In-flight refresh becomes stale when recovery locks its session, runId advances, or session changes.
  assert.equal(
    isWatchedFolderRefreshStale({
      requestSession: 3,
      currentSession: 3,
      requestRunId: 7,
      latestRunId: 7,
      suppressedSession: null,
    }),
    false,
  );
  assert.equal(
    isWatchedFolderRefreshStale({
      requestSession: 3,
      currentSession: 3,
      requestRunId: 7,
      latestRunId: 7,
      suppressedSession: 3,
    }),
    true,
  );
  assert.equal(
    isWatchedFolderRefreshStale({
      requestSession: 3,
      currentSession: 3,
      requestRunId: 7,
      latestRunId: 8,
      suppressedSession: null,
    }),
    true,
  );
  assert.equal(
    isWatchedFolderRefreshStale({
      requestSession: 3,
      currentSession: 4,
      requestRunId: 7,
      latestRunId: 7,
      suppressedSession: null,
    }),
    true,
  );
});
