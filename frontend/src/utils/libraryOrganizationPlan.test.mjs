import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applyOrganizationPlanInspection,
  buildLibraryOrganizationPlan,
  classifyOrganizationPlanAction,
  collectInspectableOrganizationCandidates,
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

test("propagates blocked and skipped actions to child subtitles and excludes them from inspection", () => {
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    rows: [
      row({
        original: "Blocked.mkv",
        fullPath: "C:/Anime/Downloads/Blocked.mkv",
        detectedSeason: 0,
        detectedFolderSeason: 0,
        subtitleSidecars: [
          {
            original: "Blocked.en.ass",
            fullPath: "C:/Anime/Downloads/Blocked.en.ass",
            language: "en",
            flags: "",
            matched: true,
          },
        ],
      }),
      row({
        original: "Valid.mkv",
        fullPath: "C:/Anime/Downloads/Valid.mkv",
        detectedSeason: 1,
        subtitleSidecars: [
          {
            original: "Valid.en.ass",
            fullPath: "C:/Anime/Downloads/Valid.en.ass",
            language: "en",
            flags: "",
            matched: true,
          },
        ],
      }),
    ],
  });
  assert.equal(plan.rows[0].action, "blocked");
  assert.equal(plan.rows[0].subtitlePlans[0].action, "blocked");
  assert.equal(plan.counts.actionable, 2);

  plan.rows[0].proposedPath = "";
  const candidates = collectInspectableOrganizationCandidates(plan);
  assert.deepEqual(
    candidates.map((item) => item.sourcePath),
    ["C:/Anime/Downloads/Valid.mkv", "C:/Anime/Downloads/Valid.en.ass"],
  );
});

test("blocking conflicts always override skipped-target and keep Apply disabled", () => {
  const basePlan = buildLibraryOrganizationPlan({
    ...defaults,
    conflictBehavior: "skip",
    rows: [
      row({
        original: "Ep1.mkv",
        fullPath: "C:/Anime/Downloads/Ep1.mkv",
        subtitleSidecars: [
          {
            original: "Ep1.en.ass",
            fullPath: "C:/Anime/Downloads/Ep1.en.ass",
            language: "en",
            flags: "",
            matched: true,
          },
        ],
      }),
      row({
        original: "Ep2.mkv",
        fullPath: "C:/Anime/Downloads/Ep2.mkv",
        episode: 2,
        detectedEpisode: 2,
        subtitleSidecars: [
          {
            original: "Ep2.en.ass",
            fullPath: "C:/Anime/Downloads/Ep2.en.ass",
            language: "en",
            flags: "",
            matched: true,
          },
        ],
      }),
      row({
        original: "PreBlocked.mkv",
        fullPath: "C:/Anime/Downloads/PreBlocked.mkv",
        detectedSeason: 0,
        detectedFolderSeason: 0,
      }),
    ],
  });
  const { plan: inspected } = applyOrganizationPlanInspection(basePlan, {
    root: "C:/Anime",
    safe: false,
    conflicts: [
      {
        code: "skipped-target",
        sourcePath: "C:/Anime/Downloads/Ep1.mkv",
        targetPath: basePlan.rows[0].proposedPath,
        message: "Video already exists; skipped.",
      },
      {
        code: "source-unavailable",
        sourcePath: "C:/Anime/Downloads/Ep1.en.ass",
        targetPath: basePlan.rows[0].subtitlePlans[0].proposedPath,
        message: "Source file is unavailable.",
      },
      {
        code: "source-unavailable",
        sourcePath: "C:/Anime/Downloads/Ep2.mkv",
        targetPath: basePlan.rows[1].proposedPath,
        message: "Video source unavailable.",
      },
      {
        code: "skipped-target",
        sourcePath: "C:/Anime/Downloads/Ep2.en.ass",
        targetPath: basePlan.rows[1].subtitlePlans[0].proposedPath,
        message: "Subtitle already exists; skipped.",
      },
      {
        code: "skipped-target",
        sourcePath: "C:/Anime/Downloads/PreBlocked.mkv",
        targetPath: basePlan.rows[2].proposedPath,
        message: "Pre-blocked row skipped.",
      },
    ],
  });
  assert.equal(inspected.rows[0].action, "blocked");
  assert.equal(inspected.rows[0].subtitlePlans[0].action, "blocked");
  assert.equal(inspected.rows[1].action, "blocked");
  assert.equal(inspected.rows[1].subtitlePlans[0].action, "blocked");
  assert.equal(inspected.rows[2].action, "blocked");
  assert.equal(inspected.counts.blocked, 3);
  assert.equal(inspected.counts.skipped, 0);
  assert.equal(inspected.hasBlockingConflicts, true);

  const safeCheck = buildLibraryOrganizationPlan({
    ...defaults,
    rows: [row()],
  });
  const unsafeOutcome = applyOrganizationPlanInspection(safeCheck, {
    root: "C:/Anime",
    safe: false,
    conflicts: [],
  });
  assert.equal(unsafeOutcome.plan.hasBlockingConflicts, true);
});

