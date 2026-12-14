import test from "node:test";
import assert from "node:assert/strict";
import {
  beginPeopleRequest,
  cancelPendingPeopleRequest,
  categorizeExternalLinks,
  completePeopleRequest,
  createEmptyPeopleState,
  createEmptyShowEntry,
  failPeopleRequest,
  filterVerifiedStreamingEpisodes,
  formatEpisodeDuration,
  formatCountryOfOrigin,
  formatDateRange,
  formatDisplayDate,
  formatEpisodesCoverage,
  formatExternalLinkQualifier,
  formatNextAiringSummary,
  formatRankingParts,
  formatRankingSummary,
  formatShowEnumLabel,
  formatShowSeasonYear,
  formatUnixDate,
  formatUnixUTCTimestamp,
  formatWatchStatusLabel,
  mergePeoplePage,
  nextPeoplePageToLoad,
  parseStreamingEpisodeTitle,
  partitionAndSortRelations,
  popShowNav,
  pushShowNav,
  resetEntryForRefresh,
  resolveEpisodesTabCount,
  retryPeoplePageTarget,
  safeShowHttpsUrl,
  safeShowPortraitUrl,
  selectVisibleTags,
  sortStatusDistribution,
  splitSpoilerTags,
  splitSynopsisContent,
  splitSynopsisParagraphs,
  updateShowNavTitle,
} from "./showDetails.js";

test("safeShowHttpsUrl allows clean https URLs and rejects unsafe schemes", () => {
  assert.equal(
    safeShowHttpsUrl("https://anilist.co/anime/113415"),
    "https://anilist.co/anime/113415",
  );
  assert.equal(safeShowHttpsUrl("javascript:alert(1)"), undefined);
  assert.equal(safeShowHttpsUrl("http://example.com"), undefined);
  assert.equal(safeShowHttpsUrl("https://user:pass@example.com"), undefined);
});

test("splitSynopsisContent separates notes/source and only collapses truly long synopses", () => {
  assert.deepEqual(
    splitSynopsisParagraphs("First line.\n\nSecond\ncontinued.\n\n\nThird."),
    ["First line.", "Second continued.", "Third."],
  );

  const shortWithNote = splitSynopsisContent(
    "Short intro.\n\nSecond paragraph.\n\nThird paragraph.\n\n(Source: Crunchyroll)\n\nNote: Early premiere.",
  );
  assert.equal(shortWithNote.body.length, 3);
  assert.equal(shortWithNote.notes.length, 2);
  assert.equal(shortWithNote.shouldCollapse, false);

  const longText = Array.from(
    { length: 5 },
    (_, i) => `P${i + 1}: ` + "x".repeat(320),
  ).join("\n\n");
  const longParsed = splitSynopsisContent(longText);
  assert.equal(longParsed.shouldCollapse, true);
  assert.equal(longParsed.previewParagraphs.length, 3);
});

test("spoiler tags stay hidden by default and reveal even with >18 safe tags or 0 safe tags", () => {
  const { safe, spoilers } = splitSpoilerTags([
    { name: "Action", isSpoiler: false },
    { name: "Secret Twist", isSpoiler: true },
  ]);
  assert.equal(safe.length, 1);
  assert.equal(spoilers.length, 1);

  const manyTags = [
    ...Array.from({ length: 22 }, (_, i) => ({
      name: `Safe ${i + 1}`,
      isSpoiler: false,
    })),
    { name: "Plot Reveal", isSpoiler: true },
  ];
  const hidden = selectVisibleTags(manyTags, false, 18);
  assert.equal(hidden.visible.length, 18);
  assert.equal(hidden.spoilerCount, 1);
  assert.equal(hidden.hiddenSafeCount, 4);
  assert.equal(
    hidden.visible.some((t) => t.isSpoiler),
    false,
  );

  const revealed = selectVisibleTags(manyTags, true, 18);
  assert.equal(revealed.visible.length, 19);
  assert.equal(revealed.visible[18].name, "Plot Reveal");

  const spoilerOnly = selectVisibleTags(
    [{ name: "Ending Spoiler", isSpoiler: true }],
    false,
  );
  assert.equal(spoilerOnly.visible.length, 0);
  assert.equal(spoilerOnly.safeCount, 0);
  assert.equal(spoilerOnly.spoilerCount, 1);
});

