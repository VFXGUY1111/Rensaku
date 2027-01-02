import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  EXIT_ANIMATION_MS,
  SUCCESS_HOLD_MS,
  createActionCloseScheduler,
  effectiveSuccessHoldMs,
} from "./dialogActionMotion.js";

test("timing constants match the snappy desktop modal choreography", () => {
  assert.equal(SUCCESS_HOLD_MS, 560);
  assert.equal(EXIT_ANIMATION_MS, 160);
  assert.equal(effectiveSuccessHoldMs(false), 560);
  assert.equal(effectiveSuccessHoldMs(true), 0);
});

test("createActionCloseScheduler supports immediate, delayed, replace, cancel, and cancelAll", () => {
  let nextId = 1;
  const scheduled = new Map();
  const cleared = [];
  const scheduler = createActionCloseScheduler(
    (fn, ms) => {
      const id = nextId++;
      scheduled.set(id, { fn, ms });
      return id;
    },
    (id) => {
      cleared.push(id);
      scheduled.delete(id);
    },
  );

  let ranImmediate = 0;
  scheduler.schedule("apply", 0, () => {
    ranImmediate += 1;
  });
  assert.equal(ranImmediate, 1);
  assert.equal(scheduled.size, 0);

  let ranFirst = 0;
  let ranSecond = 0;
  scheduler.schedule("rename", 560, () => {
    ranFirst += 1;
  });
  scheduler.schedule("rename", 560, () => {
    ranSecond += 1;
  });
  assert.deepEqual(cleared, [1]);
  assert.equal(scheduled.size, 1);

  scheduler.cancel("rename");
  assert.deepEqual(cleared, [1, 2]);
  assert.equal(scheduled.size, 0);

  let ranUndo = 0;
  scheduler.schedule("apply", 560, () => {
    ranFirst += 1;
  });
  scheduler.schedule("undo", 560, () => {
    ranUndo += 1;
  });
  scheduler.cancelAll();
  assert.equal(scheduled.size, 0);
  assert.equal(ranFirst, 0);
  assert.equal(ranSecond, 0);
  assert.equal(ranUndo, 0);
});

test("PR #94 source contracts: zero-dependency keyframes, reduced-motion, no scale(0), and safe exit", () => {
  const styles = readFileSync(
    new URL("../styles.css", import.meta.url),
    "utf8",
  );
  assert.match(styles, /@keyframes rensaku-check-draw/);
  assert.match(styles, /@keyframes rensaku-state-pop/);
  assert.match(styles, /@keyframes rensaku-success-settle/);
  assert.match(styles, /\.rensaku-stateful-btn\[data-state="idle"\]/);
  assert.match(styles, /\.rensaku-stateful-btn\[data-state="success"\]/);
  assert.match(styles, /transition:\s*none;/);
  assert.match(styles, /stroke-dashoffset/);
  assert.match(styles, /opacity:\s*1/);
  assert.match(styles, /scale:\s*0\.96/);
  assert.match(styles, /120ms/);
  assert.doesNotMatch(styles, /rensaku-state-pop[\s\S]*opacity:\s*0\.4/);
  assert.doesNotMatch(styles, /rensaku-state-pop[\s\S]*scale:\s*0[;\s}]/);
  assert.match(styles, /160ms/);
  assert.match(styles, /forwards/);
  assert.match(styles, /prefers-reduced-motion:\s*reduce/);

  const buttonSrc = readFileSync(
    new URL("../components/StatefulActionButton.tsx", import.meta.url),
    "utf8",
  );
  assert.match(buttonSrc, /data-state=\{state\}/);
  assert.match(buttonSrc, /aria-busy=/);
  assert.match(buttonSrc, /aria-live="polite"/);
  assert.match(buttonSrc, /rensaku-check-path/);
  assert.match(buttonSrc, /variant = "primary"/);
  assert.match(buttonSrc, /idleIcon/);
  assert.match(buttonSrc, /opacity-85!/);
  assert.match(buttonSrc, /const toneClass = isSuccess/);

  const planDialog = readFileSync(
    new URL("../components/LibraryOrganizationPlanDialog.tsx", import.meta.url),
    "utf8",
  );
  assert.match(planDialog, /StatefulActionButton/);
  assert.match(planDialog, /RotateCcw/);
  assert.match(planDialog, /applyState === "idle"/);
  assert.match(planDialog, /undoState !== "idle"/);
  assert.match(planDialog, /variant="secondary"/);
  assert.match(planDialog, /variant="primary"/);

  const renameDialog = readFileSync(
    new URL("../components/RenameConfirmDialog.tsx", import.meta.url),
    "utf8",
  );
  assert.match(renameDialog, /StatefulActionButton/);
  assert.match(renameDialog, /variant="primary"/);
  assert.match(renameDialog, /actionButtonBase/);
  assert.match(
    renameDialog,
    /className=\{`\$\{actionButtonBase\} min-w-\[144px\]!`\}/,
  );
  assert.match(renameDialog, /confirmState/);
  assert.match(renameDialog, /frozenRef/);

  const appSrc = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(appSrc, /createActionCloseScheduler/);
  assert.match(appSrc, /scheduleDialogActionClose/);
  assert.match(appSrc, /effectiveSuccessHoldMs/);
  const scheduledPlanCloses = [
    ...appSrc.matchAll(
      /scheduleDialogActionClose\(\s*"(?:apply|undo)"[\s\S]*?\}\);/g,
    ),
  ];
  assert.equal(scheduledPlanCloses.length, 3);
  for (const match of scheduledPlanCloses) {
    assert.doesNotMatch(match[0], /setOrganizationPlan\(null\)/);
  }
});

