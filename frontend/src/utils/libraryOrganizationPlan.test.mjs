import test from "node:test";
import assert from "node:assert/strict";
import {
  buildLibraryOrganizationPlan,
  classifyOrganizationPlanAction,
  resolveOrganizationSeason,
} from "./libraryOrganizationPlan.js";

const defaults = {
  root: "C:/Anime",
  title: "Jujutsu Kaisen",
  provider: "TVmaze",
  filenameTemplate:
    "{series_title} S{season:02} E{episode:02} - {episode_title}.{extension}",
  folderTemplate: "{series_title}/Season {season:02}",
};
function row(overrides = {}) {
  return {
    original: "Jujutsu Kaisen E01.mkv",
    newName: "Jujutsu Kaisen E01.mkv",
    fullPath: "C:/Anime/Downloads/Jujutsu Kaisen E01.mkv",
    included: true,
    episode: 1,
    detectedEpisode: 1,
    episodeTitle: "Ryomen Sukuna",
    detectedSeason: 1,
    ...overrides,
  };
}

test("resolves matching filename and folder season evidence", () => {
  assert.deepEqual(
    resolveOrganizationSeason(
      row({ detectedSeason: 2, detectedFolderSeason: 2 }),
    ),
    { season: 2, source: "both", conflict: "" },
  );
});

test("uses folder-only season evidence", () => {
  assert.deepEqual(
    resolveOrganizationSeason(
      row({ detectedSeason: 0, detectedFolderSeason: 2 }),
    ),
    { season: 2, source: "folder", conflict: "" },
  );
});

test("blocks conflicting and missing season evidence", () => {
  assert.match(
    resolveOrganizationSeason(
      row({ detectedSeason: 1, detectedFolderSeason: 2 }),
    ).conflict,
    /conflicts/,
  );
  assert.match(
    resolveOrganizationSeason(
      row({ detectedSeason: 0, detectedFolderSeason: 0 }),
    ).conflict,
    /could not be determined/,
  );
});

test("plans different filenames and destinations for two seasons", () => {
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    rows: [
      row(),
      row({
        original: "Jujutsu Kaisen E01 Second.mkv",
        fullPath: "C:/Anime/Downloads/Jujutsu Kaisen E01 Second.mkv",
        detectedSeason: 2,
      }),
    ],
  });
  assert.equal(
    plan.rows[0].proposedName,
    "Jujutsu Kaisen S01 E01 - Ryomen Sukuna.mkv",
  );
  assert.equal(
    plan.rows[1].proposedName,
    "Jujutsu Kaisen S02 E01 - Ryomen Sukuna.mkv",
  );
  assert.equal(plan.rows[0].relativeDestination, "Jujutsu Kaisen/Season 01");
  assert.equal(plan.rows[1].relativeDestination, "Jujutsu Kaisen/Season 02");
  assert.equal(plan.counts.renameAndMove, 2);
});

test("keeps recursive videos and matched subtitles in their current folder when folder organization is off", () => {
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    folderOrganizationEnabled: false,
    rows: [
      row({
        relativeDirectory: "Downloads",
        subtitleSidecars: [
          {
            original: "Jujutsu Kaisen E01.en.ass",
            fullPath: "C:/Anime/Downloads/Jujutsu Kaisen E01.en.ass",
            language: "en",
            flags: "",
            matched: true,
          },
        ],
      }),
    ],
  });
  assert.equal(plan.rows[0].action, "rename");
  assert.equal(plan.rows[0].relativeDestination, "Downloads");
  assert.equal(
    plan.rows[0].proposedPath,
    "C:/Anime/Downloads/Jujutsu Kaisen S01 E01 - Ryomen Sukuna.mkv",
  );
  assert.equal(
    plan.rows[0].subtitlePlans[0].proposedPath,
    "C:/Anime/Downloads/Jujutsu Kaisen S01 E01 - Ryomen Sukuna.en.ass",
  );
  assert.equal(plan.counts.move, 0);
  assert.equal(plan.counts.renameAndMove, 0);
});
test("uses the configured folder structure for recursive videos when folder organization is on", () => {
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    folderOrganizationEnabled: true,
    rows: [row({ relativeDirectory: "Downloads" })],
  });
  assert.equal(plan.rows[0].action, "rename-and-move");
  assert.equal(plan.rows[0].relativeDestination, "Jujutsu Kaisen/Season 01");
});
test("excludes deselected rows and does not mutate inputs", () => {
  const selected = row();
  const deselected = row({ original: "E02.mkv", included: false, episode: 2 });
  const before = structuredClone([selected, deselected]);
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    rows: [selected, deselected],
  });
  assert.equal(plan.rows.length, 1);
  assert.deepEqual([selected, deselected], before);
});