test("formatting helpers handle dates, enums, rankings, statuses, countries, and airing", () => {
  assert.equal(formatShowEnumLabel("TV_SHORT"), "TV Short");
  assert.equal(formatShowEnumLabel("SIDE_STORY"), "Side Story");
  assert.equal(formatWatchStatusLabel("CURRENT"), "Watching");
  assert.equal(formatWatchStatusLabel("PLANNING"), "Plan to Watch");
  assert.equal(formatCountryOfOrigin("JP"), "Japan");
  assert.equal(formatDisplayDate("2020-10-03"), "Oct 3, 2020");
  assert.equal(
    formatDateRange("2020-10-03", "2021-03-27"),
    "Oct 3, 2020 – Mar 27, 2021",
  );
  assert.equal(formatUnixDate(1601683200), "Oct 3, 2020");
  assert.equal(formatShowSeasonYear("FALL", 2020, "2020-10-03"), "Fall 2020");

  assert.deepEqual(
    formatRankingParts({
      rank: 2,
      type: "RATED",
      format: "TV",
      year: 2023,
      season: "SUMMER",
      allTime: false,
    }),
    { headline: "#2 Highest Rated", scope: "TV · Summer 2023" },
  );
  assert.equal(
    formatRankingSummary({
      rank: 18,
      type: "POPULAR",
      format: "TV",
      allTime: true,
    }),
    "#18 Most Popular · TV · All-Time",
  );

  const ordered = sortStatusDistribution([
    { status: "CURRENT", amount: 10 },
    { status: "DROPPED", amount: 2 },
    { status: "COMPLETED", amount: 50 },
  ]);
  assert.deepEqual(
    ordered.map((x) => x.status),
    ["COMPLETED", "CURRENT", "DROPPED"],
  );

  const baseNow = 1_765_000_000_000;
  const futureAiring = formatNextAiringSummary(
    { episode: 12, airingAt: Math.floor(baseNow / 1000) + 90_000 },
    baseNow,
  );
  assert.equal(futureAiring?.episode, 12);
  assert.equal(futureAiring?.countdown, "1d 1h");
  assert.equal(
    formatNextAiringSummary(
      { episode: 12, airingAt: Math.floor(baseNow / 1000) - 60 },
      baseNow,
    ),
    null,
  );
});

test("parseStreamingEpisodeTitle extracts verified labels without fabricating numbers", () => {
  assert.deepEqual(parseStreamingEpisodeTitle("Episode 1 - Ryomen Sukuna"), {
    episodeNumber: 1,
    episodeLabel: "EP 1",
    title: "Ryomen Sukuna",
    rawTitle: "Episode 1 - Ryomen Sukuna",
  });
  assert.deepEqual(parseStreamingEpisodeTitle("Episode 14.5: Recap Special"), {
    episodeNumber: null,
    episodeLabel: "EP 14.5",
    title: "Recap Special",
    rawTitle: "Episode 14.5: Recap Special",
  });
  assert.deepEqual(parseStreamingEpisodeTitle("Episode 3"), {
    episodeNumber: 3,
    episodeLabel: "EP 3",
    title: "Episode 3",
    rawTitle: "Episode 3",
  });
  assert.deepEqual(parseStreamingEpisodeTitle("Special Feature OVA"), {
    episodeNumber: null,
    episodeLabel: null,
    title: "Special Feature OVA",
    rawTitle: "Special Feature OVA",
  });
  assert.deepEqual(parseStreamingEpisodeTitle("Episode 0 - Prologue"), {
    episodeNumber: null,
    episodeLabel: null,
    title: "Episode 0 - Prologue",
    rawTitle: "Episode 0 - Prologue",
  });
});

