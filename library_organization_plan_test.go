package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writePlanFixture(t *testing.T, root, relative string) string {
	t.Helper()
	path := filepath.Join(root, relative)
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestInspectLibraryOrganizationPlanAcceptsValidNestedTargetWithoutMutation(t *testing.T) {
	root := t.TempDir()
	source := writePlanFixture(t, root, "Downloads/E01.mkv")
	target := filepath.Join(root, "Show", "Season 01", "Show S01E01.mkv")
	before, err := os.ReadFile(source)
	if err != nil {
		t.Fatal(err)
	}
	result, err := inspectLibraryOrganizationPlan(root, []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target, Kind: "video"}})
	if err != nil {
		t.Fatal(err)
	}
	if !result.Safe || len(result.Conflicts) != 0 {
		t.Fatalf("inspection = %+v", result)
	}
	after, err := os.ReadFile(source)
	if err != nil || string(after) != string(before) {
		t.Fatalf("source changed: %q, %v", after, err)
	}
	if _, err := os.Stat(filepath.Dir(target)); !os.IsNotExist(err) {
		t.Fatalf("target directory was created: %v", err)
	}
}

func TestInspectLibraryOrganizationPlanRejectsOutsidePaths(t *testing.T) {
	root := t.TempDir()
	source := writePlanFixture(t, root, "E01.mkv")
	outside := filepath.Join(filepath.Dir(root), "Outside", "E01.mkv")
	result, err := inspectLibraryOrganizationPlan(root, []OrganizationPlanCandidate{{SourcePath: source, TargetPath: outside}})
	if err != nil {
		t.Fatal(err)
	}
	if result.Safe || result.Conflicts[0].Code != "target-outside-root" {
		t.Fatalf("inspection = %+v", result)
	}

	outsideSource := writePlanFixture(t, t.TempDir(), "E02.mkv")
	result, err = inspectLibraryOrganizationPlan(root, []OrganizationPlanCandidate{{SourcePath: outsideSource, TargetPath: filepath.Join(root, "E02.mkv")}})
	if err != nil {
		t.Fatal(err)
	}
	if result.Safe || result.Conflicts[0].Code != "source-outside-root" {
		t.Fatalf("inspection = %+v", result)
	}
}

func TestInspectLibraryOrganizationPlanReportsExistingAndDuplicateTargets(t *testing.T) {
	root := t.TempDir()
	first := writePlanFixture(t, root, "A.mkv")
	second := writePlanFixture(t, root, "B.mkv")
	target := writePlanFixture(t, root, "Existing.mkv")
	result, err := inspectLibraryOrganizationPlan(root, []OrganizationPlanCandidate{
		{SourcePath: first, TargetPath: target},
		{SourcePath: second, TargetPath: target},
	})
	if err != nil {
		t.Fatal(err)
	}
	codes := map[string]int{}
	for _, conflict := range result.Conflicts {
		codes[conflict.Code]++
	}
	if codes["target-exists"] != 2 || codes["duplicate-target"] != 2 {
		t.Fatalf("conflicts = %+v", result.Conflicts)
	}
}

func stringsUpperPath(value string) string {
	base := filepath.Base(value)
	upper := []rune(base)
	for index, current := range upper {
		if current >= 'a' && current <= 'z' {
			upper[index] = current - ('a' - 'A')
		}
	}
	return filepath.Join(filepath.Dir(value), string(upper))
}

func TestInspectLibraryOrganizationPlanAcceptsSelectedSourceChain(t *testing.T) {
	root := t.TempDir()
	first := writePlanFixture(t, root, "A.mkv")
	second := writePlanFixture(t, root, "B.mkv")
	result, err := inspectLibraryOrganizationPlan(root, []OrganizationPlanCandidate{
		{SourcePath: first, TargetPath: second},
		{SourcePath: second, TargetPath: filepath.Join(root, "C.mkv")},
	})
	if err != nil || !result.Safe || len(result.Conflicts) != 0 {
		t.Fatalf("inspection = %+v, %v", result, err)
	}
}