test("frontend suffix resolution syncs matched subtitles, preserves flags, and skips reserved targets", () => {
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    conflictBehavior: "suffix",
    filenameTemplate: "{episode_title}.{extension}",
    rows: [
      row({
        original: "a.mkv",
        fullPath: "C:/Anime/A/a.mkv",
        episodeTitle: "Pilot",
        subtitleSidecars: [
          {
            original: "a.en.forced.ass",
            fullPath: "C:/Anime/A/a.en.forced.ass",
            language: "en",
            flags: "forced",
            matched: true,
          },
        ],
      }),
      row({
        original: "b.mkv",
        fullPath: "C:/Anime/B/b.mkv",
        episodeTitle: "Pilot",
        subtitleSidecars: [
          {
            original: "b.en.forced.ass",
            fullPath: "C:/Anime/B/b.en.forced.ass",
            language: "en",
            flags: "forced",
            matched: true,
          },
        ],
      }),
      row({
        original: "Pilot (2).mkv",
        fullPath: "C:/Anime/C/Pilot (2).mkv",
        episodeTitle: "Pilot (2)",
      }),
    ],
  });
  assert.equal(plan.rows[0].proposedName, "Pilot.mkv");
  assert.equal(
    plan.rows[0].subtitlePlans[0].proposedName,
    "Pilot.en.forced.ass",
  );
  assert.equal(plan.rows[1].proposedName, "Pilot (3).mkv");
  assert.equal(
    plan.rows[1].subtitlePlans[0].proposedName,
    "Pilot (3).en.forced.ass",
  );
  assert.equal(plan.rows[2].proposedName, "Pilot (2).mkv");
  assert.equal(plan.counts.blocked, 0);

  const subCollision = buildLibraryOrganizationPlan({
    ...defaults,
    conflictBehavior: "suffix",
    filenameTemplate: "Pilot.{extension}",
    rows: [
      row({
        original: "a.mkv",
        fullPath: "C:/Anime/A/a.mkv",
        subtitleSidecars: [
          {
            original: "a1.en.forced.ass",
            fullPath: "C:/Anime/A/a1.en.forced.ass",
            language: "en",
            flags: "forced",
            matched: true,
          },
          {
            original: "a2.en.forced.ass",
            fullPath: "C:/Anime/A/a2.en.forced.ass",
            language: "en",
            flags: "forced",
            matched: true,
          },
        ],
      }),
    ],
  });
  assert.equal(
    subCollision.rows[0].subtitlePlans[1].proposedName,
    "Pilot (2).en.forced.ass",
  );
});