test("partitionAndSortRelations and link qualifiers separate and disambiguate cleanly", () => {
  const { anime, source } = partitionAndSortRelations([
    {
      id: "3",
      title: "Summary Movie",
      relation: "SUMMARY",
      mediaType: "ANIME",
    },
    {
      id: "9",
      title: "Original Manga",
      relation: "SOURCE",
      mediaType: "MANGA",
    },
    { id: "2", title: "Season 2", relation: "SEQUEL", mediaType: "ANIME" },
    { id: "1", title: "Zero Prequel", relation: "PREQUEL", mediaType: "ANIME" },
  ]);
  assert.deepEqual(
    anime.map((x) => x.id),
    ["1", "2", "3"],
  );
  assert.deepEqual(
    source.map((x) => x.id),
    ["9"],
  );

  const links = [
    {
      site: "Official Site",
      type: "INFO",
      language: "Japanese",
      url: "https://example.org",
    },
    {
      site: "Twitter",
      type: "SOCIAL",
      language: "English",
      url: "https://twitter.com/Jujutsu_Kaisen_",
    },
    {
      site: "Twitter",
      type: "SOCIAL",
      url: "https://twitter.com/animejujutsu",
    },
  ];
  const grouped = categorizeExternalLinks(links);
  assert.equal(grouped.official.length, 1);
  assert.equal(grouped.other.length, 2);
  assert.equal(
    formatExternalLinkQualifier(grouped.other[0], grouped.other),
    "English",
  );
  assert.equal(
    formatExternalLinkQualifier(grouped.other[1], grouped.other),
    "@animejujutsu",
  );
});

test("named navigation history tracks titles cleanly", () => {
  let nav = pushShowNav([], "113415", "Jujutsu Kaisen");
  nav = pushShowNav(nav, "145064", "Jujutsu Kaisen Season 2");
  nav = updateShowNavTitle(nav, "145064", "Jujutsu Kaisen 2nd Season");
  assert.deepEqual(nav, [
    { id: "113415", title: "Jujutsu Kaisen" },
    { id: "145064", title: "Jujutsu Kaisen 2nd Season" },
  ]);
  const popped = popShowNav(nav);
  assert.deepEqual(popped.previous, { id: "113415", title: "Jujutsu Kaisen" });
  assert.equal(popped.stack.length, 1);
});

test("people pagination state machine prevents page skipping, duplicates, fake totals, and stuck spinners", () => {
  let state = createEmptyPeopleState();
  state = beginPeopleRequest(state, 1, 10);
  state = completePeopleRequest(
    state,
    {
      people: [
        { id: "1", name: "Gojo" },
        { id: "2", name: "Yuji" },
      ],
      hasNextPage: true,
      total: 500,
    },
    1,
    10,
    "characters",
  );
  assert.equal(state.status, "ready");
  assert.equal(state.loadedPage, 1);
  // AniList's placeholder total=500 must NOT be trusted while hasNextPage is true.
  assert.equal(state.total, 0);
  assert.equal(nextPeoplePageToLoad(state), 2);

  state = beginPeopleRequest(state, 2, 11);
  state = failPeopleRequest(state, "rate limited", 11);
  assert.equal(state.status, "error");
  assert.equal(state.items.length, 2);
  assert.equal(nextPeoplePageToLoad(state), null);
  assert.equal(retryPeoplePageTarget(state), 2);

  state = beginPeopleRequest(state, 2, 12);
  const afterStale = completePeopleRequest(
    state,
    { people: [{ id: "999", name: "Stale" }], hasNextPage: false, total: 1 },
    2,
    11,
    "characters",
  );
  assert.equal(afterStale.status, "loading");

  state = completePeopleRequest(
    state,
    {
      people: [
        { id: "2", name: "Yuji" },
        { id: "3", name: "Megumi" },
      ],
      hasNextPage: false,
      total: 500,
    },
    2,
    12,
    "characters",
  );
  assert.deepEqual(
    state.items.map((p) => p.id),
    ["1", "2", "3"],
  );
  assert.equal(state.total, 3);

  const mergedStaff = mergePeoplePage(
    [{ id: "50", name: "Director A", role: "Director" }],
    [
      { id: "50", name: "Director A", role: "Director" },
      { id: "50", name: "Director A", role: "Storyboard" },
    ],
    2,
    "staff",
  );
  assert.equal(mergedStaff.length, 2);

  state = beginPeopleRequest(state, 3, 13);
  state = cancelPendingPeopleRequest(state);
  assert.equal(state.status, "ready");
  assert.equal(state.pendingPage, 0);

  // Refresh preserves existing loaded people data while loading/after failure (canceling pending pages).
  const entry = createEmptyShowEntry("113415");
  entry.details = { id: "113415", title: "Jujutsu Kaisen" };
  entry.characters = beginPeopleRequest(state, 3, 19);
  const refreshed = resetEntryForRefresh(entry, 20);
  assert.equal(refreshed.detailsStatus, "loading");
  assert.equal(refreshed.detailsRequestId, 20);
  assert.equal(refreshed.characters.status, "ready");
  assert.equal(refreshed.characters.items.length, 3);
  assert.equal(refreshed.characters.pendingPage, 0);
});

