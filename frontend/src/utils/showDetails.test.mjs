import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
  resolveEpisodesTabBadgeCount,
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
  beginEpisodesRequest,
  completeEpisodesRequest,
  createEmptyEpisodesState,
  formatShowScoreBadge,
  pickInitialShowSeason,
  pushProviderShowNav,
  showEntryKey,
  showPeopleLabels,
  showSectionSupported,
  updateProviderShowNavTitle,
  ARTWORK_RETRY_DELAYS_MS,
  canRetryArtworkUrl,
  nextArtworkRetryDelay,
  TVMAZE_ARTWORK_STALL_MS,
  isTVmazeArtworkFallbackUrl,
  createArtworkLifecycleState,
  transitionArtworkState,
  resolveSeasonPillBadge,
  resolveSeasonSummaryEpisodeText,
  formatSeasonOverviewEpisodeLabel,
  resolveNativeEpisodesDisplayState,
  isShowDetailsSupportedForHit,
  clearShowEntriesForProvider,
  canAcceptShowDetailsResponse,
  beginShowDetailsLoad,
  createEmptyProviderShowEntry,
  pruneUnloadedShowErrors,
  providerCredentialKeyForShow,
  formatCleanShowDetailsError,
  classifyShowDetailsError,
  SHOW_DETAILS_BUSY_DELAY_MS,
  resolveDelayedShowDetailsBusy,
  SHOW_DETAILS_RETRY_FEEDBACK_MIN_MS,
  resolveShowDetailsRetryBusy,
  failEpisodesRequest,
  EPISODES_MAX_PAGE,
  mergeEpisodesPage,
  nextEpisodesPageToLoad,
  retryEpisodesPageTarget,
  hasReachedEpisodesPageLimit,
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
  assert.match(wrongId.error, /mismatched show/i);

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
test("composite showEntryKey, score badges, cast labels, and season selection stay provider-isolated", () => {
  assert.equal(showEntryKey("TVmaze", "42"), "tvmaze:42");
  assert.equal(showEntryKey("AniList", "42"), "anilist:42");
  assert.notEqual(showEntryKey("TVmaze", "42"), showEntryKey("AniList", "42"));

  assert.equal(formatShowScoreBadge(84, 100, "AniList"), "84% AniList Score");
  assert.equal(formatShowScoreBadge(8.6, 10, "TVmaze"), "8.6/10 TVmaze");
  assert.equal(formatShowScoreBadge(0, 10, "TVmaze"), "");

  assert.equal(
    showPeopleLabels({ provider: "AniList", format: "TV" }).charactersTab,
    "Characters",
  );
  assert.equal(
    showPeopleLabels({ provider: "AniList", format: "TV" }).defaultPerformer,
    "Japanese VA",
  );
  assert.equal(
    showPeopleLabels({ provider: "TVmaze", format: "Animation" }).charactersTab,
    "Cast",
  );
  assert.equal(
    showPeopleLabels({ provider: "TVmaze", format: "Animation" }).staffTab,
    "Crew",
  );
  assert.equal(
    showPeopleLabels({ provider: "TVmaze", format: "Animation" })
      .defaultPerformer,
    "Voice Cast",
  );
  assert.equal(
    showPeopleLabels({ provider: "TVmaze", format: "Scripted" })
      .defaultPerformer,
    "Performer",
  );

  assert.equal(
    pickInitialShowSeason([{ season: 1 }, { season: 2 }, { season: 3 }], 2),
    2,
  );
  assert.equal(pickInitialShowSeason([{ season: 1 }, { season: 2 }], 99), 1);
  assert.equal(pickInitialShowSeason([], 2), 0);

  let nav = pushProviderShowNav([], "TVmaze", "48450", "Jujutsu Kaisen");
  nav = updateProviderShowNavTitle(nav, "TVmaze", "48450", "JUJUTSU KAISEN");
  nav = pushProviderShowNav(nav, "AniList", "48450", "Other Show");
  assert.equal(nav.length, 2);
  assert.equal(nav[0].title, "JUJUTSU KAISEN");

  let epState = beginEpisodesRequest(createEmptyEpisodesState(), 7);
  const wrongSeason = completeEpisodesRequest(
    epState,
    {
      provider: "TVmaze",
      id: "48450",
      season: 1,
      episodes: [{ title: "Wrong" }],
    },
    7,
    "48450",
    2,
    "TVmaze",
  );
  assert.equal(wrongSeason.status, "error");
  assert.equal(wrongSeason.items.length, 0);

  const validSeason = completeEpisodesRequest(
    beginEpisodesRequest(createEmptyEpisodesState(), 8),
    {
      provider: "TVmaze",
      id: "48450",
      season: 2,
      episodes: [{ number: 1, title: "Hidden Inventory" }],
    },
    8,
    "48450",
    2,
    "TVmaze",
  );
  assert.equal(validSeason.status, "ready");
  assert.equal(validSeason.items[0].title, "Hidden Inventory");

  const tvmazeDetails = {
    provider: "TVmaze",
    attribution: {
      sections: {
        overview: { supported: true, provider: "TVmaze" },
        episodes: { supported: true, provider: "TVmaze" },
        characters: { supported: true, provider: "TVmaze" },
        staff: { supported: true, provider: "TVmaze" },
        related: { supported: false },
        statistics: { supported: false },
      },
    },
  };
  assert.equal(showSectionSupported(tvmazeDetails, "episodes"), true);
  assert.equal(showSectionSupported(tvmazeDetails, "related"), false);
  assert.equal(showSectionSupported({ provider: "AniList" }, "related"), true);
});
test("canRetryArtworkUrl enforces bounded retries for HTTPS URLs and blocks data/unsafe URLs", () => {
  assert.deepEqual(ARTWORK_RETRY_DELAYS_MS, [350, 1000]);
  const url =
    "https://static.tvmaze.com/uploads/images/medium_portrait/499/1249019.jpg";
  assert.equal(canRetryArtworkUrl(url, 0), true);
  assert.equal(nextArtworkRetryDelay(url, 0), 350);
  assert.equal(canRetryArtworkUrl(url, 1), true);
  assert.equal(nextArtworkRetryDelay(url, 1), 1000);
  assert.equal(canRetryArtworkUrl(url, 2), false);
  assert.equal(nextArtworkRetryDelay(url, 2), null);
  assert.equal(canRetryArtworkUrl("data:image/jpeg;base64,/9j/4AAQ", 0), false);
  assert.equal(canRetryArtworkUrl("http://static.tvmaze.com/a.jpg", 0), false);
  assert.equal(canRetryArtworkUrl("", 0), false);
});
test("artwork lifecycle state machine handles StrictMode mount, 2.5s stall rescue, direct/fallback races, and source changes", () => {
  assert.equal(TVMAZE_ARTWORK_STALL_MS, 2500);
  const tvmazeUrl =
    "https://static.tvmaze.com/uploads/images/medium_portrait/598/1496471.jpg";
  const anilistUrl =
    "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/1.jpg";

  assert.equal(isTVmazeArtworkFallbackUrl(tvmazeUrl), true);
  assert.equal(isTVmazeArtworkFallbackUrl(anilistUrl), false);
  assert.equal(
    isTVmazeArtworkFallbackUrl("http://static.tvmaze.com/uploads/images/1.jpg"),
    false,
  );
  assert.equal(
    isTVmazeArtworkFallbackUrl("https://static.tvmaze.com:8443/1.jpg"),
    false,
  );
  assert.equal(
    isTVmazeArtworkFallbackUrl("https://user:pass@static.tvmaze.com/1.jpg"),
    false,
  );
  assert.equal(
    isTVmazeArtworkFallbackUrl("data:image/jpeg;base64,/9j/4AAQ"),
    false,
  );

  // 1. StrictMode initial mount SOURCE_CHANGED with same props is a no-op (keeps generation=0).
  const initial = createArtworkLifecycleState(tvmazeUrl, "");
  assert.equal(
    transitionArtworkState(initial, {
      type: "SOURCE_CHANGED",
      src: tvmazeUrl,
      fallbackSrc: "",
    }),
    initial,
  );

  // 2. Direct load before 2.5s succeeds cleanly without Go fallback.
  const loadedFast = transitionArtworkState(initial, {
    type: "DIRECT_LOAD",
    generation: 0,
  });
  assert.equal(loadedFast.loaded, true);
  assert.equal(
    transitionArtworkState(loadedFast, {
      type: "STALL_TIMEOUT",
      generation: 0,
    }),
    loadedFast,
  );

  // 3. Direct image stalls at 2.5s and Go fallback succeeds.
  const stalled = transitionArtworkState(initial, {
    type: "STALL_TIMEOUT",
    generation: 0,
  });
  assert.equal(stalled.fallbackAttempted, true);
  assert.equal(stalled.fallbackInFlight, true);
  assert.equal(
    transitionArtworkState(stalled, { type: "STALL_TIMEOUT", generation: 0 }),
    stalled,
  );
  const rescued = transitionArtworkState(stalled, {
    type: "FALLBACK_SUCCESS",
    generation: 0,
    dataUrl: "data:image/jpeg;base64,AA==",
  });
  assert.equal(rescued.candidate, "data:image/jpeg;base64,AA==");
  assert.equal(rescued.generation, 1);
  assert.equal(rescued.fallbackInFlight, false);

  // 4. Direct image loads while Go fallback is running -> late Go fallback MUST NOT overwrite it.
  const directWon = transitionArtworkState(stalled, {
    type: "DIRECT_LOAD",
    generation: 0,
  });
  assert.equal(directWon.loaded, true);
  assert.equal(
    transitionArtworkState(directWon, {
      type: "FALLBACK_SUCCESS",
      generation: 0,
      dataUrl: "data:image/jpeg;base64,LATE",
    }),
    directWon,
  );

  // 5. Direct image errors while stall fallback is running -> waits; if fallback fails, transitions to failed placeholder.
  const erroredWhileInFlight = transitionArtworkState(stalled, {
    type: "DIRECT_ERROR",
    generation: 0,
  });
  assert.equal(erroredWhileInFlight.directErroredDuringFallback, true);
  assert.equal(erroredWhileInFlight.failed, false);
  const bothFailed = transitionArtworkState(erroredWhileInFlight, {
    type: "FALLBACK_FAILED",
    generation: 0,
  });
  assert.equal(bothFailed.failed, true);

  // 6. Go fallback fails while direct image is still pending -> keep waiting; later direct load succeeds.
  const fallbackFailedPending = transitionArtworkState(stalled, {
    type: "FALLBACK_FAILED",
    generation: 0,
  });
  assert.equal(fallbackFailedPending.failed, false);
  assert.equal(fallbackFailedPending.fallbackInFlight, false);
  const directLoadedAfterGoFailed = transitionArtworkState(
    fallbackFailedPending,
    {
      type: "DIRECT_LOAD",
      generation: 0,
    },
  );
  assert.equal(directLoadedAfterGoFailed.loaded, true);

  // 7. Source changes during in-flight fallback -> increments generation and discards late Go result.
  const sourceChanged = transitionArtworkState(stalled, {
    type: "SOURCE_CHANGED",
    src: anilistUrl,
    fallbackSrc: "",
  });
  assert.equal(sourceChanged.generation, 1);
  assert.equal(sourceChanged.candidate, anilistUrl);
  assert.equal(
    transitionArtworkState(sourceChanged, {
      type: "FALLBACK_SUCCESS",
      generation: 0,
      dataUrl: "data:image/jpeg;base64,STALE",
    }),
    sourceChanged,
  );
  assert.equal(
    transitionArtworkState(sourceChanged, {
      type: "STALL_TIMEOUT",
      generation: 1,
    }),
    sourceChanged,
  );

  // 8. Immediate error retries twice (350ms, 1000ms) then falls back to Go before failing.
  let errFlow = transitionArtworkState(initial, {
    type: "DIRECT_ERROR",
    generation: 0,
  });
  assert.equal(errFlow.retrying, true);
  errFlow = transitionArtworkState(errFlow, {
    type: "RETRY_TIMER_FIRED",
    generation: 0,
  });
  assert.equal(errFlow.retryAttempt, 1);
  errFlow = transitionArtworkState(errFlow, {
    type: "DIRECT_ERROR",
    generation: 0,
  });
  errFlow = transitionArtworkState(errFlow, {
    type: "RETRY_TIMER_FIRED",
    generation: 0,
  });
  assert.equal(errFlow.retryAttempt, 2);
  errFlow = transitionArtworkState(errFlow, {
    type: "DIRECT_ERROR",
    generation: 0,
  });
  assert.equal(errFlow.fallbackInFlight, true);
});
test("synchronous cache hit sets cachedInstant while async loads and resets preserve transitions", () => {
  const url =
    "https://static.tvmaze.com/uploads/images/medium_portrait/598/1496471.jpg";
  const otherUrl =
    "https://static.tvmaze.com/uploads/images/medium_portrait/547/1369314.jpg";

  // 1. Initial state has cachedInstant: false.
  const initial = createArtworkLifecycleState(url, "");
  assert.equal(initial.loaded, false);
  assert.equal(initial.cachedInstant, false);

  // 2. Verified pre-paint synchronous cache hit sets cachedInstant: true.
  const syncHit = transitionArtworkState(initial, {
    type: "DIRECT_LOAD",
    generation: 0,
    syncCacheHit: true,
  });
  assert.equal(syncHit.loaded, true);
  assert.equal(syncHit.cachedInstant, true);

  // 3. Subsequent browser onLoad for the same generation keeps cachedInstant: true cleanly.
  assert.equal(
    transitionArtworkState(syncHit, {
      type: "DIRECT_LOAD",
      generation: 0,
    }),
    syncHit,
  );

  // 4. Stale generation DIRECT_LOAD cannot mutate active state or set cachedInstant.
  assert.equal(
    transitionArtworkState(initial, {
      type: "DIRECT_LOAD",
      generation: 99,
      syncCacheHit: true,
    }),
    initial,
  );

  // 5. Normal asynchronous load keeps cachedInstant: false (fade transition preserved).
  const asyncHit = transitionArtworkState(initial, {
    type: "DIRECT_LOAD",
    generation: 0,
  });
  assert.equal(asyncHit.loaded, true);
  assert.equal(asyncHit.cachedInstant, false);

  // 6. Source change resets cachedInstant and loaded.
  const changed = transitionArtworkState(syncHit, {
    type: "SOURCE_CHANGED",
    src: otherUrl,
    fallbackSrc: "",
  });
  assert.equal(changed.loaded, false);
  assert.equal(changed.cachedInstant, false);
  assert.equal(changed.generation, 1);

  // 7. Error / retry / 2.5s Go fallback remain intact and clear cachedInstant.
  let errFlow = transitionArtworkState(changed, {
    type: "DIRECT_ERROR",
    generation: 1,
  });
  assert.equal(errFlow.cachedInstant, false);
  assert.equal(errFlow.retrying, true);
  errFlow = transitionArtworkState(errFlow, {
    type: "RETRY_TIMER_FIRED",
    generation: 1,
  });
  errFlow = transitionArtworkState(errFlow, {
    type: "DIRECT_ERROR",
    generation: 1,
  });
  errFlow = transitionArtworkState(errFlow, {
    type: "RETRY_TIMER_FIRED",
    generation: 1,
  });
  errFlow = transitionArtworkState(errFlow, {
    type: "DIRECT_ERROR",
    generation: 1,
  });
  assert.equal(errFlow.fallbackInFlight, true);
  assert.equal(errFlow.cachedInstant, false);

  const fallbackRescued = transitionArtworkState(errFlow, {
    type: "FALLBACK_SUCCESS",
    generation: 1,
    dataUrl: "data:image/jpeg;base64,AA==",
  });
  assert.equal(fallbackRescued.loaded, false);
  assert.equal(fallbackRescued.cachedInstant, false);
  assert.equal(fallbackRescued.generation, 2);
});
test("Option 2 season count helpers distinguish complete, provisional, loading, error, and ongoing series totals", () => {
  const now2026Dec = Date.UTC(2026, 11, 17);

  const jjk = {
    provider: "TVmaze",
    status: "To Be Determined",
    episodes: 0,
    seasons: [
      { season: 1, episodeCount: 24 },
      { season: 2, episodeCount: 23 },
      { season: 3, episodeCount: 12, endDate: "2026-03-26" },
    ],
  };
  assert.equal(resolveEpisodesTabCount(jjk), 0);
  assert.equal(formatSeasonOverviewEpisodeLabel(jjk.seasons[2]), "12 eps");

  const mha = {
    provider: "TVmaze",
    status: "Ended",
    episodes: 0,
    seasons: [
      { season: 1, episodeCount: 13 },
      { season: 7, episodeCount: 21 },
      { season: 8, episodeCount: 11 },
    ],
  };
  assert.equal(resolveEpisodesTabCount(mha), 45);

  const onePiece = {
    provider: "TVmaze",
    status: "Running",
    episodes: 0,
    seasons: [
      { season: 2001, episodeCount: 0, endDate: "2001-12-23" },
      { season: 2025, episodeCount: 33, endDate: "2025-12-28" },
      {
        season: 2026,
        episodeCount: 26,
        episodeCountProvisional: true,
        endDate: "2026-09-27",
      },
    ],
  };
  assert.equal(resolveEpisodesTabCount(onePiece), 0);
  assert.equal(
    formatSeasonOverviewEpisodeLabel(onePiece.seasons[2]),
    "26+ eps",
  );
  assert.deepEqual(
    resolveSeasonPillBadge(
      onePiece,
      onePiece.seasons[2],
      undefined,
      now2026Dec,
    ),
    { count: 26, provisional: true, label: "26+" },
  );

  assert.equal(
    resolveSeasonSummaryEpisodeText(
      onePiece,
      onePiece.seasons[0],
      { status: "loading", items: [] },
      now2026Dec,
    ),
    "Loading…",
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      onePiece,
      onePiece.seasons[0],
      { status: "error", items: [] },
      now2026Dec,
    ),
    "Unavailable",
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      onePiece,
      onePiece.seasons[0],
      { status: "ready", items: [] },
      now2026Dec,
    ),
    "Unconfirmed",
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      onePiece,
      onePiece.seasons[0],
      {
        status: "ready",
        items: [
          { number: 1, type: "regular", airDate: "2001-01-10" },
          { number: 2, type: "regular", airDate: "2001-01-17" },
          { number: 0, type: "significant_special", airDate: "2000-12-20" },
        ],
      },
      now2026Dec,
    ),
    "2 (+1 special)",
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      onePiece,
      onePiece.seasons[2],
      {
        status: "ready",
        items: [
          { number: 1, type: "regular", airDate: "2026-04-05" },
          { number: 2, type: "regular", airDate: "" },
          { number: 0, type: "significant_special", airDate: "" },
        ],
      },
      now2026Dec,
    ),
    "2+ (+1 special)",
  );
  assert.deepEqual(
    resolveSeasonPillBadge(
      onePiece,
      { season: 2026, episodeCount: 0, endDate: "2026-09-27" },
      {
        status: "ready",
        items: [{ number: 1, type: "regular", airDate: "2026-04-05" }],
      },
      now2026Dec,
    ),
    { count: 1, provisional: true, label: "1+" },
  );
});
test("resolveNativeEpisodesDisplayState never fabricates ready or Loading… when no request is pending", () => {
  const onePiece = {
    provider: "TVmaze",
    status: "Running",
    seasons: [{ season: 2001, episodeCount: 0 }],
  };
  const now2026Dec = Date.UTC(2026, 11, 17);

  // 1. Expected initial undefined/idle state shows loading, not empty state.
  assert.deepEqual(
    resolveNativeEpisodesDisplayState({
      isAniList: false,
      episodesSupported: true,
      episodesState: undefined,
      episodesRequestExpected: true,
    }),
    { isLoading: true, hasError: false, hasEpisodes: false, showEmpty: false },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      onePiece,
      onePiece.seasons[0],
      undefined,
      now2026Dec,
      true,
    ),
    "Loading…",
  );

  // 2. Canceled idle after failed Show Details Refresh (!episodesRequestExpected) must NOT show Loading… or No Episodes Listed.
  const canceledIdle = { status: "idle", items: [], error: "", requestId: 5 };
  assert.deepEqual(
    resolveNativeEpisodesDisplayState({
      isAniList: false,
      episodesSupported: true,
      episodesState: canceledIdle,
      episodesRequestExpected: false,
    }),
    { isLoading: false, hasError: false, hasEpisodes: false, showEmpty: false },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      onePiece,
      onePiece.seasons[0],
      canceledIdle,
      now2026Dec,
      false,
    ),
    "Unavailable",
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      onePiece,
      onePiece.seasons[0],
      undefined,
      now2026Dec,
      false,
    ),
    "Unavailable",
  );

  // 3. No Episodes Listed shows ONLY after a genuinely successful empty response (status === "ready").
  const genuineEmpty = { status: "ready", items: [], error: "", requestId: 5 };
  assert.deepEqual(
    resolveNativeEpisodesDisplayState({
      isAniList: false,
      episodesSupported: true,
      episodesState: genuineEmpty,
      episodesRequestExpected: false,
    }),
    { isLoading: false, hasError: false, hasEpisodes: false, showEmpty: true },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      onePiece,
      onePiece.seasons[0],
      genuineEmpty,
      now2026Dec,
      false,
    ),
    "Unconfirmed",
  );

  // 4. Refresh retains existing cards without showing empty state.
  const retainedLoading = {
    status: "loading",
    items: [{ number: 1, type: "regular", airDate: "2001-01-10" }],
    error: "",
    requestId: 6,
  };
  assert.deepEqual(
    resolveNativeEpisodesDisplayState({
      isAniList: false,
      episodesSupported: true,
      episodesState: retainedLoading,
      episodesRequestExpected: true,
    }),
    { isLoading: true, hasError: false, hasEpisodes: true, showEmpty: false },
  );

  // 5. Failed episode request shows error without empty state.
  const errored = {
    status: "error",
    items: [],
    error: "network error",
    requestId: 7,
  };
  assert.deepEqual(
    resolveNativeEpisodesDisplayState({
      isAniList: false,
      episodesSupported: true,
      episodesState: errored,
      episodesRequestExpected: true,
    }),
    { isLoading: false, hasError: true, hasEpisodes: false, showEmpty: false },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      onePiece,
      onePiece.seasons[0],
      errored,
      now2026Dec,
      true,
    ),
    "Unavailable",
  );

  // 6. AniList / unsupported providers stay unaffected.
  assert.deepEqual(
    resolveNativeEpisodesDisplayState({
      isAniList: true,
      episodesSupported: false,
      episodesState: genuineEmpty,
      episodesRequestExpected: false,
    }),
    { isLoading: false, hasError: false, hasEpisodes: false, showEmpty: false },
  );
});
test("isShowDetailsSupportedForHit uses selectedHit.provider regardless of dropdown provider", () => {
  const providerOptions = [
    { value: "TVmaze", supportsShowDetails: true },
    { value: "AniList", supportsShowDetails: true },
    { value: "Kitsu", supportsShowDetails: true },
    { value: "MyAnimeList", supportsShowDetails: true },
    { value: "AniDB", supportsShowDetails: true },
  ];

  assert.equal(isShowDetailsSupportedForHit(null, providerOptions), false);
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "TVmaze", id: "1" },
      providerOptions,
    ),
    true,
  );
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "AniList", id: "1" },
      providerOptions,
    ),
    true,
  );
  // Unsupported hit remains ineligible even if dropdown is on TVmaze or AniList.
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "Kitsu", id: "1" },
      providerOptions,
    ),
    true,
  );
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "MyAnimeList", id: "1" },
      providerOptions,
    ),
    true,
  );
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "AniDB", id: "1" },
      providerOptions,
    ),
    true,
  );
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "Unknown", id: "1" },
      providerOptions,
    ),
    false,
  );
  assert.equal(
    isShowDetailsSupportedForHit({ provider: "TVmaze", id: "1" }),
    true,
  );
  assert.equal(
    isShowDetailsSupportedForHit({ provider: "Kitsu", id: "1" }),
    true,
  );
});