test("same filename in different season directories is not a conflict", () => {
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    filenameTemplate: "Episode {episode:02}.{extension}",
    rows: [
      row({ fullPath: "C:/Anime/S1/a.mkv", detectedSeason: 1 }),
      row({ fullPath: "C:/Anime/S2/b.mkv", detectedSeason: 2 }),
    ],
  });
  assert.equal(plan.counts.blocked, 0);
  assert.notEqual(plan.rows[0].proposedPath, plan.rows[1].proposedPath);
});

test("same complete target path blocks every colliding row", () => {
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    rows: [
      row({ original: "a.mkv", fullPath: "C:/Anime/A/a.mkv" }),
      row({ original: "b.mkv", fullPath: "C:/Anime/B/b.mkv" }),
    ],
  });
  assert.equal(plan.counts.blocked, 2);
  assert.equal(plan.hasBlockingConflicts, true);
  assert.match(plan.rows[0].conflicts.at(-1), /same complete target path/);
});

test("classifies unchanged rename move and combined actions", () => {
  const unchanged = buildLibraryOrganizationPlan({
    ...defaults,
    root: "C:/Anime",
    filenameTemplate: "Episode 01.mkv",
    folderTemplate: "Season 01",
    rows: [
      row({
        original: "Episode 01.mkv",
        fullPath: "C:/Anime/Season 01/Episode 01.mkv",
      }),
    ],
  });
  assert.equal(unchanged.rows[0].action, "unchanged");

  const renamed = buildLibraryOrganizationPlan({
    ...defaults,
    root: "C:/Anime",
    folderTemplate: "Season 01",
    rows: [row({ fullPath: "C:/Anime/Season 01/Jujutsu Kaisen E01.mkv" })],
  });
  assert.equal(renamed.rows[0].action, "rename");

  const moved = buildLibraryOrganizationPlan({
    ...defaults,
    filenameTemplate: "Jujutsu Kaisen E01.mkv",
    rows: [row()],
  });
  assert.equal(moved.rows[0].action, "move");
});

test("plans matched subtitles beside the proposed video", () => {
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    rows: [
      row({
        subtitleSidecars: [
          {
            original: "Jujutsu Kaisen E01.en.ass",
            fullPath: "C:/Anime/Downloads/Jujutsu Kaisen E01.en.ass",
            language: "en",
            flags: "forced",
            matched: true,
          },
        ],
      }),
    ],
  });
  assert.equal(
    plan.rows[0].subtitlePlans[0].proposedName,
    "Jujutsu Kaisen S01 E01 - Ryomen Sukuna.en.forced.ass",
  );
  assert.match(plan.rows[0].subtitlePlans[0].proposedPath, /Season 01/);
});

test("invalid folder templates block the plan", () => {
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    folderTemplate: "../Outside",
    rows: [row()],
  });
  assert.equal(plan.rows[0].action, "blocked");
  assert.match(plan.rows[0].conflicts.join(" "), /cannot leave/);
});

test("preserves video extensions in proposed names and target paths", () => {
  for (const extension of ["mkv", "mp4"]) {
    const plan = buildLibraryOrganizationPlan({
      ...defaults,
      rows: [
        row({
          original: `Jujutsu Kaisen E01.${extension}`,
          fullPath: `C:/Anime/Downloads/Jujutsu Kaisen E01.${extension}`,
        }),
      ],
    });
    assert.equal(
      plan.rows[0].proposedName,
      `Jujutsu Kaisen S01 E01 - Ryomen Sukuna.${extension}`,
    );
    assert.match(plan.rows[0].proposedPath, new RegExp(`\\.${extension}$`));
  }
});

test("does not duplicate an extension already emitted by a template", () => {
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    filenameTemplate:
      "{series_title} S{season:02} E{episode:02} - {episode_title}.{extension}",
    rows: [row()],
  });
  assert.equal(plan.rows[0].proposedName.endsWith(".mkv.mkv"), false);
  assert.equal(plan.rows[0].proposedName.endsWith(".mkv"), true);
});