test("formatUnixDate and formatUnixUTCTimestamp use explicit UTC with date-boundary and leap-day coverage", () => {
  // Dec 31, 2020 23:59:59 UTC -> stays Dec 31, 2020
  assert.equal(formatUnixDate(1609459199), "Dec 31, 2020");
  assert.equal(formatUnixUTCTimestamp(1609459199), "2020-12-31 23:59 UTC");

  // Jan 1, 2021 00:00:00 UTC -> flips to Jan 1, 2021
  assert.equal(formatUnixDate(1609459200), "Jan 1, 2021");
  assert.equal(formatUnixUTCTimestamp(1609459200), "2021-01-01 00:00 UTC");

  // Leap year Feb 29, 2024
  assert.equal(formatUnixDate(1709209800), "Feb 29, 2024");
  assert.equal(formatUnixUTCTimestamp(1709209800), "2024-02-29 12:30 UTC");

  // Jujutsu Kaisen Ep 1 timestamp (2020-10-02 16:25 UTC) stays explicit UTC
  assert.equal(formatUnixDate(1601655900), "Oct 2, 2020");
  assert.equal(formatUnixUTCTimestamp(1601655900), "2020-10-02 16:25 UTC");

  assert.equal(formatUnixDate(0), "");
  assert.equal(formatUnixDate(-10), "");
  assert.equal(formatUnixUTCTimestamp(Number.NaN), "");
});