test("createArtworkLifecycleState with fallback-only source does not duplicate retry or Go fallback sequence", () => {
  const fallbackOnlyUrl =
    "https://static.tvmaze.com/uploads/images/medium_portrait/598/1496471.jpg";
  let state = createArtworkLifecycleState("", fallbackOnlyUrl);
  assert.equal(state.candidate, fallbackOnlyUrl);
  assert.equal(state.usingFallbackSrc, true);

  // Two retries (350 ms, 1000 ms), then one Go fallback -> if Go fails, immediately fails (no duplicate pass).
  state = transitionArtworkState(state, {
    type: "DIRECT_ERROR",
    generation: 0,
  });
  assert.equal(state.retrying, true);
  state = transitionArtworkState(state, {
    type: "RETRY_TIMER_FIRED",
    generation: 0,
  });
  state = transitionArtworkState(state, {
    type: "DIRECT_ERROR",
    generation: 0,
  });
  assert.equal(state.retrying, true);
  state = transitionArtworkState(state, {
    type: "RETRY_TIMER_FIRED",
    generation: 0,
  });
  state = transitionArtworkState(state, {
    type: "DIRECT_ERROR",
    generation: 0,
  });
  assert.equal(state.fallbackInFlight, true);
  assert.equal(state.failed, false);

  state = transitionArtworkState(state, {
    type: "FALLBACK_FAILED",
    generation: 0,
  });
  assert.equal(state.failed, true);
  assert.equal(state.generation, 0);
  assert.equal(state.retryAttempt, 2);
});