func TestInspectLibraryOrganizationPlanDoesNotMutateAppState(t *testing.T) {
	root := t.TempDir()
	source := writePlanFixture(t, root, "E01.mkv")
	app := NewApp("test")
	app.folder = root
	app.undo = []RenamePair{{Old: "old", New: "new"}}
	originalFolder := app.folder
	originalUndo := append([]RenamePair(nil), app.undo...)
	result, err := app.InspectLibraryOrganizationPlan(root, []OrganizationPlanCandidate{{SourcePath: source, TargetPath: filepath.Join(root, "Season 01", "E01.mkv")}}, "stop")
	if err != nil || !result.Safe {
		t.Fatalf("inspection = %+v, %v", result, err)
	}
	if app.folder != originalFolder {
		t.Fatalf("folder changed: %q", app.folder)
	}
	if len(app.undo) != len(originalUndo) || app.undo[0] != originalUndo[0] {
		t.Fatalf("undo changed: %+v", app.undo)
	}
}

func TestInspectLibraryOrganizationPlanDetectsCaseVariantDuplicateDeterministically(t *testing.T) {
	root := t.TempDir()
	first := writePlanFixture(t, root, "A.mkv")
	second := writePlanFixture(t, root, "B.mkv")
	target := filepath.Join(root, "New.mkv")
	result, err := inspectLibraryOrganizationPlan(root, []OrganizationPlanCandidate{
		{SourcePath: first, TargetPath: target},
		{SourcePath: second, TargetPath: stringsUpperPath(target)},
	})
	if err != nil {
		t.Fatal(err)
	}
	count := 0
	for _, conflict := range result.Conflicts {
		if conflict.Code == "duplicate-target" {
			count++
		}
	}
	if count != 2 {
		t.Fatalf("conflicts = %+v", result.Conflicts)
	}
}

func TestInspectLibraryOrganizationPlanPreviewsSkipAndSuffixForExistingTarget(t *testing.T) {
	root := t.TempDir()
	source := writePlanFixture(t, root, "A.mkv")
	target := writePlanFixture(t, root, "Existing.mkv")
	skipped, err := inspectLibraryOrganizationPlan(root, []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target}}, "skip")
	if err != nil || len(skipped.Conflicts) != 1 || skipped.Conflicts[0].Code != "skipped-target" {
		t.Fatalf("skip = %+v, %v", skipped, err)
	}
	suffixed, err := inspectLibraryOrganizationPlan(root, []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target}}, "suffix")
	if err != nil || len(suffixed.Conflicts) != 1 || filepath.Base(suffixed.Conflicts[0].SuggestedTarget) != "Existing (2).mkv" {
		t.Fatalf("suffix = %+v, %v", suffixed, err)
	}
	if _, err := os.Stat(filepath.Join(root, "Existing (2).mkv")); !os.IsNotExist(err) {
		t.Fatalf("inspection created suffix target: %v", err)
	}
}

func TestInspectLibraryOrganizationPlanSuffixSkipsReservedPlannedTarget(t *testing.T) {
	root := t.TempDir()
	first := writePlanFixture(t, root, "A.mkv")
	second := writePlanFixture(t, root, "B.mkv")
	existing := writePlanFixture(t, root, "Episode.mkv")
	reserved := filepath.Join(root, "Episode (2).mkv")

	result, err := inspectLibraryOrganizationPlan(root, []OrganizationPlanCandidate{
		{SourcePath: first, TargetPath: existing},
		{SourcePath: second, TargetPath: reserved},
	}, "suffix")
	if err != nil {
		t.Fatal(err)
	}

	var suggested string
	for _, conflict := range result.Conflicts {
		if conflict.SourcePath == first && conflict.Code == "suffix-target" {
			suggested = conflict.SuggestedTarget
		}
	}
	if filepath.Base(suggested) != "Episode (3).mkv" {
		t.Fatalf("suggested target = %q; conflicts = %+v", suggested, result.Conflicts)
	}
	if _, err := os.Stat(filepath.Join(root, "Episode (3).mkv")); !os.IsNotExist(err) {
		t.Fatalf("inspection created suggested target: %v", err)
	}
}

