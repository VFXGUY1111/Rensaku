import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canAcceptShowDetailsResponse,
  showSectionSupported,
} from "./showDetails.js";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("B1: SelectedMetadataPreview disables focus auto-open, observes resize/scroll, clamps viewport, and restores focus on Escape", () => {
  const src = read("../components/SelectedMetadataPreview.tsx");
  assert.doesNotMatch(src, /onFocusCapture=\{scheduleOpen\}/);
  assert.match(src, /onMouseEnter=\{scheduleOpen\}/);
  assert.match(src, /const previewRef = useRef<HTMLElement>\(null\);/);
  assert.match(src, /const infoButtonRef = useRef<HTMLButtonElement>\(null\);/);
  assert.match(src, /new ResizeObserver\(positionPreview\)/);
  assert.match(src, /window\.addEventListener\("resize", positionPreview\)/);
  assert.match(
    src,
    /window\.addEventListener\("scroll", positionPreview, true\)/,
  );
  assert.match(
    src,
    /const maxTop = Math\.max\(margin, window\.innerHeight - height - margin\);/,
  );
  assert.match(
    src,
    /infoButtonRef\.current\?\.focus\(\{ preventScroll: true \}\);/,
  );
  assert.match(src, /useEffect\(\(\) => clearTimers, \[\]\);/);
});

test("B2: canAcceptShowDetailsResponse enforces credential epoch for TheMovieDB alongside the other 4 credentialed providers", () => {
  for (const provider of [
    "TheMovieDB",
    "MyAnimeList",
    "TheTVDB",
    "OMDb",
    "AniDB",
  ]) {
    assert.equal(
      canAcceptShowDetailsResponse({
        open: true,
        activeRequestId: 7,
        responseRequestId: 7,
        provider,
        activeCredentialEpoch: 3,
        responseCredentialEpoch: 2,
      }),
      false,
      `Expected stale epoch rejection for ${provider}`,
    );
    assert.equal(
      canAcceptShowDetailsResponse({
        open: true,
        activeRequestId: 7,
        responseRequestId: 7,
        provider,
        activeCredentialEpoch: 3,
        responseCredentialEpoch: 3,
      }),
      true,
      `Expected matching epoch acceptance for ${provider}`,
    );
  }
  assert.equal(
    canAcceptShowDetailsResponse({
      open: true,
      activeRequestId: 7,
      responseRequestId: 7,
      provider: "AniList",
      activeCredentialEpoch: 3,
      responseCredentialEpoch: 2,
    }),
    true,
  );
});

test("B3 & B4: ShowDetailsDialog and ShowDetailsEpisodesTab eliminate cached/Original group flashes and TVmaze/TMDB Related-tab flash", () => {
  const dialog = read("../components/ShowDetailsDialog.tsx");
  const episodesTab = read(
    "../components/show-details/ShowDetailsEpisodesTab.tsx",
  );

  // B3: synchronous cached/Original transition, ref-guarded effect (no error retry loop), awaitingEpisodeGroup wiring.
  assert.match(dialog, /const episodeGroupStatusRef = useRef/);
  assert.match(dialog, /if \(cleanNext === selectedEpisodeGroupId\) return;/);
  assert.match(dialog, /episodeGroupStatusRef\.current === "ready" &&/);
  assert.match(dialog, /awaitingEpisodeGroup=\{/);
  assert.match(episodesTab, /awaitingEpisodeGroup\s*\?\s*"—"/);
  assert.match(episodesTab, /awaitingEpisodeGroup \? "opacity-60" : ""/);

  // B4: positive allowlist matches showSectionSupported for every provider.
  assert.doesNotMatch(
    dialog,
    /activeProviderLower !== "thetvdb" && activeProviderLower !== "omdb"/,
  );
  assert.match(
    dialog,
    /activeProviderLower === "anilist" \|\|\s*activeProviderLower === "kitsu" \|\|\s*activeProviderLower === "myanimelist" \|\|\s*activeProviderLower === "anidb"/,
  );
  for (const p of ["TVmaze", "TheMovieDB", "TheTVDB", "OMDb"]) {
    assert.equal(showSectionSupported({ provider: p }, "related"), false);
  }
  for (const p of ["AniList", "Kitsu", "MyAnimeList", "AniDB"]) {
    assert.equal(showSectionSupported({ provider: p }, "related"), true);
  }
});