test("TVmaze pill and summary counts distinguish verified, provisional, partial, stale order, specials-only, and retained Refresh", () => {
  const now2026Dec = Date.UTC(2026, 11, 17);

  // A. Verified trustworthy total=24, partial 10 regular episodes loaded -> 10/24 and 10 of 24.
  const endedSeries = {
    provider: "TVmaze",
    status: "Ended",
    seasons: [{ season: 1, episodeCount: 24, endDate: "2021-03-26" }],
  };
  const partial10 = {
    status: "ready",
    items: Array.from({ length: 10 }, (_, idx) => ({
      number: idx + 1,
      type: "regular",
      airDate: "2020-10-03",
    })),
  };
  assert.deepEqual(
    resolveSeasonPillBadge(
      endedSeries,
      endedSeries.seasons[0],
      partial10,
      now2026Dec,
    ),
    { count: 10, provisional: true, label: "10/24" },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      endedSeries,
      endedSeries.seasons[0],
      partial10,
      now2026Dec,
    ),
    "10 of 24",
  );

  // B. Unverified / ongoing episodeOrder=24 (future endDate on final Running season) is never presented as confirmed final 24.
  const ongoingOrderSeries = {
    provider: "TVmaze",
    status: "Running",
    seasons: [{ season: 1, episodeCount: 24, endDate: "2027-03-26" }],
  };
  assert.deepEqual(
    resolveSeasonPillBadge(
      ongoingOrderSeries,
      ongoingOrderSeries.seasons[0],
      undefined,
      now2026Dec,
    ),
    { count: 24, provisional: true, label: "24+" },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      ongoingOrderSeries,
      ongoingOrderSeries.seasons[0],
      undefined,
      now2026Dec,
    ),
    "24+",
  );
  assert.equal(
    formatSeasonOverviewEpisodeLabel(
      ongoingOrderSeries.seasons[0],
      ongoingOrderSeries,
      now2026Dec,
    ),
    "24+ eps",
  );
  assert.deepEqual(
    resolveSeasonPillBadge(
      ongoingOrderSeries,
      ongoingOrderSeries.seasons[0],
      partial10,
      now2026Dec,
    ),
    { count: 10, provisional: true, label: "10+" },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      ongoingOrderSeries,
      ongoingOrderSeries.seasons[0],
      partial10,
      now2026Dec,
    ),
    "10+",
  );

  // D. Stale under-counted episodeOrder=12 when 13 regular episodes actually loaded.
  const stalePast = {
    provider: "TVmaze",
    status: "Ended",
    seasons: [{ season: 1, episodeCount: 12, endDate: "2021-03-26" }],
  };
  const loaded13 = {
    status: "ready",
    items: Array.from({ length: 13 }, (_, idx) => ({
      number: idx + 1,
      type: "regular",
      airDate: "2020-10-03",
    })),
  };
  assert.deepEqual(
    resolveSeasonPillBadge(
      stalePast,
      stalePast.seasons[0],
      loaded13,
      now2026Dec,
    ),
    { count: 13, provisional: false, label: "13" },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      stalePast,
      stalePast.seasons[0],
      loaded13,
      now2026Dec,
    ),
    "13",
  );

  const staleOngoing = {
    provider: "TVmaze",
    status: "Running",
    seasons: [{ season: 1, episodeCount: 12, endDate: "2027-03-26" }],
  };
  assert.deepEqual(
    resolveSeasonPillBadge(
      staleOngoing,
      staleOngoing.seasons[0],
      loaded13,
      now2026Dec,
    ),
    { count: 13, provisional: true, label: "13+" },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      staleOngoing,
      staleOngoing.seasons[0],
      loaded13,
      now2026Dec,
    ),
    "13+",
  );

  // E. Specials-only loaded items.
  const specialsOnly = {
    status: "ready",
    items: [{ number: 0, type: "significant_special", airDate: "2020-10-01" }],
  };
  assert.deepEqual(
    resolveSeasonPillBadge(
      {
        provider: "TVmaze",
        status: "Running",
        seasons: [{ season: 1, episodeCount: 0 }],
      },
      { season: 1, episodeCount: 0 },
      specialsOnly,
      now2026Dec,
    ),
    { count: 0, provisional: false, label: "" },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      {
        provider: "TVmaze",
        status: "Running",
        seasons: [{ season: 1, episodeCount: 0 }],
      },
      { season: 1, episodeCount: 0 },
      specialsOnly,
      now2026Dec,
    ),
    "1 special",
  );
  assert.deepEqual(
    resolveSeasonPillBadge(
      endedSeries,
      endedSeries.seasons[0],
      specialsOnly,
      now2026Dec,
    ),
    { count: 0, provisional: true, label: "0/24" },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      endedSeries,
      endedSeries.seasons[0],
      specialsOnly,
      now2026Dec,
    ),
    "0 of 24 (+1 special)",
  );

  // F. Retained episode cards during active Refresh keep pill and summary consistent.
  const retainedRefresh = {
    status: "loading",
    items: [
      ...Array.from({ length: 13 }, (_, idx) => ({
        number: idx + 1,
        type: "regular",
        airDate: "2020-10-03",
      })),
      { number: 0, type: "significant_special", airDate: "2020-12-01" },
    ],
  };
  assert.deepEqual(
    resolveSeasonPillBadge(
      stalePast,
      stalePast.seasons[0],
      retainedRefresh,
      now2026Dec,
    ),
    { count: 13, provisional: false, label: "13" },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      stalePast,
      stalePast.seasons[0],
      retainedRefresh,
      now2026Dec,
    ),
    "13 (+1 special)",
  );
});
test("TheMovieDB Show Details eligibility excludes Movie hits and isolates provider keys", () => {
  const providerOptions = [
    { value: "TVmaze", supportsShowDetails: true },
    { value: "AniList", supportsShowDetails: true },
    { value: "TheMovieDB", supportsShowDetails: true },
    { value: "Kitsu", supportsShowDetails: false },
  ];

  // TMDB TV hits are eligible; TMDB Movie or missing mediaType hits are ineligible regardless of dropdown.
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "TheMovieDB", id: "1396", mediaType: "TV" },
      providerOptions,
    ),
    true,
  );
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "TheMovieDB", id: "550", mediaType: "Movie" },
      providerOptions,
    ),
    false,
  );
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "TheMovieDB", id: "550" },
      providerOptions,
    ),
    false,
  );
  // Fallback (no providers list) also denies TMDB Movie hits.
  assert.equal(
    isShowDetailsSupportedForHit({
      provider: "TheMovieDB",
      id: "550",
      mediaType: "Movie",
    }),
    false,
  );
  assert.equal(
    isShowDetailsSupportedForHit({
      provider: "TheMovieDB",
      id: "1396",
      mediaType: "TV",
    }),
    true,
  );
  // AniList Movies remain supported as before.
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "AniList", id: "120377", mediaType: "MOVIE" },
      providerOptions,
    ),
    true,
  );

  // Composite cache keys remain distinct across AniList, TVmaze, and TheMovieDB for colliding ID 42.
  const keys = new Set([
    showEntryKey("AniList", "42"),
    showEntryKey("TVmaze", "42"),
    showEntryKey("TheMovieDB", "42"),
  ]);
  assert.equal(keys.size, 3);
});