func TestInspectLibraryOrganizationPlanAcceptsClosedSwapAndCycle(t *testing.T) {
	root := t.TempDir()
	a := writePlanFixture(t, root, "A.mkv")
	b := writePlanFixture(t, root, "B.mkv")
	c := writePlanFixture(t, root, "C.mkv")
	for name, candidates := range map[string][]OrganizationPlanCandidate{
		"swap":  {{SourcePath: a, TargetPath: b}, {SourcePath: b, TargetPath: a}},
		"cycle": {{SourcePath: a, TargetPath: b}, {SourcePath: b, TargetPath: c}, {SourcePath: c, TargetPath: a}},
	} {
		t.Run(name, func(t *testing.T) {
			result, err := inspectLibraryOrganizationPlan(root, candidates)
			if err != nil || !result.Safe || len(result.Conflicts) != 0 {
				t.Fatalf("result=%+v err=%v", result, err)
			}
		})
	}
}

func TestInspectLibraryOrganizationPlanSubtitleSuffixPlacementAndReservation(t *testing.T) {
	root := t.TempDir()
	src1 := writePlanFixture(t, root, "Downloads/Ep1.en.forced.ass")
	existing1 := writePlanFixture(t, root, "Season 01/Episode.en.forced.ass")

	src2 := writePlanFixture(t, root, "Downloads/Ep2.pt-br.default.sdh.srt")
	existing2 := writePlanFixture(t, root, "Season 01/Episode.pt-br.default.sdh.srt")
	reserved2 := filepath.Join(root, "Season 01", "Episode (2).pt-br.default.sdh.srt")
	src2Reserved := writePlanFixture(t, root, "Downloads/Other.pt-br.default.sdh.srt")

	src3 := writePlanFixture(t, root, "Downloads/en.ass")
	existing3 := writePlanFixture(t, root, "Season 01/en.ass")

	res, err := inspectLibraryOrganizationPlan(root, []OrganizationPlanCandidate{
		{SourcePath: src1, TargetPath: existing1, Kind: "subtitle"},
		{SourcePath: src2, TargetPath: existing2, Kind: "subtitle"},
		{SourcePath: src2Reserved, TargetPath: reserved2, Kind: "subtitle"},
		{SourcePath: src3, TargetPath: existing3, Kind: "subtitle"},
	}, "suffix")
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, conflict := range res.Conflicts {
		if conflict.Code == "suffix-target" {
			got[conflict.SourcePath] = filepath.Base(conflict.SuggestedTarget)
		}
	}
	if got[src1] != "Episode (2).en.forced.ass" {
		t.Fatalf("forced subtitle suffix = %q, want Episode (2).en.forced.ass", got[src1])
	}
	if got[src2] != "Episode (3).pt-br.default.sdh.srt" {
		t.Fatalf("reserved subtitle suffix = %q, want Episode (3).pt-br.default.sdh.srt", got[src2])
	}
	if got[src3] != "en (2).ass" {
		t.Fatalf("bare-language subtitle suffix = %q, want en (2).ass", got[src3])
	}
}

func TestInspectLibraryOrganizationPlanEmptyCandidatesSucceeds(t *testing.T) {
	root := t.TempDir()
	res, err := inspectLibraryOrganizationPlan(root, nil, "stop")
	if err != nil {
		t.Fatalf("unexpected error for empty candidates: %v", err)
	}
	if !res.Safe || len(res.Conflicts) != 0 {
		t.Fatalf("expected safe empty inspection, got %+v", res)
	}
}

func TestInspectLibraryOrganizationPlanBlocksInvalidWindowsTargetFilenames(t *testing.T) {
	root := t.TempDir()
	source := writePlanFixture(t, root, "S02E10 - Shoto Todoroki Origin.mkv")
	for _, tc := range []struct {
		name   string
		target string
		want   string
	}{
		{"colon", filepath.Join(root, "My Hero Academia S02 E10 - Shoto Todoroki: Origin.mkv"), "invalid character"},
		{"trailing_dot", filepath.Join(root, "Show."), "space or period"},
		{"reserved_con", filepath.Join(root, "CON.mkv"), "reserved device name"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			res, err := inspectLibraryOrganizationPlan(root, []OrganizationPlanCandidate{{SourcePath: source, TargetPath: tc.target, Kind: "video"}}, "stop")
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if res.Safe || len(res.Conflicts) != 1 || res.Conflicts[0].Code != "unsafe-target-path" || !strings.Contains(res.Conflicts[0].Message, tc.want) {
				t.Fatalf("expected blocking unsafe-target-path (%q), got %+v", tc.want, res)
			}
		})
	}
}