test("PR #98: SidebarActions delays checking indicator by 150ms while guarding clicks at 0ms, and README lists all internal packages", () => {
  const sidebarSrc = readFileSync(
    new URL("../components/SidebarActions.tsx", import.meta.url),
    "utf8",
  );
  assert.match(sidebarSrc, /REVIEW_LOADING_INDICATOR_DELAY_MS\s*=\s*150/);
  assert.match(sidebarSrc, /setTimeout\(/);
  assert.match(sidebarSrc, /clearTimeout\(/);
  assert.match(sidebarSrc, /setShowCheckingState\(false\)/);
  assert.match(
    sidebarSrc,
    /aria-busy=\{organizationPlanLoading \? "true" : undefined\}/,
  );
  assert.match(sidebarSrc, /disabled=\{showCheckingState\}/);
  assert.doesNotMatch(sidebarSrc, /disabled=\{organizationPlanLoading\}/);
  assert.match(
    sidebarSrc,
    /if \(!organizationPlanLoading\) onPreviewOrganizationPlan\(\);/,
  );

  const readmeSrc = readFileSync(
    new URL("../../../README.md", import.meta.url),
    "utf8",
  );
  for (const pkg of [
    "folderwatch/",
    "libraryorganization/",
    "libraryscan/",
    "metadata/",
    "secrets/",
    "settings/",
    "update/",
  ]) {
    assert.ok(readmeSrc.includes(pkg), `README.md missing internal/${pkg}`);
  }
});

test("PR #99: AppCheckbox matches Animate UI v2.5 static-box inner fill bloom + sleek 24x24 SVG draw with reduced-motion", () => {
  const checkboxSrc = readFileSync(
    new URL("../components/AppCheckbox.tsx", import.meta.url),
    "utf8",
  );
  assert.match(checkboxSrc, /rensaku-checkbox/);
  assert.match(checkboxSrc, /relative!/);
  assert.match(checkboxSrc, /isolate!/);
  assert.match(checkboxSrc, /forceMount/);
  assert.match(checkboxSrc, /viewBox="0 0 24 24"/);
  assert.match(checkboxSrc, /d="M5 14L8\.5 17\.5L19 6\.5"/);
  assert.match(checkboxSrc, /pathLength=\{1\}/);
  assert.match(checkboxSrc, /rensaku-checkbox-tick/);
  assert.match(checkboxSrc, /rensaku-checkbox-dash/);
  assert.doesNotMatch(checkboxSrc, /from "lucide-react"/);

  const styles = readFileSync(
    new URL("../styles.css", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(styles, /rensaku-checkbox-pop/);
  assert.match(styles, /\.rensaku-checkbox:active:not\(:disabled\)/);
  assert.match(
    styles,
    /\.rensaku-checkbox::before[\s\S]*scale:\s*0\.7[\s\S]*scale 300ms cubic-bezier\(0\.4, 0, 0\.2, 1\),[\s\S]*opacity 300ms cubic-bezier\(0\.4, 0, 0\.2, 1\)/,
  );
  assert.match(styles, /\.rensaku-checkbox\[data-state="checked"\]::before/);
  assert.match(
    styles,
    /\.rensaku-checkbox\[data-state="checked"\] \.rensaku-checkbox-tick[\s\S]*300ms cubic-bezier\(0, 0, 0\.58, 1\) 200ms/,
  );
  assert.match(styles, /stroke-dasharray:\s*1;/);
  assert.match(
    styles,
    /\.rensaku-checkbox\[data-state="indeterminate"\] \.rensaku-checkbox-dash/,
  );
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.rensaku-checkbox::before[\s\S]*scale:\s*1/,
  );
});