test("TMDB Returning Series, Canceled, and Animation Voice Cast count and label semantics", () => {
  const now2026Dec = Date.UTC(2026, 11, 17);

  // 1. Finalized Canceled show with 10 regular episodes must show 10 (not 10+).
  const canceledShow = {
    provider: "TheMovieDB",
    status: "Canceled",
    episodes: 0,
    seasons: [
      {
        season: 1,
        episodeCount: 10,
        episodeCountProvisional: false,
        premiereDate: "2022-01-10",
      },
    ],
  };
  assert.equal(resolveEpisodesTabCount(canceledShow), 10);
  assert.equal(
    formatSeasonOverviewEpisodeLabel(
      canceledShow.seasons[0],
      canceledShow,
      now2026Dec,
    ),
    "10 eps",
  );
  assert.deepEqual(
    resolveSeasonPillBadge(
      canceledShow,
      canceledShow.seasons[0],
      undefined,
      now2026Dec,
    ),
    { count: 10, provisional: false, label: "10" },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      canceledShow,
      canceledShow.seasons[0],
      {
        status: "ready",
        items: Array.from({ length: 10 }, (_, i) => ({
          number: i + 1,
          type: "regular",
          airDate: "2022-01-10",
        })),
      },
      now2026Dec,
    ),
    "10",
  );

  // 2. Canceled show with provisional season or undated loaded episode stays provisional (does not assume complete).
  const canceledIncomplete = {
    provider: "TheMovieDB",
    status: "Canceled",
    seasons: [{ season: 1, episodeCount: 10, episodeCountProvisional: true }],
  };
  assert.equal(resolveEpisodesTabCount(canceledIncomplete), 0);
  assert.equal(
    formatSeasonOverviewEpisodeLabel(
      canceledIncomplete.seasons[0],
      canceledIncomplete,
      now2026Dec,
    ),
    "10+ eps",
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      canceledShow,
      canceledShow.seasons[0],
      {
        status: "ready",
        items: Array.from({ length: 10 }, (_, i) => ({
          number: i + 1,
          type: "regular",
          airDate: i === 9 ? "" : "2022-01-10",
        })),
      },
      now2026Dec,
    ),
    "10+",
  );

  // 3. Returning Series final season stays provisional while completed Season 1 stays verified.
  const returningShow = {
    provider: "TheMovieDB",
    status: "Returning Series",
    episodes: 0,
    seasons: [
      {
        season: 1,
        episodeCount: 24,
        episodeCountProvisional: false,
        premiereDate: "2020-10-03",
      },
      {
        season: 2,
        episodeCount: 12,
        episodeCountProvisional: true,
        premiereDate: "2026-01-09",
      },
    ],
  };
  assert.equal(resolveEpisodesTabCount(returningShow), 0);
  assert.equal(formatShowEnumLabel("Returning Series"), "Returning Series");
  assert.equal(
    formatSeasonOverviewEpisodeLabel(
      returningShow.seasons[0],
      returningShow,
      now2026Dec,
    ),
    "24 eps",
  );
  assert.equal(
    formatSeasonOverviewEpisodeLabel(
      returningShow.seasons[1],
      returningShow,
      now2026Dec,
    ),
    "12+ eps",
  );
  assert.deepEqual(
    resolveSeasonPillBadge(
      returningShow,
      returningShow.seasons[1],
      undefined,
      now2026Dec,
    ),
    { count: 12, provisional: true, label: "12+" },
  );

  // 4. TMDB animation with format="Scripted" and genres=["Animation"] uses Voice Cast; live-action uses Performer.
  assert.equal(
    showPeopleLabels({
      provider: "TheMovieDB",
      format: "Scripted",
      genres: ["Animation", "Action & Adventure"],
    }).defaultPerformer,
    "Voice Cast",
  );
  assert.equal(
    showPeopleLabels({
      provider: "TheMovieDB",
      format: "Scripted",
      genres: ["Drama", "Crime"],
    }).defaultPerformer,
    "Performer",
  );
});
test("TMDB episode_type values standard, finale, and mid_season mark undated seasons provisional while keeping specials and dated completed seasons accurate", () => {
  const now2026Dec = Date.UTC(2026, 11, 17);
  const tmdbOngoing = {
    provider: "TheMovieDB",
    status: "Returning Series",
    seasons: [
      {
        season: 1,
        episodeCount: 3,
        episodeCountProvisional: false,
        premiereDate: "2024-01-10",
      },
      {
        season: 2,
        episodeCount: 3,
        episodeCountProvisional: false,
        premiereDate: "2026-01-10",
      },
    ],
  };
  const tmdbCanceled = {
    provider: "TheMovieDB",
    status: "Canceled",
    seasons: [
      {
        season: 1,
        episodeCount: 3,
        episodeCountProvisional: false,
        premiereDate: "2024-01-10",
      },
    ],
  };

  for (const epType of ["standard", "finale", "mid_season"]) {
    const undatedState = {
      status: "ready",
      items: [
        { number: 1, type: "standard", airDate: "2024-01-10" },
        { number: 2, type: epType, airDate: "" },
        { number: 3, type: "standard", airDate: "2024-01-24" },
      ],
    };
    assert.deepEqual(
      resolveSeasonPillBadge(
        tmdbOngoing,
        tmdbOngoing.seasons[0],
        undatedState,
        now2026Dec,
      ),
      { count: 3, provisional: true, label: "3+" },
      `ongoing ${epType} pill`,
    );
    assert.equal(
      resolveSeasonSummaryEpisodeText(
        tmdbOngoing,
        tmdbOngoing.seasons[0],
        undatedState,
        now2026Dec,
      ),
      "3+",
      `ongoing ${epType} summary`,
    );
    assert.deepEqual(
      resolveSeasonPillBadge(
        tmdbCanceled,
        tmdbCanceled.seasons[0],
        undatedState,
        now2026Dec,
      ),
      { count: 3, provisional: true, label: "3+" },
      `canceled undated ${epType} pill`,
    );
    assert.equal(
      resolveSeasonSummaryEpisodeText(
        tmdbCanceled,
        tmdbCanceled.seasons[0],
        undatedState,
        now2026Dec,
      ),
      "3+",
      `canceled undated ${epType} summary`,
    );
  }

  // All regular episodes dated + an undated special remains finalized (3) on Canceled/Ended and Returning S1.
  const datedWithSpecial = {
    status: "ready",
    items: [
      { number: 1, type: "standard", airDate: "2024-01-10" },
      { number: 2, type: "mid_season", airDate: "2024-01-17" },
      { number: 3, type: "finale", airDate: "2024-01-24" },
      { number: 0, type: "significant_special", airDate: "" },
    ],
  };
  assert.deepEqual(
    resolveSeasonPillBadge(
      tmdbCanceled,
      tmdbCanceled.seasons[0],
      datedWithSpecial,
      now2026Dec,
    ),
    { count: 3, provisional: false, label: "3" },
  );
  assert.equal(
    resolveSeasonSummaryEpisodeText(
      tmdbCanceled,
      tmdbCanceled.seasons[0],
      datedWithSpecial,
      now2026Dec,
    ),
    "3 (+1 special)",
  );
  assert.deepEqual(
    resolveSeasonPillBadge(
      tmdbOngoing,
      tmdbOngoing.seasons[0],
      datedWithSpecial,
      now2026Dec,
    ),
    { count: 3, provisional: false, label: "3" },
  );
  // Active final season on Returning Series stays provisional even when all regular episodes are dated.
  assert.deepEqual(
    resolveSeasonPillBadge(
      tmdbOngoing,
      tmdbOngoing.seasons[1],
      datedWithSpecial,
      now2026Dec,
    ),
    { count: 3, provisional: true, label: "3+" },
  );
});

test("MyAnimeList Show Details eligibility, statuses, relations, badge suppression, strict no-store, and credential epoch guards", () => {
  // 1. All MAL media types are eligible regardless of dropdown provider; Unknown stays false.
  for (const mediaType of ["TV", "Movie", "OVA", "ONA", "Special", "Music"]) {
    assert.equal(
      isShowDetailsSupportedForHit({
        provider: "MyAnimeList",
        id: "40748",
        mediaType,
      }),
      true,
    );
  }
  assert.equal(
    isShowDetailsSupportedForHit({ provider: "MyAnimeList", id: "1" }),
    true,
  );
  for (const unsupported of ["Unknown"]) {
    assert.equal(
      isShowDetailsSupportedForHit({ provider: unsupported, id: "1" }),
      false,
    );
  }

  // 2. Native MAL Watch Status labels & ordering + score badge.
  assert.equal(formatWatchStatusLabel("WATCHING"), "Watching");
  assert.equal(formatWatchStatusLabel("ON_HOLD"), "On Hold");
  assert.equal(formatWatchStatusLabel("PLAN_TO_WATCH"), "Plan to Watch");
  const sortedMALStatuses = sortStatusDistribution([
    { status: "DROPPED", amount: 5 },
    { status: "ON_HOLD", amount: 10 },
    { status: "PLAN_TO_WATCH", amount: 30 },
    { status: "WATCHING", amount: 20 },
    { status: "COMPLETED", amount: 100 },
  ]);
  assert.deepEqual(
    sortedMALStatuses.map((s) => s.status),
    ["COMPLETED", "WATCHING", "PLAN_TO_WATCH", "ON_HOLD", "DROPPED"],
  );
  assert.equal(
    formatShowScoreBadge(8.62, 10, "MyAnimeList"),
    "8.62/10 MyAnimeList",
  );

  // 3. MAL relation sorting preserves native MAL relations.
  const { anime: malRels } = partitionAndSortRelations([
    { id: "3", title: "Side", relation: "SIDE_STORY", mediaType: "ANIME" },
    { id: "2", title: "Parent", relation: "PARENT_STORY", mediaType: "ANIME" },
    { id: "1", title: "Sequel", relation: "SEQUEL", mediaType: "ANIME" },
    { id: "0", title: "Prequel", relation: "PREQUEL", mediaType: "ANIME" },
  ]);
  assert.deepEqual(
    malRels.map((r) => r.id),
    ["0", "1", "2", "3"],
  );

  // 4. MAL Episodes tab shows no misleading numeric count pill while AniList/TVmaze/TMDB preserve theirs.
  const malDetails = {
    provider: "MyAnimeList",
    episodes: 24,
    attribution: {
      sections: {
        overview: { supported: true },
        episodes: { supported: false },
        characters: { supported: false },
        staff: { supported: false },
        related: { supported: true },
        statistics: { supported: true },
      },
    },
  };
  assert.equal(showSectionSupported(malDetails, "overview"), true);
  assert.equal(showSectionSupported(malDetails, "episodes"), false);
  assert.equal(showSectionSupported(malDetails, "characters"), false);
  assert.equal(showSectionSupported(malDetails, "staff"), false);
  assert.equal(showSectionSupported(malDetails, "related"), true);
  assert.equal(showSectionSupported(malDetails, "statistics"), true);
  assert.equal(resolveEpisodesTabBadgeCount(malDetails), 0);
  assert.equal(
    resolveEpisodesTabBadgeCount({
      provider: "AniList",
      episodes: 24,
    }),
    24,
  );

  // 5. Strict no-store entry clearing removes only target provider entries while preserving others.
  const mixedEntries = {
    "anilist:40748": { id: "40748", provider: "AniList" },
    "tvmaze:40748": { id: "40748", provider: "TVmaze" },
    "myanimelist:40748": { id: "40748", provider: "MyAnimeList" },
    "myanimelist:51009": { id: "51009", provider: "MyAnimeList" },
  };
  const cleared = clearShowEntriesForProvider(mixedEntries, "myanimelist");
  assert.deepEqual(Object.keys(cleared).sort(), [
    "anilist:40748",
    "tvmaze:40748",
  ]);
  assert.equal(
    clearShowEntriesForProvider(cleared, "myanimelist"),
    cleared,
    "no-op clear keeps reference equality",
  );

  // 6. Frontend credential-epoch + request-ID + open-state rejection guards (Safeguard A).
  assert.equal(
    canAcceptShowDetailsResponse({
      open: true,
      activeRequestId: 5,
      responseRequestId: 5,
      provider: "MyAnimeList",
      activeCredentialEpoch: 2,
      responseCredentialEpoch: 2,
    }),
    true,
  );
  // Stale response after Settings credential rotation while open:
  assert.equal(
    canAcceptShowDetailsResponse({
      open: true,
      activeRequestId: 5,
      responseRequestId: 5,
      provider: "MyAnimeList",
      activeCredentialEpoch: 3,
      responseCredentialEpoch: 2,
    }),
    false,
  );
  // Stale response after Force Refresh bumped activeRequestId:
  assert.equal(
    canAcceptShowDetailsResponse({
      open: true,
      activeRequestId: 6,
      responseRequestId: 5,
      provider: "MyAnimeList",
      activeCredentialEpoch: 2,
      responseCredentialEpoch: 2,
    }),
    false,
  );
  // Response arriving after dialog closed:
  assert.equal(
    canAcceptShowDetailsResponse({
      open: false,
      activeRequestId: 5,
      responseRequestId: 5,
      provider: "MyAnimeList",
      activeCredentialEpoch: 2,
      responseCredentialEpoch: 2,
    }),
    false,
  );
});