test("previews stop skip and numeric suffix collision behaviors", () => {
  const rows = [
    row({ original: "a.mkv", fullPath: "C:/Anime/A/a.mkv" }),
    row({ original: "b.mkv", fullPath: "C:/Anime/B/b.mkv" }),
  ];
  const stopped = buildLibraryOrganizationPlan({
    ...defaults,
    rows,
    conflictBehavior: "stop",
  });
  assert.equal(stopped.counts.blocked, 2);
  const skipped = buildLibraryOrganizationPlan({
    ...defaults,
    rows,
    conflictBehavior: "skip",
  });
  assert.equal(skipped.counts.skipped, 1);
  assert.equal(skipped.rows[1].action, "skipped");
  const suffixed = buildLibraryOrganizationPlan({
    ...defaults,
    rows,
    conflictBehavior: "suffix",
  });
  assert.equal(suffixed.counts.blocked, 0);
  assert.match(suffixed.rows[1].proposedName, / \(2\)\.mkv$/);
});

test("reclassifies a backend-suffixed move using the final target", () => {
  assert.equal(
    classifyOrganizationPlanAction(
      "C:/Anime/Downloads/Episode.mkv",
      "C:/Anime/Season 01/Episode (2).mkv",
      "Episode.mkv",
      "Episode (2).mkv",
    ),
    "rename-and-move",
  );
  assert.equal(
    classifyOrganizationPlanAction(
      "C:/Anime/Season 01/Episode.mkv",
      "C:/Anime/Season 01/Episode (2).mkv",
      "Episode.mkv",
      "Episode (2).mkv",
    ),
    "rename",
  );
});

test("cleans decorative title suffixes and dangling separators in review plans", () => {
  const roman = buildLibraryOrganizationPlan({
    ...defaults,
    folderOrganizationEnabled: false,
    rows: [
      row({
        episode: 5,
        detectedEpisode: 5,
        episodeTitle: "Curse Womb Must Die -II-",
      }),
    ],
  });
  assert.equal(
    roman.rows[0].proposedName,
    "Jujutsu Kaisen S01 E05 - Curse Womb Must Die II.mkv",
  );

  const dangling = buildLibraryOrganizationPlan({
    ...defaults,
    folderOrganizationEnabled: false,
    filenameTemplate:
      "{series_title} S{season:02} E{episode:02} - {episode_title} - {episode_part}.{extension}",
    rows: [row({ episodeTitle: "Group Battle 2", episodePart: "" })],
  });
  assert.equal(
    dangling.rows[0].proposedName,
    "Jujutsu Kaisen S01 E01 - Group Battle 2.mkv",
  );
});

