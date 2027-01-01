import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  extractInAppReleaseNotes,
  parseReleaseNoteBlocks,
  parseReleaseNoteInline,
} from "./releaseNotes.js";

const FENCE = "`".repeat(3);

const SAMPLE_V170 = [
  "Rensaku v1.7.0 brings richer metadata browsing and safer Windows uninstall handling.",
  "",
  "## What's New",
  "",
  "### Metadata & Show Details",
  "- Browse **eight** metadata providers",
  "- See `ShowDetailsDialog` updates",
  "",
  "## Downloads",
  "- **Portable:** [Rensaku.exe](https://github.com/VFXGUY1111/Rensaku/releases/download/v1.7.0/Rensaku.exe)",
  "",
  "## System Requirements",
  "- Windows 10 or later (64-bit)",
  "",
  "## Security Notice & Checksums",
  "Rensaku v1.7.0 binaries are not Authenticode code-signed, so Windows SmartScreen may warn.",
  "",
  `${FENCE}text`,
  "## Not a section heading inside code",
  "F4872813158B66DB7C30AC8BF6BA438EDC7C9FADE6CEB999BB1F32EB25523032  Rensaku.exe",
  FENCE,
  "",
  "## Known Limitations",
  "- Windows (64-bit) only",
  "",
  "**Full Changelog:** [v1.6.0...v1.7.0](https://github.com/VFXGUY1111/Rensaku/compare/v1.6.0...v1.7.0)",
].join("\n");

test("extractInAppReleaseNotes trims GitHub boilerplate while keeping changelog and security flag", () => {
  const result = extractInAppReleaseNotes(SAMPLE_V170);
  assert.equal(result.hasMoreDetails, true);
  assert.equal(result.hasSecurityNotice, true);
  assert.match(result.summary, /^Rensaku v1\.7\.0 brings richer metadata/);
  assert.match(result.summary, /## What's New/);
  assert.match(result.summary, /### Metadata & Show Details/);
  assert.doesNotMatch(result.summary, /## Downloads/);
  assert.doesNotMatch(result.summary, /## System Requirements/);
  assert.doesNotMatch(result.summary, /## Security Notice & Checksums/);
  assert.doesNotMatch(result.summary, /## Known Limitations/);
  assert.doesNotMatch(result.summary, /Full Changelog/);
  assert.doesNotMatch(result.summary, /Not a section heading inside code/);
  assert.match(result.full, /## Downloads/);
  assert.match(result.full, /Not a section heading inside code/);
});

test("extractInAppReleaseNotes falls back safely when notes are plain text or have no boilerplate", () => {
  const plain = extractInAppReleaseNotes("Fixed startup crash.");
  assert.equal(plain.summary, "Fixed startup crash.");
  assert.equal(plain.hasMoreDetails, false);
  assert.equal(plain.hasSecurityNotice, false);

  const empty = extractInAppReleaseNotes("");
  assert.equal(empty.summary, "");
  assert.equal(empty.hasMoreDetails, false);
  assert.equal(empty.hasSecurityNotice, false);

  const signed = extractInAppReleaseNotes(
    "## Highlights\n- Faster scans\n\n## Verification\nAuthenticode-signed binary. Verify SHA-256 checksums.",
  );
  assert.equal(signed.hasSecurityNotice, false);
});

test("parseReleaseNoteBlocks parses headings, bullets, paragraphs, and fenced code blocks", () => {
  const blocks = parseReleaseNoteBlocks(
    [
      "# Title",
      "Intro line",
      "second line",
      "",
      "## Changes",
      "- Item one",
      "* Item two",
      "",
      `${FENCE}powershell`,
      "Get-FileHash .\\Rensaku.exe",
      FENCE,
    ].join("\n"),
  );
  assert.deepEqual(blocks, [
    { type: "heading", level: 1, text: "Title" },
    { type: "paragraph", text: "Intro line second line" },
    { type: "heading", level: 2, text: "Changes" },
    { type: "list", items: ["Item one", "Item two"] },
    {
      type: "code",
      language: "powershell",
      content: "Get-FileHash .\\Rensaku.exe",
    },
  ]);
});

test("parseReleaseNoteInline handles bold, inline code, safe https links, and blocks unsafe schemes", () => {
  assert.deepEqual(
    parseReleaseNoteInline(
      "Use **Rensaku** with `v1.7.0` — [notes](https://github.com/VFXGUY1111/Rensaku) and [bad](javascript:alert(1)) and [http](http://example.com).",
    ),
    [
      { type: "text", value: "Use " },
      { type: "bold", value: "Rensaku" },
      { type: "text", value: " with " },
      { type: "code", value: "v1.7.0" },
      { type: "text", value: " — " },
      {
        type: "link",
        label: "notes",
        url: "https://github.com/VFXGUY1111/Rensaku",
      },
      {
        type: "text",
        value:
          " and [bad](javascript:alert(1)) and [http](http://example.com).",
      },
    ],
  );
});

test("PR #93 UI source contracts: UpdateDialog, AboutSettingsTab, and LibraryOrganizationPlanDialog", () => {
  const updateDialog = readFileSync(
    new URL("../components/UpdateDialog.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(updateDialog, /dangerouslySetInnerHTML/);
  assert.match(updateDialog, /extractInAppReleaseNotes/);
  assert.match(updateDialog, /Show full release notes/);
  assert.match(updateDialog, /if \(open\) setShowFull\(false\);/);
  assert.doesNotMatch(updateDialog, /if \(!open\) setShowFull\(false\);/);
  assert.match(updateDialog, /"Release summary"/);

  const aboutTab = readFileSync(
    new URL("../components/settings/AboutSettingsTab.tsx", import.meta.url),
    "utf8",
  );
  assert.match(aboutTab, /View update/);
  assert.match(aboutTab, /Check again/);
  assert.match(aboutTab, /onViewUpdate/);

  const planDialog = readFileSync(
    new URL("../components/LibraryOrganizationPlanDialog.tsx", import.meta.url),
    "utf8",
  );
  assert.match(planDialog, /resultBannerTone/);
  assert.match(planDialog, /role="alert"/);
  assert.match(
    planDialog,
    /Resolve the blocked items above before applying changes\./,
  );
  assert.match(planDialog, /"Current folder"/);

  const appSrc = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(
    appSrc,
    /setOrganizationResultMessage\(""\);\s*setOrganizationWatcherWarning\(""\);\s*if \(!organizationRecoveryUnresolved\)/,
  );
  assert.match(appSrc, /applyWatcherWarningSuffix/);
  assert.match(appSrc, /undoWarningSuffix/);
  assert.match(appSrc, /redundantManualRecheck/);
});