test("filterVerifiedStreamingEpisodes blocks contamination while preserving recaps, specials, and multi-provider links", () => {
  // 1. Jujutsu Kaisen 0 movie contamination (24 TV eps leaked onto 1-ep Movie)
  assert.deepEqual(
    filterVerifiedStreamingEpisodes({
      format: "MOVIE",
      episodes: 1,
      streamingEpisodes: Array.from({ length: 24 }, (_, i) => ({
        title: `Episode ${i + 1} - TV Episode`,
        site: "Crunchyroll",
      })),
    }),
    [],
  );

  // 2. Jujutsu Kaisen Season 2 contamination (24 S1 eps leaked onto 23-ep Season 2)
  assert.deepEqual(
    filterVerifiedStreamingEpisodes({
      format: "TV",
      episodes: 23,
      streamingEpisodes: Array.from({ length: 24 }, (_, i) => ({
        title: `Episode ${i + 1} - S1 Title`,
        site: "Crunchyroll",
      })),
    }),
    [],
  );

  // 3. Fractional recap episodes preserved alongside main episodes
  const withRecaps = filterVerifiedStreamingEpisodes({
    format: "TV",
    episodes: 12,
    streamingEpisodes: [
      ...Array.from({ length: 12 }, (_, i) => ({
        title: `Episode ${i + 1} - Main`,
        url: `https://example.test/ep${i + 1}`,
        site: "Crunchyroll",
      })),
      {
        title: "Episode 6.5 - Mid-Season Recap",
        url: "https://example.test/ep6_5",
        site: "Crunchyroll",
      },
      {
        title: "Episode 12.5 - Season Summary",
        url: "https://example.test/ep12_5",
        site: "Crunchyroll",
      },
    ],
  });
  assert.equal(withRecaps.length, 14);
  assert.equal(withRecaps[6].title, "Episode 6.5 - Mid-Season Recap");
  assert.equal(withRecaps[13].title, "Episode 12.5 - Season Summary");

  // 4. Duplicate streaming-provider entries (distinct providers/URLs preserved; exact duplicates deduped)
  const multiProvider = filterVerifiedStreamingEpisodes({
    format: "TV",
    episodes: 2,
    streamingEpisodes: [
      {
        title: "Episode 1 - Start",
        url: "https://cr.test/1",
        site: "Crunchyroll",
      },
      {
        title: "Episode 2 - Next",
        url: "https://cr.test/2",
        site: "Crunchyroll",
      },
      {
        title: "Episode 1 - Start",
        url: "https://bili.test/1",
        site: "Bilibili",
      },
      {
        title: "Episode 2 - Next",
        url: "https://bili.test/2",
        site: "Bilibili",
      },
      {
        title: "Episode 1 - Start",
        url: "https://cr.test/1",
        site: "Crunchyroll",
      },
    ],
  });
  assert.equal(multiProvider.length, 4);

  // 5. Unnumbered specials preserved alongside episodes & single movie releases
  const withSpecials = filterVerifiedStreamingEpisodes({
    format: "TV",
    episodes: 2,
    streamingEpisodes: [
      {
        title: "Special Preview",
        url: "https://cr.test/pv",
        site: "Crunchyroll",
      },
      {
        title: "Episode 1 - Ep One",
        url: "https://cr.test/1",
        site: "Crunchyroll",
      },
      {
        title: "Episode 2 - Ep Two",
        url: "https://cr.test/2",
        site: "Crunchyroll",
      },
    ],
  });
  assert.deepEqual(
    withSpecials.map((e) => e.title),
    ["Episode 1 - Ep One", "Episode 2 - Ep Two", "Special Preview"],
  );
  const withEpisodeZero = filterVerifiedStreamingEpisodes({
    format: "TV",
    episodes: 2,
    streamingEpisodes: [
      {
        title: "Episode 0 - Prologue",
        url: "https://cr.test/0",
        site: "Crunchyroll",
      },
      {
        title: "Episode 2 - Ep Two",
        url: "https://cr.test/2",
        site: "Crunchyroll",
      },
      {
        title: "Episode 1 - Ep One",
        url: "https://cr.test/1",
        site: "Crunchyroll",
      },
    ],
  });
  assert.deepEqual(
    withEpisodeZero.map((e) => e.title),
    ["Episode 1 - Ep One", "Episode 2 - Ep Two", "Episode 0 - Prologue"],
  );
  assert.equal(
    filterVerifiedStreamingEpisodes({
      format: "MOVIE",
      episodes: 1,
      streamingEpisodes: [
        {
          title: "Full Movie",
          url: "https://cr.test/movie",
          site: "Crunchyroll",
        },
        {
          title: "Director Interview",
          url: "https://cr.test/bonus",
          site: "Crunchyroll",
        },
      ],
    }).length,
    2,
  );

  // 6. Out-of-range integer or fractional episode numbers rejected
  assert.deepEqual(
    filterVerifiedStreamingEpisodes({
      format: "OVA",
      episodes: 2,
      streamingEpisodes: [
        { title: "Episode 5 - Unrelated", site: "Crunchyroll" },
      ],
    }),
    [],
  );
  assert.deepEqual(
    filterVerifiedStreamingEpisodes({
      format: "TV",
      episodes: 12,
      streamingEpisodes: [
        { title: "Episode 13.5 - Out of range", site: "Crunchyroll" },
      ],
    }),
    [],
  );

  assert.equal(formatEpisodeDuration(105, "MOVIE", 1), "105 min");
  assert.equal(formatEpisodeDuration(24, "TV", 24), "24 min / ep");
});

test("completePeopleRequest rejects mismatched anime ID or kind with explicit error state", () => {
  let state = createEmptyPeopleState();
  state = beginPeopleRequest(state, 1, 50);

  const wrongId = completePeopleRequest(
    state,
    { id: "999", kind: "characters", people: [{ id: "1", name: "Wrong" }] },
    1,
    50,
    "characters",
    "42",
  );
  assert.equal(wrongId.status, "error");
  assert.equal(wrongId.items.length, 0);
  assert.match(wrongId.error, /mismatched anime/i);

  let state2 = beginPeopleRequest(createEmptyPeopleState(), 1, 51);
  const wrongKind = completePeopleRequest(
    state2,
    { id: "42", kind: "staff", people: [{ id: "1", name: "Wrong Kind" }] },
    1,
    51,
    "characters",
    "42",
  );
  assert.equal(wrongKind.status, "error");
  assert.match(wrongKind.error, /mismatched cast or staff/i);

  let state3 = beginPeopleRequest(createEmptyPeopleState(), 1, 52);
  const canonicalMatch = completePeopleRequest(
    state3,
    {
      id: "42",
      kind: "characters",
      people: [{ id: "7", name: "Gojo" }],
      hasNextPage: false,
    },
    1,
    52,
    "characters",
    "042",
  );
  assert.equal(canonicalMatch.status, "ready");
  assert.equal(canonicalMatch.items.length, 1);
});