test("backend video suffix-target syncs subtitle stem, requests reinspection, and keeps source blocks", () => {
  const plan = buildLibraryOrganizationPlan({
    ...defaults,
    conflictBehavior: "suffix",
    filenameTemplate: "Pilot.{extension}",
    rows: [
      row({
        original: "ep1.mkv",
        fullPath: "C:/Anime/Downloads/ep1.mkv",
        subtitleSidecars: [
          {
            original: "ep1.en.forced.ass",
            fullPath: "C:/Anime/Downloads/ep1.en.forced.ass",
            language: "en",
            flags: "forced",
            matched: true,
          },
        ],
      }),
    ],
  });
  const pass1 = applyOrganizationPlanInspection(plan, {
    root: "C:/Anime",
    safe: true,
    conflicts: [
      {
        code: "suffix-target",
        sourcePath: "C:/Anime/Downloads/ep1.mkv",
        targetPath: plan.rows[0].proposedPath,
        message: "A numeric suffix will avoid the existing target.",
        suggestedTarget: "C:/Anime/Jujutsu Kaisen/Season 01/Pilot (3).mkv",
      },
      {
        code: "target-exists",
        sourcePath: "C:/Anime/Downloads/ep1.en.forced.ass",
        targetPath: plan.rows[0].subtitlePlans[0].proposedPath,
        message: "Obsolete unsuffixed subtitle collision.",
      },
    ],
  });
  assert.equal(pass1.needsReinspection, true);
  assert.equal(pass1.plan.rows[0].proposedName, "Pilot (3).mkv");
  assert.equal(
    pass1.plan.rows[0].subtitlePlans[0].proposedName,
    "Pilot (3).en.forced.ass",
  );
  assert.equal(pass1.plan.rows[0].action, "rename-and-move");
  assert.equal(pass1.plan.hasBlockingConflicts, false);

  const unresolvedPass2 = applyOrganizationPlanInspection(
    pass1.plan,
    {
      root: "C:/Anime",
      safe: true,
      conflicts: [
        {
          code: "suffix-target",
          sourcePath: "C:/Anime/Downloads/ep1.mkv",
          targetPath: pass1.plan.rows[0].proposedPath,
          message: "Still collides.",
          suggestedTarget: "C:/Anime/Jujutsu Kaisen/Season 01/Pilot (4).mkv",
        },
      ],
    },
    { isReinspection: true },
  );
  assert.equal(unresolvedPass2.needsReinspection, false);
  assert.equal(unresolvedPass2.plan.rows[0].action, "blocked");
  assert.equal(unresolvedPass2.plan.hasBlockingConflicts, true);

  const sourceBlocked = applyOrganizationPlanInspection(plan, {
    root: "C:/Anime",
    safe: false,
    conflicts: [
      {
        code: "suffix-target",
        sourcePath: "C:/Anime/Downloads/ep1.mkv",
        targetPath: plan.rows[0].proposedPath,
        message: "A numeric suffix will avoid the existing target.",
        suggestedTarget: "C:/Anime/Jujutsu Kaisen/Season 01/Pilot (3).mkv",
      },
      {
        code: "source-unavailable",
        sourcePath: "C:/Anime/Downloads/ep1.en.forced.ass",
        targetPath: plan.rows[0].subtitlePlans[0].proposedPath,
        message: "Source file is unavailable.",
      },
    ],
  });
  assert.equal(sourceBlocked.plan.rows[0].action, "blocked");
  assert.equal(sourceBlocked.plan.rows[0].subtitlePlans[0].action, "blocked");
  assert.equal(sourceBlocked.plan.hasBlockingConflicts, true);
  assert.equal(sourceBlocked.needsReinspection, false);

  // If bounded Pass 2 still returns subtitle suffix-target, fail closed and disable Apply.
  const subUnresolvedPass2 = applyOrganizationPlanInspection(
    pass1.plan,
    {
      root: "C:/Anime",
      safe: true,
      conflicts: [
        {
          code: "suffix-target",
          sourcePath: "C:/Anime/Downloads/ep1.en.forced.ass",
          targetPath: pass1.plan.rows[0].subtitlePlans[0].proposedPath,
          message: "Subtitle still collides.",
          suggestedTarget:
            "C:/Anime/Jujutsu Kaisen/Season 01/Pilot (4).en.forced.ass",
        },
      ],
    },
    { isReinspection: true },
  );
  assert.equal(subUnresolvedPass2.needsReinspection, false);
  assert.equal(subUnresolvedPass2.plan.rows[0].action, "blocked");
  assert.equal(
    subUnresolvedPass2.plan.rows[0].subtitlePlans[0].action,
    "blocked",
  );
  assert.equal(subUnresolvedPass2.plan.hasBlockingConflicts, true);
});