test("Show Details retry-in-place state preservation, unloaded error pruning, and error classification", () => {
  // 1. Retrying from a preload error preserves detailsError & keeps details=null so Try again never flashes skeletons.
  const erroredEntry = {
    id: "40748",
    provider: "MyAnimeList",
    detailsStatus: "error",
    details: null,
    detailsError: "MyAnimeList show details: Client ID is required",
    detailsRequestId: 4,
    characters: { status: "idle", items: [] },
    staff: { status: "idle", items: [] },
    episodesBySeason: {},
  };
  const retryingEntry = beginShowDetailsLoad(erroredEntry, 5, true);
  assert.equal(retryingEntry.detailsStatus, "loading");
  assert.equal(retryingEntry.details, null);
  assert.equal(
    retryingEntry.detailsError,
    "MyAnimeList show details: Client ID is required",
  );
  assert.equal(retryingEntry.detailsRequestId, 5);
  assert.equal(retryingEntry.provider, "MyAnimeList");

  // Refreshing a loaded show still clears stale refresh error banner while keeping loaded details visible.
  const loadedWithRefreshError = {
    ...erroredEntry,
    details: { id: "40748", title: "Jujutsu Kaisen" },
    detailsError: "MyAnimeList show details returned HTTP 429",
  };
  const refreshingLoaded = beginShowDetailsLoad(
    loadedWithRefreshError,
    6,
    true,
  );
  assert.equal(refreshingLoaded.detailsStatus, "loading");
  assert.equal(refreshingLoaded.detailsError, "");
  assert.equal(refreshingLoaded.details.title, "Jujutsu Kaisen");

  // 2. pruneUnloadedShowErrors removes failed unloaded entries on dialog close while keeping ready entries intact.
  const mixed = {
    "anilist:1": { detailsStatus: "ready", details: { id: "1" } },
    "anilist:2": {
      detailsStatus: "error",
      details: null,
      detailsError: "Timeout",
    },
  };
  const pruned = pruneUnloadedShowErrors(mixed);
  assert.deepEqual(Object.keys(pruned), ["anilist:1"]);
  assert.equal(pruneUnloadedShowErrors(pruned), pruned);

  // 3. Error classification & prefix stripping across providers.
  assert.equal(providerCredentialKeyForShow("MyAnimeList"), "mal");
  assert.equal(providerCredentialKeyForShow("TheMovieDB"), "tmdb");
  assert.equal(providerCredentialKeyForShow("AniList"), null);

  const missingMal = classifyShowDetailsError(
    "MyAnimeList show details: Client ID is required",
    "MyAnimeList",
  );
  assert.equal(missingMal.kind, "missing-credentials");
  assert.equal(missingMal.title, "MyAnimeList Client ID required");
  assert.equal(missingMal.detail, "");
  assert.equal(missingMal.canConfigureSettings, true);

  const rejectedMal = classifyShowDetailsError(
    "MyAnimeList show details returned HTTP 401: invalid token",
    "MyAnimeList",
  );
  assert.equal(rejectedMal.kind, "invalid-credentials");
  assert.equal(rejectedMal.canConfigureSettings, true);
  assert.equal(
    rejectedMal.detail,
    "MyAnimeList returned HTTP 401: invalid token",
  );

  const rateLimited = classifyShowDetailsError(
    "AniList show details returned HTTP 429: Wait 18s",
    "AniList",
  );
  assert.equal(rateLimited.kind, "rate-limited");
  assert.equal(rateLimited.canConfigureSettings, false);

  const notFound = classifyShowDetailsError(
    "TVmaze show details returned HTTP 404: Not Found",
    "TVmaze",
  );
  assert.equal(notFound.kind, "not-found");
  assert.equal(
    formatCleanShowDetailsError(
      "TheMovieDB show details: invalid ID",
      "TheMovieDB",
    ),
    "invalid ID",
  );

  // 4. Initial skeleton delay & calm 350ms retry feedback hold (no 1ms blink, clears immediately when details load).
  assert.equal(SHOW_DETAILS_BUSY_DELAY_MS, 150);
  assert.equal(resolveDelayedShowDetailsBusy(true, false), false);
  assert.equal(resolveDelayedShowDetailsBusy(false, true), false);
  assert.equal(resolveDelayedShowDetailsBusy(true, true), true);

  assert.equal(SHOW_DETAILS_RETRY_FEEDBACK_MIN_MS, 350);
  assert.equal(
    resolveShowDetailsRetryBusy({
      retrying: true,
      feedbackHoldActive: true,
      hasDetails: false,
    }),
    true,
  );
  assert.equal(
    resolveShowDetailsRetryBusy({
      retrying: false,
      feedbackHoldActive: true,
      hasDetails: false,
    }),
    true,
  );
  assert.equal(
    resolveShowDetailsRetryBusy({
      retrying: true,
      feedbackHoldActive: false,
      hasDetails: false,
    }),
    true,
  );
  assert.equal(
    resolveShowDetailsRetryBusy({
      retrying: false,
      feedbackHoldActive: false,
      hasDetails: false,
    }),
    false,
  );
  assert.equal(
    resolveShowDetailsRetryBusy({
      retrying: true,
      feedbackHoldActive: true,
      hasDetails: true,
    }),
    false,
  );
});

test("Kitsu Show Details eligibility, labels, and incremental episode pagination state machine", () => {
  for (const mediaType of ["TV", "Movie", "OVA", "ONA", "Special", "Music"]) {
    assert.equal(
      isShowDetailsSupportedForHit({ provider: "Kitsu", id: "1", mediaType }),
      true,
    );
  }
  assert.equal(formatShowScoreBadge(85.9, 100, "Kitsu"), "85.9% Kitsu Score");
  const labels = showPeopleLabels({ provider: "Kitsu" });
  assert.equal(labels.charactersTab, "Characters");
  assert.equal(labels.staffTab, "Staff");
  assert.match(labels.emptyCharacters, /Kitsu/);
  for (const sec of [
    "overview",
    "episodes",
    "characters",
    "staff",
    "related",
    "statistics",
  ]) {
    assert.equal(showSectionSupported({ provider: "Kitsu" }, sec), true);
  }

  // Incremental merge, dedupe by Kitsu ID, native ordering preserved, page 1 reset.
  let epState = beginEpisodesRequest(createEmptyEpisodesState(), 10, 1);
  epState = completeEpisodesRequest(
    epState,
    {
      provider: "Kitsu",
      id: "12",
      season: 0,
      page: 1,
      hasNextPage: true,
      total: 42,
      episodes: [
        { id: "e2", season: 1, number: 2, title: "Ep 2" },
        { id: "e1", season: 1, number: 1, title: "Ep 1" },
      ],
    },
    10,
    "12",
    0,
    "Kitsu",
    1,
  );
  assert.deepEqual(
    epState.items.map((e) => e.id),
    ["e1", "e2"],
  );
  assert.equal(nextEpisodesPageToLoad(epState), 2);

  // Page 2 failure retains page 1 and retries page 2 (never wipes loaded items).
  let p2Loading = beginEpisodesRequest(epState, 11, 2);
  let p2Failed = failEpisodesRequest(p2Loading, "Kitsu 429", 11);
  assert.equal(p2Failed.items.length, 2);
  assert.equal(p2Failed.status, "error");
  assert.equal(retryEpisodesPageTarget(p2Failed), 2);

  // Retry page 2 appends & deduplicates e2 cleanly; end-of-list disables Load more.
  let p2Retry = beginEpisodesRequest(p2Failed, 12, 2);
  let p2Done = completeEpisodesRequest(
    p2Retry,
    {
      provider: "Kitsu",
      id: "12",
      season: 0,
      page: 2,
      hasNextPage: false,
      total: 3,
      episodes: [
        { id: "e2", season: 1, number: 2, title: "Ep 2 Duplicate" },
        { id: "e3", season: 1, number: 3, title: "Ep 3" },
      ],
    },
    12,
    "12",
    0,
    "Kitsu",
    2,
  );
  assert.deepEqual(
    p2Done.items.map((e) => e.id),
    ["e1", "e2", "e3"],
  );
  assert.equal(p2Done.items[1].title, "Ep 2");
  assert.equal(nextEpisodesPageToLoad(p2Done), null);

  // Stale request ID rejected cleanly.
  assert.equal(
    completeEpisodesRequest(
      p2Retry,
      { provider: "Kitsu", id: "12", episodes: [] },
      999,
      "12",
      0,
      "Kitsu",
      2,
    ),
    p2Retry,
  );

  // Page 100 explicit limit notice helper.
  assert.equal(EPISODES_MAX_PAGE, 100);
  assert.equal(
    hasReachedEpisodesPageLimit(
      { loadedPage: 100, total: 2500, items: new Array(2000) },
      2500,
    ),
    true,
  );
  assert.equal(
    hasReachedEpisodesPageLimit(
      { loadedPage: 72, total: 1421, items: new Array(1421) },
      1421,
    ),
    false,
  );
});