test("counts subtitle-only rename as actionable", () => {
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    folderOrganizationEnabled: false,
    filenameTemplate: "Jujutsu Kaisen E01.mkv",
    rows: [
      row({
        subtitleSidecars: [
          {
            original: "Jujutsu Kaisen E01.eng.ass",
            fullPath: "C:/Anime/Downloads/Jujutsu Kaisen E01.eng.ass",
            language: "en",
            flags: "",
            matched: true,
          },
        ],
      }),
    ],
  });
  assert.equal(plan.rows[0].action, "unchanged");
  assert.equal(plan.rows[0].subtitlePlans[0].action, "rename");
  assert.equal(plan.counts.subtitleRename, 1);
  assert.equal(plan.counts.actionable, 1);
});
test("reuses matching root series or season segments in recursive library organization without duplication", () => {
  // Series folder selected recursively -> only Season XX appended (never Jujutsu Kaisen/Jujutsu Kaisen)
  const seriesRootPlan = buildLibraryOrganizationPlan({
    ...defaults,
    root: "C:/Anime/Jujutsu Kaisen",
    rows: [
      row({
        original: "Jujutsu Kaisen S01 E01 - Ryomen Sukuna.mkv",
        fullPath:
          "C:/Anime/Jujutsu Kaisen/Season 01/Jujutsu Kaisen S01 E01 - Ryomen Sukuna.mkv",
        relativeDirectory: "Season 01",
        detectedSeason: 1,
        detectedFolderSeason: 1,
      }),
      row({
        original: "S02E01.mkv",
        fullPath: "C:/Anime/Jujutsu Kaisen/Downloads/S02E01.mkv",
        relativeDirectory: "Downloads",
        detectedSeason: 2,
      }),
    ],
  });
  assert.equal(seriesRootPlan.rows[0].action, "unchanged");
  assert.equal(seriesRootPlan.rows[0].relativeDestination, "Season 01");
  assert.equal(
    seriesRootPlan.rows[0].proposedPath,
    "C:/Anime/Jujutsu Kaisen/Season 01/Jujutsu Kaisen S01 E01 - Ryomen Sukuna.mkv",
  );
  assert.equal(seriesRootPlan.rows[1].action, "rename-and-move");
  assert.equal(seriesRootPlan.rows[1].relativeDestination, "Season 02");
  assert.equal(
    seriesRootPlan.rows[1].proposedPath,
    "C:/Anime/Jujutsu Kaisen/Season 02/Jujutsu Kaisen S02 E01 - Ryomen Sukuna.mkv",
  );

  // Season folder selected recursively -> reuses root itself
  const seasonRootPlan = buildLibraryOrganizationPlan({
    ...defaults,
    root: "C:/Anime/Jujutsu Kaisen/Season 01",
    rows: [
      row({
        original: "S01E01.mkv",
        fullPath: "C:/Anime/Jujutsu Kaisen/Season 01/S01E01.mkv",
        relativeDirectory: ".",
        detectedSeason: 1,
        detectedFolderSeason: 1,
      }),
    ],
  });
  assert.equal(seasonRootPlan.rows[0].action, "rename");
  assert.equal(seasonRootPlan.rows[0].relativeDestination, ".");
  assert.equal(
    seasonRootPlan.rows[0].proposedPath,
    "C:/Anime/Jujutsu Kaisen/Season 01/Jujutsu Kaisen S01 E01 - Ryomen Sukuna.mkv",
  );

  // Partial series folder name must NOT match
  const partialRootPlan = buildLibraryOrganizationPlan({
    ...defaults,
    root: "C:/Anime/My Jujutsu Kaisen/Season 01",
    rows: [
      row({
        original: "S01E01.mkv",
        fullPath: "C:/Anime/My Jujutsu Kaisen/Season 01/S01E01.mkv",
        relativeDirectory: ".",
        detectedSeason: 1,
        detectedFolderSeason: 1,
      }),
    ],
  });
  assert.equal(
    partialRootPlan.rows[0].relativeDestination,
    "Jujutsu Kaisen/Season 01",
  );
  assert.equal(
    partialRootPlan.rows[0].proposedPath,
    "C:/Anime/My Jujutsu Kaisen/Season 01/Jujutsu Kaisen/Season 01/Jujutsu Kaisen S01 E01 - Ryomen Sukuna.mkv",
  );
});
test("recursive multi-season plan evaluates each row directory independently even when the first video is already organized", () => {
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    root: "C:/Anime/Jujutsu Kaisen",
    rows: [
      row({
        original: "Jujutsu Kaisen S01 E01 - Ryomen Sukuna.mkv",
        fullPath:
          "C:/Anime/Jujutsu Kaisen/Season 01/Jujutsu Kaisen S01 E01 - Ryomen Sukuna.mkv",
        relativeDirectory: "Season 01",
        detectedSeason: 1,
        detectedFolderSeason: 1,
      }),
      row({
        original: "S02E01.mkv",
        fullPath: "C:/Anime/Jujutsu Kaisen/Season 02/S02E01.mkv",
        relativeDirectory: "Season 02",
        detectedSeason: 2,
        detectedFolderSeason: 2,
      }),
      row({
        original: "S03E01.mkv",
        fullPath: "C:/Anime/Jujutsu Kaisen/Unsorted/S03E01.mkv",
        relativeDirectory: "Unsorted",
        detectedSeason: 3,
      }),
    ],
  });
  assert.equal(plan.rows[0].action, "unchanged");
  assert.equal(plan.rows[1].action, "rename");
  assert.equal(plan.rows[2].action, "rename-and-move");
  assert.equal(plan.rows[2].relativeDestination, "Season 03");
  assert.equal(
    plan.rows[2].proposedPath,
    "C:/Anime/Jujutsu Kaisen/Season 03/Jujutsu Kaisen S03 E01 - Ryomen Sukuna.mkv",
  );
  assert.equal(plan.counts.unchanged, 1);
  assert.equal(plan.counts.rename, 1);
  assert.equal(plan.counts.renameAndMove, 1);
  assert.equal(plan.counts.actionable, 2);
});