test("sanitizes illegal Windows filename characters and preserves extension on dotted episode titles", () => {
  const plan = buildLibraryOrganizationPlan({
    root: "C:/Anime/MHA",
    title: "My Hero Academia",
    provider: "TVmaze",
    filenameTemplate:
      "{series_title} S{season:02} E{episode:02} - {episode_title}",
    folderTemplate: "{series_title}/Season {season:02}",
    folderOrganizationEnabled: false,
    rows: [
      row({
        original: "S02E09 - Bakugo vs. Uraraka.mkv",
        fullPath: "C:/Anime/MHA/S02E09 - Bakugo vs. Uraraka.mkv",
        detectedSeason: 2,
        episode: 9,
        detectedEpisode: 9,
        episodeTitle: "Bakugo vs. Uraraka",
        subtitleSidecars: [
          {
            original: "S02E09 - Bakugo vs. Uraraka.en.srt",
            fullPath: "C:/Anime/MHA/S02E09 - Bakugo vs. Uraraka.en.srt",
            language: "en",
            flags: "",
            matched: true,
          },
        ],
      }),
      row({
        original: "S02E10 - Shoto Todoroki Origin.mkv",
        fullPath: "C:/Anime/MHA/S02E10 - Shoto Todoroki Origin.mkv",
        detectedSeason: 2,
        episode: 10,
        detectedEpisode: 10,
        episodeTitle: "Shoto Todoroki: Origin",
      }),
      row({
        original: "S02E11 - Special.mkv",
        fullPath: "C:/Anime/MHA/S02E11 - Special.mkv",
        detectedSeason: 2,
        episode: 11,
        detectedEpisode: 11,
        episodeTitle: 'Who? <Test> "A" / \\ | * : No. 1.5',
      }),
    ],
  });
  assert.equal(
    plan.rows[0].proposedName,
    "My Hero Academia S02 E09 - Bakugo vs. Uraraka.mkv",
  );
  assert.equal(
    plan.rows[0].subtitlePlans[0].proposedName,
    "My Hero Academia S02 E09 - Bakugo vs. Uraraka.en.srt",
  );
  assert.equal(
    plan.rows[1].proposedName,
    "My Hero Academia S02 E10 - Shoto Todoroki Origin.mkv",
  );
  assert.equal(
    plan.rows[2].proposedName,
    "My Hero Academia S02 E11 - Who Test A No. 1.5.mkv",
  );
  assert.equal(plan.counts.blocked, 0);
});

test("sanitizes folder-template series titles, quotes with part suffixes, and dotted preset parity", () => {
  const folderPlan = buildLibraryOrganizationPlan({
    root: "C:/Anime",
    title: "Fate/stay night: Unlimited",
    provider: "TheMovieDB",
    filenameTemplate:
      "{series_title} S{season:02} E{episode:02} - {episode_title}",
    folderTemplate: "{series_title}/Season {season:02}",
    folderOrganizationEnabled: true,
    quotes: true,
    rows: [
      row({
        original: "ep1.mkv",
        fullPath: "C:/Anime/Downloads/ep1.mkv",
        detectedSeason: 1,
        episode: 1,
        detectedEpisode: 1,
        episodeTitle: "Part: One -II-",
      }),
    ],
  });
  assert.equal(
    folderPlan.rows[0].relativeDestination,
    "Fatestay night Unlimited/Season 01",
  );
  assert.equal(
    folderPlan.rows[0].proposedName,
    "Fatestay night Unlimited S01 E01 - “Part One II”.mkv",
  );

  const dottedPlan = buildLibraryOrganizationPlan({
    root: "C:/Anime/My Hero Academia",
    title: "My Hero Academia",
    provider: "TVmaze",
    filenameTemplate: "{title}.S{season}E{episode}.{episodeTitle}",
    folderTemplate: "{series_title}/Season {season:02}",
    folderOrganizationEnabled: true,
    rows: [
      row({
        original: "ep10.mkv",
        fullPath: "C:/Anime/My Hero Academia/Downloads/ep10.mkv",
        detectedSeason: 2,
        episode: 10,
        detectedEpisode: 10,
        episodeTitle: "Shoto Todoroki: Origin",
      }),
    ],
  });
  assert.equal(
    dottedPlan.rows[0].proposedName,
    "My.Hero.Academia.S02E10.Shoto.Todoroki.Origin.mkv",
  );
  assert.equal(dottedPlan.rows[0].relativeDestination, "Season 02");
  assert.equal(
    dottedPlan.rows[0].proposedPath,
    "C:/Anime/My Hero Academia/Season 02/My.Hero.Academia.S02E10.Shoto.Todoroki.Origin.mkv",
  );

  const dottedRootPlan = buildLibraryOrganizationPlan({
    root: "C:/Anime",
    title: "My Hero Academia",
    provider: "TVmaze",
    filenameTemplate: "{title}.S{season}E{episode}.{episodeTitle}",
    folderTemplate: "{series_title}/Season {season:02}",
    folderOrganizationEnabled: true,
    rows: [
      row({
        original: "ep10.mkv",
        fullPath: "C:/Anime/Downloads/ep10.mkv",
        detectedSeason: 2,
        episode: 10,
        detectedEpisode: 10,
        episodeTitle: "Shoto Todoroki: Origin",
      }),
    ],
  });
  assert.equal(
    dottedRootPlan.rows[0].relativeDestination,
    "My Hero Academia/Season 02",
  );
});