test("TheTVDB Show Details eligibility, sections, labels, country names, credential epoch, and pagination", () => {
  const providerOptions = [
    { value: "TVmaze", supportsShowDetails: true },
    { value: "AniList", supportsShowDetails: true },
    { value: "TheMovieDB", supportsShowDetails: true },
    { value: "MyAnimeList", supportsShowDetails: true },
    { value: "Kitsu", supportsShowDetails: true },
    { value: "TheTVDB", supportsShowDetails: true },
    { value: "OMDb" },
    { value: "AniDB" },
  ];

  // TV series only; Movie and missing mediaType excluded with and without providerOptions.
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "TheTVDB", id: "377543", mediaType: "TV" },
      providerOptions,
    ),
    true,
  );
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "TheTVDB", id: "377543", mediaType: "TV series" },
      providerOptions,
    ),
    true,
  );
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "TheTVDB", id: "100", mediaType: "Movie" },
      providerOptions,
    ),
    false,
  );
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "TheTVDB", id: "100" },
      providerOptions,
    ),
    false,
  );
  assert.equal(
    isShowDetailsSupportedForHit({
      provider: "TheTVDB",
      id: "377543",
      mediaType: "TV",
    }),
    true,
  );
  assert.equal(
    isShowDetailsSupportedForHit({
      provider: "TheTVDB",
      id: "100",
      mediaType: "Movie",
    }),
    false,
  );
  for (const unsupported of ["Unknown"]) {
    assert.equal(
      isShowDetailsSupportedForHit(
        { provider: unsupported, id: "1", mediaType: "TV" },
        providerOptions,
      ),
      false,
    );
  }

  // Native default sections (Related and Statistics hidden).
  assert.equal(showSectionSupported({ provider: "TheTVDB" }, "overview"), true);
  assert.equal(showSectionSupported({ provider: "TheTVDB" }, "episodes"), true);
  assert.equal(
    showSectionSupported({ provider: "TheTVDB" }, "characters"),
    true,
  );
  assert.equal(showSectionSupported({ provider: "TheTVDB" }, "staff"), true);
  assert.equal(showSectionSupported({ provider: "TheTVDB" }, "related"), false);
  assert.equal(
    showSectionSupported({ provider: "TheTVDB" }, "statistics"),
    false,
  );

  // Cast/Crew labels and Animation Voice Cast.
  const animeLabels = showPeopleLabels({
    provider: "TheTVDB",
    format: "TV",
    genres: ["Action", "Anime"],
  });
  assert.equal(animeLabels.charactersTab, "Cast");
  assert.equal(animeLabels.staffTab, "Crew");
  assert.equal(animeLabels.defaultPerformer, "Voice Cast");
  assert.equal(
    showPeopleLabels({ provider: "TheTVDB", format: "TV", genres: ["Drama"] })
      .defaultPerformer,
    "Performer",
  );

  // Country ISO-3 normalization.
  assert.equal(formatCountryOfOrigin("JPN"), "Japan");
  assert.equal(formatCountryOfOrigin("USA"), "United States");
  assert.equal(formatCountryOfOrigin("GBR"), "United Kingdom");
  assert.equal(formatCountryOfOrigin("KOR"), "South Korea");

  // Credential classification & epoch guards.
  assert.equal(providerCredentialKeyForShow("TheTVDB"), "tvdb");
  const missingKey = classifyShowDetailsError(
    "TheTVDB show details: API key is required",
    "TheTVDB",
  );
  assert.equal(missingKey.kind, "missing-credentials");
  assert.equal(missingKey.title, "TheTVDB API key required");
  assert.equal(missingKey.canConfigureSettings, true);
  const badKey = classifyShowDetailsError(
    "TheTVDB show details returned HTTP 401: TheTVDB rejected the configured API key",
    "TheTVDB",
  );
  assert.equal(badKey.kind, "invalid-credentials");
  assert.equal(badKey.title, "TheTVDB API key rejected");
  assert.equal(badKey.canConfigureSettings, true);

  assert.equal(
    canAcceptShowDetailsResponse({
      open: true,
      activeRequestId: 9,
      responseRequestId: 9,
      provider: "TheTVDB",
      activeCredentialEpoch: 2,
      responseCredentialEpoch: 2,
    }),
    true,
  );
  assert.equal(
    canAcceptShowDetailsResponse({
      open: true,
      activeRequestId: 9,
      responseRequestId: 9,
      provider: "TheTVDB",
      activeCredentialEpoch: 3,
      responseCredentialEpoch: 2,
    }),
    false,
  );

  // Composite key isolation & provider-scoped clearing.
  const keys = new Set([
    showEntryKey("AniList", "42"),
    showEntryKey("TVmaze", "42"),
    showEntryKey("TheMovieDB", "42"),
    showEntryKey("MyAnimeList", "42"),
    showEntryKey("Kitsu", "42"),
    showEntryKey("TheTVDB", "42"),
  ]);
  assert.equal(keys.size, 6);
  const cleared = clearShowEntriesForProvider(
    {
      "thetvdb:42": { id: "42" },
      "anilist:42": { id: "42" },
      "kitsu:42": { id: "42" },
    },
    "thetvdb",
  );
  assert.deepEqual(Object.keys(cleared).sort(), ["anilist:42", "kitsu:42"]);

  // Specials (Season 0) & incremental 50-item UI episode pagination + failure preservation.
  let sp = beginEpisodesRequest(createEmptyEpisodesState(), 20, 1);
  sp = completeEpisodesRequest(
    sp,
    {
      provider: "TheTVDB",
      id: "377543",
      season: 0,
      page: 1,
      hasNextPage: false,
      total: 2,
      episodes: [
        { id: "s1", season: 0, number: 1, type: "special", title: "Special 1" },
        { id: "s2", season: 0, number: 2, type: "special", title: "Special 2" },
      ],
    },
    20,
    "377543",
    0,
    "TheTVDB",
    1,
  );
  assert.equal(sp.status, "ready");
  assert.deepEqual(
    sp.items.map((e) => e.id),
    ["s1", "s2"],
  );

  let s11 = beginEpisodesRequest(createEmptyEpisodesState(), 21, 1);
  s11 = completeEpisodesRequest(
    s11,
    {
      provider: "TheTVDB",
      id: "81797",
      season: 11,
      page: 1,
      hasNextPage: true,
      total: 3,
      episodes: [
        { id: "e1", season: 11, number: 1, title: "Ep 1" },
        { id: "e2", season: 11, number: 2, title: "Ep 2" },
      ],
    },
    21,
    "81797",
    11,
    "TheTVDB",
    1,
  );
  assert.equal(nextEpisodesPageToLoad(s11), 2);
  let p2Fail = failEpisodesRequest(
    beginEpisodesRequest(s11, 22, 2),
    "HTTP 429",
    22,
  );
  assert.equal(p2Fail.items.length, 2);
  assert.equal(retryEpisodesPageTarget(p2Fail), 2);
  let p2Ok = completeEpisodesRequest(
    beginEpisodesRequest(p2Fail, 23, 2),
    {
      provider: "TheTVDB",
      id: "81797",
      season: 11,
      page: 2,
      hasNextPage: false,
      total: 3,
      episodes: [
        { id: "e2", season: 11, number: 2, title: "Dup Ignored" },
        { id: "e3", season: 11, number: 3, title: "Ep 3" },
      ],
    },
    23,
    "81797",
    11,
    "TheTVDB",
    2,
  );
  assert.deepEqual(
    p2Ok.items.map((e) => e.id),
    ["e1", "e2", "e3"],
  );
  assert.equal(nextEpisodesPageToLoad(p2Ok), null);
});

test("OMDb Show Details eligibility (Movie & TV), IMDb score badge, countries, credential epoch, and error handling", () => {
  const providerOptions = [
    { value: "TVmaze", supportsShowDetails: true },
    { value: "AniList", supportsShowDetails: true },
    { value: "TheMovieDB", supportsShowDetails: true },
    { value: "MyAnimeList", supportsShowDetails: true },
    { value: "Kitsu", supportsShowDetails: true },
    { value: "TheTVDB", supportsShowDetails: true },
    { value: "OMDb", supportsShowDetails: true },
    { value: "AniDB" },
  ];

  // Movies & TV series are eligible; episode / missing mediaType excluded; Unknown stays false.
  for (const mediaType of ["TV", "TV series", "Movie"]) {
    assert.equal(
      isShowDetailsSupportedForHit(
        { provider: "OMDb", id: "tt1375666", mediaType },
        providerOptions,
      ),
      true,
    );
    assert.equal(
      isShowDetailsSupportedForHit({
        provider: "OMDb",
        id: "tt1375666",
        mediaType,
      }),
      true,
    );
  }
  for (const badType of [undefined, "", "episode", "Game"]) {
    assert.equal(
      isShowDetailsSupportedForHit(
        { provider: "OMDb", id: "tt1375666", mediaType: badType },
        providerOptions,
      ),
      false,
    );
    assert.equal(
      isShowDetailsSupportedForHit({
        provider: "OMDb",
        id: "tt1375666",
        mediaType: badType,
      }),
      false,
    );
  }
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "Unknown", id: "1", mediaType: "TV" },
      providerOptions,
    ),
    false,
  );

  // Sections for TV vs Movie (Related & Statistics unsupported).
  assert.equal(
    showSectionSupported({ provider: "OMDb", format: "TV" }, "overview"),
    true,
  );
  assert.equal(
    showSectionSupported({ provider: "OMDb", format: "TV" }, "episodes"),
    true,
  );
  assert.equal(
    showSectionSupported({ provider: "OMDb", format: "TV" }, "characters"),
    true,
  );
  assert.equal(
    showSectionSupported({ provider: "OMDb", format: "TV" }, "staff"),
    true,
  );
  assert.equal(
    showSectionSupported({ provider: "OMDb", format: "TV" }, "related"),
    false,
  );
  assert.equal(
    showSectionSupported({ provider: "OMDb", format: "TV" }, "statistics"),
    false,
  );
  assert.equal(
    showSectionSupported({ provider: "OMDb", format: "MOVIE" }, "episodes"),
    false,
  );

  // IMDb score badge formatting.
  assert.equal(formatShowScoreBadge(8.5, 10, "OMDb"), "8.5/10 IMDb");
  assert.equal(formatShowScoreBadge(8.8, 10, "OMDb"), "8.8/10 IMDb");
  assert.equal(formatShowScoreBadge(8.1, 10, "TVmaze"), "8.1/10 TVmaze");

  // Full country names preserve natural casing while ISO codes still expand.
  assert.equal(
    formatCountryOfOrigin("Japan, United States"),
    "Japan, United States",
  );
  assert.equal(
    formatCountryOfOrigin("United Kingdom, United States"),
    "United Kingdom, United States",
  );
  assert.equal(formatCountryOfOrigin("JPN"), "Japan");
  assert.equal(formatCountryOfOrigin("USA"), "United States");

  // Credential key, error classification (incl. OMDb "Request limit reached!"), and epoch guards.
  assert.equal(providerCredentialKeyForShow("OMDb"), "omdb");
  const missingKey = classifyShowDetailsError(
    "OMDb show details: API key is required",
    "OMDb",
  );
  assert.equal(missingKey.kind, "missing-credentials");
  assert.equal(missingKey.title, "OMDb API key required");
  assert.equal(missingKey.canConfigureSettings, true);
  const invalidKey = classifyShowDetailsError(
    "OMDb show details: Invalid API key!",
    "OMDb",
  );
  assert.equal(invalidKey.kind, "invalid-credentials");
  assert.equal(invalidKey.title, "OMDb API key rejected");
  assert.equal(invalidKey.canConfigureSettings, true);
  const reqLimit = classifyShowDetailsError(
    "OMDb show details: Request limit reached!",
    "OMDb",
  );
  assert.equal(reqLimit.kind, "rate-limited");
  assert.equal(reqLimit.title, "OMDb rate limit reached");

  assert.equal(
    canAcceptShowDetailsResponse({
      open: true,
      activeRequestId: 5,
      responseRequestId: 5,
      provider: "OMDb",
      activeCredentialEpoch: 2,
      responseCredentialEpoch: 2,
    }),
    true,
  );
  assert.equal(
    canAcceptShowDetailsResponse({
      open: true,
      activeRequestId: 5,
      responseRequestId: 5,
      provider: "OMDb",
      activeCredentialEpoch: 3,
      responseCredentialEpoch: 2,
    }),
    false,
  );

  // Composite key isolation & provider-scoped clearing.
  const cleared = clearShowEntriesForProvider(
    {
      "omdb:tt12343534": { id: "tt12343534" },
      "thetvdb:377543": { id: "377543" },
      "anilist:42": { id: "42" },
    },
    "omdb",
  );
  assert.deepEqual(Object.keys(cleared).sort(), [
    "anilist:42",
    "thetvdb:377543",
  ]);
});