test("safeShowPortraitUrl filters AniList default placeholder images while keeping real portraits", () => {
  assert.equal(
    safeShowPortraitUrl(
      "https://s4.anilist.co/file/anilistcdn/staff/large/default.jpg",
    ),
    undefined,
  );
  assert.equal(
    safeShowPortraitUrl(
      "https://s4.anilist.co/file/anilistcdn/staff/large/n95672-abc.png",
    ),
    "https://s4.anilist.co/file/anilistcdn/staff/large/n95672-abc.png",
  );
});

test("episodes tab count uses real total episodes and flags partial AniList streaming coverage", () => {
  const naruto = {
    format: "TV",
    episodes: 220,
    streamingEpisodes: Array.from({ length: 26 }, (_, i) => ({
      title: `Episode ${i + 1}`,
    })),
    airingSchedule: [],
  };
  assert.equal(resolveEpisodesTabCount(naruto), 220);

  const movieLeak = {
    format: "MOVIE",
    episodes: 1,
    streamingEpisodes: Array.from({ length: 24 }, (_, i) => ({
      title: `Episode ${i + 1}`,
    })),
    airingSchedule: [{ episode: 1, airingAt: 1640271600 }],
  };
  assert.equal(resolveEpisodesTabCount(movieLeak), 1);

  const airingUnknownTotal = {
    format: "TV",
    episodes: 0,
    streamingEpisodes: [{ title: "Episode 1" }, { title: "Episode 2" }],
    airingSchedule: [],
  };
  assert.equal(resolveEpisodesTabCount(airingUnknownTotal), 2);

  const partial = formatEpisodesCoverage(220, 26, 0);
  assert.equal(
    partial.streamingTitle,
    "Streaming Episodes on AniList (26 of 220)",
  );
  assert.match(partial.summaryNote, /26 of 220 streaming entries/);

  const complete = formatEpisodesCoverage(24, 24, 24);
  assert.equal(complete.streamingTitle, "Streaming Episodes (24)");
});

test("sorts reversed AniList streaming episodes ascending while keeping unnumbered entries in order", () => {
  const reversed = {
    format: "TV",
    episodes: 293,
    streamingEpisodes: [
      { title: "Episode 226 - Samurai vs. Science" },
      { title: "Special Preview OVA" },
      { title: "Episode 14.5: Recap" },
      { title: "Episode 2 - Boruto" },
      { title: "Episode 1 - Uzumaki Boruto!!" },
    ],
  };
  assert.deepEqual(
    filterVerifiedStreamingEpisodes(reversed).map((e) => e.title),
    [
      "Episode 1 - Uzumaki Boruto!!",
      "Episode 2 - Boruto",
      "Episode 14.5: Recap",
      "Episode 226 - Samurai vs. Science",
      "Special Preview OVA",
    ],
  );
});
test("external link qualifier uses exact Twitter and X hostnames", () => {
  const cases = [
    ["https://twitter.com/official", "@official"],
    ["https://www.twitter.com/official", "@official"],
    ["https://x.com/official", "@official"],
    ["https://www.x.com/official", "@official"],
    ["https://fake-twitter.com/official", "official"],
    ["https://twitter.com.attacker.example/official", "official"],
    ["https://notx.com/official", "official"],
    ["https://x.com.attacker.example/official", "official"],
  ];
  for (const [url, expected] of cases) {
    const link = { site: "Social", url };
    const siblings = [
      link,
      { site: "Social", url: "https://example.org/other" },
    ];
    assert.equal(formatExternalLinkQualifier(link, siblings), expected, url);
  }
});