test("PR #90: blocks empty title when filename or folder template uses title, while allowing title-less templates", () => {
  for (const blankTitle of ["", "   "]) {
    const blocked = buildLibraryOrganizationPlan({
      ...defaults,
      title: blankTitle,
      rows: [
        row({
          subtitleSidecars: [
            {
              original: "Jujutsu Kaisen E01.en.srt",
              fullPath: "C:/Anime/Downloads/Jujutsu Kaisen E01.en.srt",
              language: "en",
              flags: "",
              matched: true,
            },
          ],
        }),
      ],
    });
    assert.equal(blocked.hasBlockingConflicts, true);
    assert.equal(blocked.counts.blocked, 1);
    assert.equal(blocked.counts.actionable, 0);
    assert.equal(blocked.rows[0].action, "blocked");
    assert.equal(blocked.rows[0].subtitlePlans[0].action, "blocked");
    assert.match(
      blocked.rows[0].conflicts.join(" "),
      /Enter a series or movie title/,
    );
    assert.deepEqual(collectInspectableOrganizationCandidates(blocked), []);
  }

  const folderOnlyBlocked = buildLibraryOrganizationPlan({
    ...defaults,
    title: "",
    filenameTemplate: "Episode {episode:02}.{extension}",
    folderTemplate: "{series_title}/Season {season:02}",
    folderOrganizationEnabled: true,
    rows: [row()],
  });
  assert.equal(folderOnlyBlocked.hasBlockingConflicts, true);
  assert.equal(folderOnlyBlocked.rows[0].action, "blocked");

  const titlelessAllowed = buildLibraryOrganizationPlan({
    ...defaults,
    title: "",
    filenameTemplate: "Episode {episode:02}.{extension}",
    folderTemplate: "Season {season:02}",
    folderOrganizationEnabled: true,
    rows: [row()],
  });
  assert.equal(titlelessAllowed.hasBlockingConflicts, false);
  assert.equal(titlelessAllowed.rows[0].proposedName, "Episode 01.mkv");
  assert.equal(titlelessAllowed.rows[0].relativeDestination, "Season 01");
});

test("PR #90: App.tsx passes trimmed title to Review plan and updates status on Library auto-refresh", () => {
  const appSrc = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(appSrc, /\btitle:\s*title\s*\|\|\s*"Series Title"/);
  assert.match(appSrc, /title:\s*title\.trim\(\)/);
  assert.match(
    appSrc,
    /const libraryContentsChanged = hasWatchedFolderContentsChanged\(\s*snapshotRows,\s*mergedRows,?\s*\);/,
  );
  assert.match(
    appSrc,
    /else if \(libraryContentsChanged\)\s*\{\s*setStatus\(\s*`Library updated automatically: \$\{finalRows\.length\} video file/,
  );
});