test("AniDB Show Details eligibility, anime labels, sections, score badge, pagination, epoch guards, and error classification", () => {
  const providerOptions = [
    { value: "TVmaze", supportsShowDetails: true },
    { value: "AniList", supportsShowDetails: true },
    { value: "TheMovieDB", supportsShowDetails: true },
    { value: "MyAnimeList", supportsShowDetails: true },
    { value: "Kitsu", supportsShowDetails: true },
    { value: "TheTVDB", supportsShowDetails: true },
    { value: "OMDb", supportsShowDetails: true },
    { value: "AniDB", supportsShowDetails: true },
  ];

  // All AniDB anime hits are eligible, including before preview enrichment sets mediaType.
  for (const mediaType of [
    undefined,
    "",
    "TV Series",
    "Movie",
    "OVA",
    "Web",
    "TV Special",
    "Music Video",
  ]) {
    assert.equal(
      isShowDetailsSupportedForHit(
        { provider: "AniDB", id: "15275", mediaType },
        providerOptions,
      ),
      true,
    );
    assert.equal(
      isShowDetailsSupportedForHit({
        provider: "AniDB",
        id: "15275",
        mediaType,
      }),
      true,
    );
  }
  assert.equal(
    isShowDetailsSupportedForHit(
      { provider: "Unknown", id: "1", mediaType: "TV" },
      providerOptions,
    ),
    false,
  );

  // Sections & anime-catalog labels.
  assert.equal(showSectionSupported({ provider: "AniDB" }, "overview"), true);
  assert.equal(showSectionSupported({ provider: "AniDB" }, "episodes"), true);
  assert.equal(showSectionSupported({ provider: "AniDB" }, "characters"), true);
  assert.equal(showSectionSupported({ provider: "AniDB" }, "staff"), true);
  assert.equal(showSectionSupported({ provider: "AniDB" }, "related"), true);
  assert.equal(
    showSectionSupported({ provider: "AniDB" }, "statistics"),
    false,
  );

  const labels = showPeopleLabels({ provider: "AniDB", format: "TV" });
  assert.equal(labels.charactersTab, "Characters");
  assert.equal(labels.staffTab, "Staff");
  assert.equal(labels.defaultPerformer, "Japanese VA");

  // 10-point score badge.
  assert.equal(formatShowScoreBadge(7.81, 10, "AniDB"), "7.81/10 AniDB");

  // Credential key, error classification (Client ID + AniDB temporary block / ban), and epoch guards.
  assert.equal(providerCredentialKeyForShow("AniDB"), "anidb");
  const missingClient = classifyShowDetailsError(
    "AniDB show details: Client ID is required",
    "AniDB",
  );
  assert.equal(missingClient.kind, "missing-credentials");
  assert.equal(missingClient.title, "AniDB Client ID required");
  assert.equal(missingClient.canConfigureSettings, true);

  const invalidClient = classifyShowDetailsError(
    "AniDB show details: client version is invalid",
    "AniDB",
  );
  assert.equal(invalidClient.kind, "invalid-credentials");
  assert.equal(invalidClient.title, "AniDB Client ID rejected");
  assert.equal(invalidClient.canConfigureSettings, true);

  const bannedErr = classifyShowDetailsError(
    "AniDB show details: AniDB temporarily blocked further requests; cached metadata remains available; try again later",
    "AniDB",
  );
  assert.equal(bannedErr.kind, "rate-limited");
  assert.equal(bannedErr.title, "AniDB rate limit reached");

  assert.equal(
    canAcceptShowDetailsResponse({
      open: true,
      activeRequestId: 7,
      responseRequestId: 7,
      provider: "AniDB",
      activeCredentialEpoch: 2,
      responseCredentialEpoch: 2,
    }),
    true,
  );
  assert.equal(
    canAcceptShowDetailsResponse({
      open: true,
      activeRequestId: 7,
      responseRequestId: 7,
      provider: "AniDB",
      activeCredentialEpoch: 3,
      responseCredentialEpoch: 2,
    }),
    false,
  );

  // 50-item release pagination & provider-scoped clearing.
  let epState = beginEpisodesRequest(undefined, 1, 1);
  epState = completeEpisodesRequest(
    epState,
    {
      provider: "AniDB",
      id: "15275",
      season: 1,
      page: 1,
      hasNextPage: true,
      total: 55,
      episodes: Array.from({ length: 50 }, (_, idx) => ({
        id: String(1001 + idx),
        season: 1,
        number: idx + 1,
        type: "regular",
        title: `Ep ${idx + 1}`,
        provider: "AniDB",
      })),
    },
    1,
    "15275",
    1,
    "AniDB",
    1,
  );
  assert.equal(epState.items.length, 50);
  assert.equal(nextEpisodesPageToLoad(epState), 2);

  const cleared = clearShowEntriesForProvider(
    {
      "anidb:15275": { id: "15275" },
      "omdb:tt12343534": { id: "tt12343534" },
      "anilist:42": { id: "42" },
    },
    "anidb",
  );
  assert.deepEqual(Object.keys(cleared).sort(), [
    "anilist:42",
    "omdb:tt12343534",
  ]);
});

test("Fix A: Show Details main-tab focus-visible and TMDB logo button styling contracts", () => {
  const cssSrc = readFileSync(
    new URL("../components/show-details/showDetails.css", import.meta.url),
    "utf8",
  );
  const sourcesSrc = readFileSync(
    new URL(
      "../components/show-details/ShowDetailsSourcesTab.tsx",
      import.meta.url,
    ),
    "utf8",
  );

  // Finding A: Main tabs keep active-tab accent underline styling and get an
  // unclipped, high-contrast inset :focus-visible ring plus transparent
  // outline fallback for Windows forced-colors mode.
  assert.match(
    cssSrc,
    /\.rensaku-sd \.sd-tab\[data-state="active"\]\s*\{[^}]*border-bottom-color:\s*var\(--accent\)\s*!important;/,
  );
  const tabFocusMatch = cssSrc.match(
    /\.rensaku-sd \.sd-tab:focus-visible\s*\{([^}]*)\}/,
  );
  assert.ok(tabFocusMatch, "missing .rensaku-sd .sd-tab:focus-visible rule");
  assert.match(
    tabFocusMatch[1],
    /--sd-focus-ring:\s*color-mix\(in srgb,\s*var\(--accent\) 50%,\s*var\(--text\)\);/,
  );
  assert.match(tabFocusMatch[1], /outline:\s*2px solid transparent;/);
  assert.match(tabFocusMatch[1], /outline-offset:\s*-2px;/);
  assert.match(
    tabFocusMatch[1],
    /box-shadow:\s*inset 0 0 0 2px var\(--sd-focus-ring\);/,
  );

  // Finding B: TMDB attribution logo button uses scoped .sd-logo-btn to
  // neutralize unlayered controls.css button chrome while keeping accessible
  // labeling, attribution link, hover/active feedback, and focus ring.
  const logoBaseMatch = cssSrc.match(
    /\.rensaku-sd \.sd-logo-btn\s*\{([^}]*)\}/,
  );
  assert.ok(logoBaseMatch, "missing .rensaku-sd .sd-logo-btn base rule");
  assert.match(logoBaseMatch[1], /height:\s*auto;/);
  assert.match(logoBaseMatch[1], /min-height:\s*0;/);
  assert.match(logoBaseMatch[1], /padding:\s*2px;/);
  assert.match(logoBaseMatch[1], /border:\s*0\s*!important;/);
  assert.match(logoBaseMatch[1], /background:\s*transparent\s*!important;/);

  const logoHoverMatch = cssSrc.match(
    /\.rensaku-sd \.sd-logo-btn:hover:not\(:disabled\)\s*\{([^}]*)\}/,
  );
  assert.ok(logoHoverMatch, "missing .sd-logo-btn hover rule");
  assert.match(logoHoverMatch[1], /background:\s*transparent\s*!important;/);
  assert.match(logoHoverMatch[1], /border-color:\s*transparent\s*!important;/);
  assert.match(logoHoverMatch[1], /opacity:\s*1;/);

  const logoActiveMatch = cssSrc.match(
    /\.rensaku-sd \.sd-logo-btn:active:not\(:disabled\)\s*\{([^}]*)\}/,
  );
  assert.ok(logoActiveMatch, "missing .sd-logo-btn active rule");
  assert.match(logoActiveMatch[1], /background:\s*transparent\s*!important;/);
  assert.match(logoActiveMatch[1], /transform:\s*scale\(0\.97\);/);

  const logoFocusMatch = cssSrc.match(
    /\.rensaku-sd \.sd-logo-btn:focus-visible\s*\{([^}]*)\}/,
  );
  assert.ok(logoFocusMatch, "missing .sd-logo-btn :focus-visible rule");
  assert.match(
    logoFocusMatch[1],
    /--sd-focus-ring:\s*color-mix\(in srgb,\s*var\(--accent\) 50%,\s*var\(--text\)\);/,
  );
  assert.match(logoFocusMatch[1], /outline:\s*2px solid transparent;/);
  assert.match(
    logoFocusMatch[1],
    /box-shadow:\s*0 0 0 2px var\(--sd-focus-ring\);/,
  );

  assert.match(
    sourcesSrc,
    /onClick=\{\(\) => BrowserOpenURL\("https:\/\/www\.themoviedb\.org"\)\}(?:(?!<\/button>)[\s\S])*?title="Open TheMovieDB"(?:(?!<\/button>)[\s\S])*?aria-label="Open TheMovieDB"(?:(?!<\/button>)[\s\S])*?className="sd-logo-btn"(?:(?!<\/button>)[\s\S])*?src="\/provider-logos\/tmdb_short\.svg"(?:(?!<\/button>)[\s\S])*?alt="TMDB"/,
  );
});

test("TMDB Show Details credential-epoch wiring and mirrored stale-response lifecycle safety", () => {
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

  // 1. Source-contract wiring across App -> SidebarMetadataControls -> SelectedMetadataPreview -> ShowDetailsDialog.
  //    (Verifies prop forwarding and guards exist in TSX; mounted React/WebView2 rendering is NOT executed here.)
  const appSrc = read("../App.tsx");
  const sidebarSrc = read("../components/SidebarMetadataControls.tsx");
  const previewSrc = read("../components/SelectedMetadataPreview.tsx");
  const dialogSrc = read("../components/ShowDetailsDialog.tsx");

  assert.match(appSrc, /tmdbCredentialEpoch=\{tmdbCredentialEpoch\}/);
  assert.match(sidebarSrc, /tmdbCredentialEpoch\?:\s*number;/);
  assert.match(sidebarSrc, /tmdbCredentialEpoch\s*=\s*0,/);
  assert.match(sidebarSrc, /tmdbCredentialEpoch=\{tmdbCredentialEpoch\}/);
  assert.match(previewSrc, /tmdbCredentialEpoch\?:\s*number;/);
  assert.match(previewSrc, /tmdbCredentialEpoch\s*=\s*0,/);
  assert.match(previewSrc, /tmdbCredentialEpoch=\{tmdbCredentialEpoch\}/);

  assert.match(dialogSrc, /tmdbCredentialEpoch\s*=\s*0,/);
  assert.match(dialogSrc, /tmdbCredentialEpoch\?:\s*number;/);
  assert.match(
    dialogSrc,
    /const tmdbCredentialEpochRef = useRef<number>\(tmdbCredentialEpoch\);/,
  );
  assert.match(
    dialogSrc,
    /const prevTmdbCredentialEpochRef = useRef<number>\(tmdbCredentialEpoch\);/,
  );
  assert.equal(
    (
      dialogSrc.match(
        /if \(pl === "themoviedb"\) return tmdbCredentialEpochRef\.current;/g,
      ) || []
    ).length,
    3,
    "expected activeEpochFor, peopleEpochFor, and episodesEpochFor to read tmdbCredentialEpochRef",
  );
  assert.match(
    dialogSrc,
    /if \(prevTmdbCredentialEpochRef\.current === tmdbCredentialEpoch\) return;[\s\S]*?episodeGroupRequestRef\.current \+= 1;[\s\S]*?clearAllTMDBShowEntries\(entriesRef\.current\)[\s\S]*?clearAllTMDBEpisodeGroupsCache\([\s\S]*?activeProvider\.toLowerCase\(\) === "themoviedb"[\s\S]*?loadDetailsFor\(activeProvider, activeID, true\);/,
  );
  assert.match(
    dialogSrc,
    /const capturedGroupEpoch = isTMDBGroup\s*\?\s*tmdbCredentialEpochRef\.current\s*:\s*0;/,
  );
  assert.match(
    dialogSrc,
    /activeEpochFor\(targetProvider\) !== capturedEpoch \|\|\s*!canAcceptShowDetailsResponse\(/,
  );
  assert.match(
    dialogSrc,
    /activeEpochFor\(targetProvider\) === capturedEpoch &&\s*canAcceptShowDetailsResponse\(/,
  );

  // 2. Executable behavioral simulation mirroring ShowDetailsDialog's exact TMDB epoch + cache-isolation rules.
  const tmdbKey = showEntryKey("TheMovieDB", "95479");
  const tmdbOtherKey = showEntryKey("TheMovieDB", "1429");
  const anilistKey = showEntryKey("AniList", "113415");
  const malKey = showEntryKey("MyAnimeList", "40748");
  const createState = () => ({
    open: true,
    activeProvider: "TheMovieDB",
    activeID: "95479",
    activeGroupId: "grp1",
    requestCounter: 0,
    groupRequestCounter: 0,
    tmdbEpoch: 0,
    entries: {
      [tmdbKey]: {
        ...createEmptyProviderShowEntry("TheMovieDB", "95479"),
        detailsStatus: "ready",
        details: { provider: "TheMovieDB", id: "95479", title: "Old TMDB" },
      },
      [tmdbOtherKey]: {
        ...createEmptyProviderShowEntry("TheMovieDB", "1429"),
        detailsStatus: "ready",
        details: { provider: "TheMovieDB", id: "1429", title: "Other TMDB" },
      },
      [anilistKey]: {
        ...createEmptyProviderShowEntry("AniList", "113415"),
        detailsStatus: "ready",
        details: { provider: "AniList", id: "113415", title: "AniList Show" },
      },
      [malKey]: {
        ...createEmptyProviderShowEntry("MyAnimeList", "40748"),
        detailsStatus: "ready",
        details: { provider: "MyAnimeList", id: "40748", title: "MAL Show" },
      },
    },
    groupsCache: {
      [`${tmdbKey}:eg:grp1`]: { groupId: "grp1", title: "Old Group" },
      [`${tmdbOtherKey}:eg:grp2`]: { groupId: "grp2", title: "Other Group" },
    },
    groupStatus: "ready",
    groupError: "",
  });

  const epochFor = (s, pName) =>
    pName.toLowerCase() === "themoviedb" ? s.tmdbEpoch : 0;

  const startDetails = (s, pName, id) => {
    const key = showEntryKey(pName, id);
    const reqId = ++s.requestCounter;
    const capturedEpoch = epochFor(s, pName);
    const base = s.entries[key] ?? createEmptyProviderShowEntry(pName, id);
    s.entries = {
      ...s.entries,
      [key]: beginShowDetailsLoad(base, reqId, true),
    };
    return { key, pName, reqId, capturedEpoch };
  };
  const resolveDetails = (s, tok, details) => {
    if (
      epochFor(s, tok.pName) !== tok.capturedEpoch ||
      !canAcceptShowDetailsResponse({
        open: s.open,
        activeRequestId: s.entries[tok.key]?.detailsRequestId,
        responseRequestId: tok.reqId,
        provider: tok.pName,
        activeCredentialEpoch: epochFor(s, tok.pName),
        responseCredentialEpoch: tok.capturedEpoch,
      })
    ) {
      return false;
    }
    s.entries = {
      ...s.entries,
      [tok.key]: {
        ...s.entries[tok.key],
        detailsStatus: "ready",
        details,
        detailsError: "",
      },
    };
    return true;
  };
  const rejectDetails = (s, tok, err) => {
    if (
      epochFor(s, tok.pName) !== tok.capturedEpoch ||
      !canAcceptShowDetailsResponse({
        open: s.open,
        activeRequestId: s.entries[tok.key]?.detailsRequestId,
        responseRequestId: tok.reqId,
        provider: tok.pName,
        activeCredentialEpoch: epochFor(s, tok.pName),
        responseCredentialEpoch: tok.capturedEpoch,
      })
    ) {
      return false;
    }
    s.entries = {
      ...s.entries,
      [tok.key]: {
        ...s.entries[tok.key],
        detailsStatus: "error",
        detailsError: err,
      },
    };
    return true;
  };
  const rotateTMDB = (s) => {
    s.tmdbEpoch += 1;
    s.requestCounter += 1;
    s.groupRequestCounter += 1;
    s.entries = clearShowEntriesForProvider(s.entries, "themoviedb");
    s.groupsCache = {};
    s.groupStatus = "idle";
    s.groupError = "";
    if (
      s.open &&
      s.activeProvider.toLowerCase() === "themoviedb" &&
      s.activeID
    ) {
      return startDetails(s, s.activeProvider, s.activeID);
    }
    return null;
  };

  // Scenario A: old resolve & reject after rotation are dropped; new request succeeds; unrelated providers untouched.
  const s = createState();
  const oldReq = startDetails(s, "TheMovieDB", "95479");
  const oldPeopleReqId = ++s.requestCounter;
  const oldPeopleEpoch = epochFor(s, "TheMovieDB");
  const oldGroupReqId = ++s.groupRequestCounter;
  const oldGroupEpoch = epochFor(s, "TheMovieDB");
  s.entries[tmdbKey] = {
    ...s.entries[tmdbKey],
    characters: beginPeopleRequest(
      s.entries[tmdbKey].characters,
      1,
      oldPeopleReqId,
    ),
  };

  const newReq1 = rotateTMDB(s);
  assert.ok(newReq1);
  assert.equal(Object.hasOwn(s.entries, tmdbOtherKey), false);
  assert.equal(s.entries[anilistKey].details.title, "AniList Show");
  assert.equal(s.entries[malKey].details.title, "MAL Show");
  assert.deepEqual(s.groupsCache, {});
  assert.equal(s.groupStatus, "idle");

  // Old details resolve & reject rejected.
  assert.equal(resolveDetails(s, oldReq, { title: "STALE_0" }), false);
  assert.equal(rejectDetails(s, oldReq, "HTTP 401 stale"), false);
  // Old people & group responses rejected by epoch & groupRequestCounter.
  assert.equal(epochFor(s, "TheMovieDB") === oldPeopleEpoch, false);
  assert.equal(
    oldGroupReqId === s.groupRequestCounter && oldGroupEpoch === s.tmdbEpoch,
    false,
  );
  // Even without reloading, repeated rotation (epoch 1 -> 2) rejects epoch 1 and accepts only epoch 2.
  const newReq2 = rotateTMDB(s);
  assert.ok(newReq2);
  assert.equal(resolveDetails(s, newReq1, { title: "STALE_1" }), false);
  assert.equal(rejectDetails(s, newReq1, "HTTP 401 stale 1"), false);
  assert.equal(resolveDetails(s, newReq2, { title: "FRESH_2" }), true);
  assert.equal(s.entries[tmdbKey].details.title, "FRESH_2");
  assert.equal(s.entries[anilistKey].details.title, "AniList Show");
  assert.equal(s.entries[malKey].details.title, "MAL Show");

  // Scenario B: rotation while viewing AniList does NOT reload AniList and clears TMDB only.
  const sOther = createState();
  sOther.activeProvider = "AniList";
  sOther.activeID = "113415";
  const reloadToken = rotateTMDB(sOther);
  assert.equal(reloadToken, null);
  assert.equal(sOther.entries[anilistKey].details.title, "AniList Show");
  assert.equal(Object.hasOwn(sOther.entries, tmdbKey), false);

  // Scenario C: closing the dialog invalidates obsolete in-flight TMDB requests.
  const sClosed = createState();
  const inFlight = startDetails(sClosed, "TheMovieDB", "95479");
  sClosed.open = false;
  sClosed.requestCounter += 1;
  sClosed.groupRequestCounter += 1;
  assert.equal(
    resolveDetails(sClosed, inFlight, { title: "AFTER_CLOSE" }),
    false,
  );
  assert.equal(rejectDetails(sClosed, inFlight, "ERR_AFTER_CLOSE"), false);
});
