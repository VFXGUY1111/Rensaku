package libraryorganization

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func fixture(t *testing.T, root, relative, content string) string {
	t.Helper()
	path := filepath.Join(root, relative)
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestPrepareRejectsStaleAndUnsafePlans(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "Downloads/E01.mkv", "video")
	outside := filepath.Join(filepath.Dir(root), "Outside", "E01.mkv")
	if _, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: outside}}); err == nil {
		t.Fatal("outside target was accepted")
	}
	missing := filepath.Join(root, "Downloads", "missing.mkv")
	if _, err := Prepare(root, []Candidate{{SourcePath: missing, TargetPath: filepath.Join(root, "Season 01", "missing.mkv")}}); err == nil || !strings.Contains(err.Error(), "unavailable") {
		t.Fatalf("missing source error = %v", err)
	}
	existing := fixture(t, root, "Season 01/E01.mkv", "existing")
	if _, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: existing}}); err == nil || !strings.Contains(err.Error(), "target already exists") {
		t.Fatalf("existing target error = %v", err)
	}
}

func TestExecuteMovesMultipleSeasonsAndSubtitle(t *testing.T) {
	root := t.TempDir()
	candidates := []Candidate{
		{SourcePath: fixture(t, root, "Downloads/S1E01.mkv", "s1"), TargetPath: filepath.Join(root, "Show", "Season 01", "Show S01E01.mkv"), Kind: "video", Group: "s1e1"},
		{SourcePath: fixture(t, root, "Downloads/S1E01.en.ass", "sub"), TargetPath: filepath.Join(root, "Show", "Season 01", "Show S01E01.en.ass"), Kind: "subtitle", Group: "s1e1"},
		{SourcePath: fixture(t, root, "Downloads/S2E01.mkv", "s2"), TargetPath: filepath.Join(root, "Show", "Season 02", "Show S02E01.mkv"), Kind: "video", Group: "s2e1"},
	}
	transaction, err := Prepare(root, candidates)
	if err != nil {
		t.Fatal(err)
	}
	result, err := Execute(&transaction, DefaultFileSystem())
	if err != nil || !result.Success || len(result.Completed) != 3 {
		t.Fatalf("result = %+v, err = %v", result, err)
	}
	for _, candidate := range candidates {
		if _, err := os.Stat(candidate.TargetPath); err != nil {
			t.Fatalf("target missing: %q: %v", candidate.TargetPath, err)
		}
		if _, err := os.Stat(candidate.SourcePath); !os.IsNotExist(err) {
			t.Fatalf("source still exists: %q", candidate.SourcePath)
		}
	}
}

func TestExecuteRollsBackStagingFailure(t *testing.T) {
	root := t.TempDir()
	first := fixture(t, root, "A.mkv", "a")
	second := fixture(t, root, "B.mkv", "b")
	transaction, err := Prepare(root, []Candidate{
		{SourcePath: first, TargetPath: filepath.Join(root, "Season 01", "A.mkv")},
		{SourcePath: second, TargetPath: filepath.Join(root, "Season 01", "B.mkv")},
	})
	if err != nil {
		t.Fatal(err)
	}
	fs := DefaultFileSystem()
	calls := 0
	realRename := fs.Rename
	fs.Rename = func(oldPath, newPath string) error {
		calls++
		if calls == 2 {
			return errors.New("injected staging failure")
		}
		return realRename(oldPath, newPath)
	}
	result, err := Execute(&transaction, fs)
	if err == nil || !strings.Contains(err.Error(), "injected staging failure") {
		t.Fatalf("error = %v", err)
	}
	if result.Success || !result.RollbackComplete || len(result.RollbackFailures) != 0 {
		t.Fatalf("rollback result = %+v", result)
	}
	if !strings.Contains(result.Message, "injected staging failure") || !strings.Contains(result.Message, "B.mkv") || !strings.Contains(result.Message, "restored") {
		t.Fatalf("unexpected staging rollback message: %q", result.Message)
	}
	if strings.Contains(strings.ToLower(result.Message), "organization transaction") || strings.Contains(strings.ToLower(result.Message), "rollback completed") {
		t.Fatalf("developer jargon remained in message: %q", result.Message)
	}
	for _, source := range []string{first, second} {
		if _, err := os.Stat(source); err != nil {
			t.Fatalf("source was not restored: %q: %v", source, err)
		}
	}
}

func TestExecuteRollsBackFinalizeFailure(t *testing.T) {
	root := t.TempDir()
	first := fixture(t, root, "A.mkv", "a")
	second := fixture(t, root, "B.mkv", "b")
	transaction, err := Prepare(root, []Candidate{
		{SourcePath: first, TargetPath: filepath.Join(root, "S1", "A.mkv")},
		{SourcePath: second, TargetPath: filepath.Join(root, "S2", "B.mkv")},
	})
	if err != nil {
		t.Fatal(err)
	}
	fs := DefaultFileSystem()
	calls := 0
	realRename := fs.Rename
	fs.Rename = func(oldPath, newPath string) error {
		calls++
		if calls == 4 {
			return errors.New("injected finalize failure")
		}
		return realRename(oldPath, newPath)
	}
	result, err := Execute(&transaction, fs)
	if err == nil || !strings.Contains(err.Error(), "injected finalize failure") {
		t.Fatalf("error = %v", err)
	}
	if result.Success || !result.RollbackComplete || len(result.RollbackFailures) != 0 || len(result.RolledBack) != 2 {
		t.Fatalf("rollback result = %+v", result)
	}
	if !strings.Contains(result.Message, "injected finalize failure") || !strings.Contains(result.Message, "B.mkv") || !strings.Contains(result.Message, "restored") {
		t.Fatalf("unexpected finalize rollback message: %q", result.Message)
	}
}

func TestRollbackReportsFailure(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "A.mkv", "a")
	target := filepath.Join(root, "Season 01", "A.mkv")
	transaction, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	fs := DefaultFileSystem()
	realRename := fs.Rename
	calls := 0
	fs.Rename = func(oldPath, newPath string) error {
		calls++
		if calls == 2 {
			return errors.New("injected finalize failure")
		}
		if calls == 3 {
			return errors.New("injected rollback failure")
		}
		return realRename(oldPath, newPath)
	}
	result, err := Execute(&transaction, fs)
	if err == nil || result.Success || len(result.RollbackFailures) != 1 {
		t.Fatalf("result = %+v, err = %v", result, err)
	}
	failure := result.RollbackFailures[0]
	if failure.State != OperationRollbackFailed || !strings.Contains(failure.Error, "rollback failure") {
		t.Fatalf("rollback failure = %+v", failure)
	}
}

func TestCleanupPreservesPreexistingAndNonEmptyDirectories(t *testing.T) {
	root := t.TempDir()
	preexisting := filepath.Join(root, "Show")
	if err := os.MkdirAll(preexisting, 0755); err != nil {
		t.Fatal(err)
	}
	source := fixture(t, root, "A.mkv", "a")
	transaction, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: filepath.Join(preexisting, "Season 01", "A.mkv")}})
	if err != nil {
		t.Fatal(err)
	}
	fs := DefaultFileSystem()
	if err := createDirectories(&transaction, fs); err != nil {
		t.Fatal(err)
	}
	if len(transaction.CreatedDirectories) != 1 {
		t.Fatalf("created directories = %#v", transaction.CreatedDirectories)
	}
	if err := os.WriteFile(filepath.Join(transaction.CreatedDirectories[0], "keep.txt"), []byte("keep"), 0600); err != nil {
		t.Fatal(err)
	}
	cleanupDirectories(transaction.CreatedDirectories, fs)
	if _, err := os.Stat(preexisting); err != nil {
		t.Fatalf("pre-existing directory was removed: %v", err)
	}
	if _, err := os.Stat(transaction.CreatedDirectories[0]); err != nil {
		t.Fatalf("non-empty created directory was removed: %v", err)
	}
}

func TestExecuteRejectsTargetCreatedAfterPrepare(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "A.mkv", "a")
	target := filepath.Join(root, "Season 01", "A.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	fs := DefaultFileSystem()
	originalRename := fs.Rename
	staged := false
	fs.Rename = func(from, to string) error {
		if !staged && from == source {
			staged = true
			if err := originalRename(from, to); err != nil {
				return err
			}
			if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
				return err
			}
			return os.WriteFile(target, []byte("intruder"), 0600)
		}
		return originalRename(from, to)
	}
	result, err := Execute(&tx, fs)
	if err == nil || result.Success {
		t.Fatalf("result=%+v err=%v", result, err)
	}
	if data, readErr := os.ReadFile(source); readErr != nil || string(data) != "a" {
		t.Fatalf("source not restored: %q %v", data, readErr)
	}
	if data, readErr := os.ReadFile(target); readErr != nil || string(data) != "intruder" {
		t.Fatalf("occupied target changed: %q %v", data, readErr)
	}
}

func TestRollbackRefusesOccupiedSource(t *testing.T) {
	root := t.TempDir()
	target := fixture(t, root, "target.mkv", "organized")
	source := fixture(t, root, "source.mkv", "intruder")
	tx := Transaction{Root: root, Operations: []Operation{{SourcePath: source, TargetPath: target, State: OperationCompleted}}}
	result := Rollback(&tx, DefaultFileSystem())
	if result.Success || len(result.RollbackFailures) != 1 {
		t.Fatalf("result=%+v", result)
	}
	if data, _ := os.ReadFile(source); string(data) != "intruder" {
		t.Fatalf("source overwritten: %q", data)
	}
	if data, _ := os.ReadFile(target); string(data) != "organized" {
		t.Fatalf("target changed: %q", data)
	}
}

func TestExecuteRejectsRepeatedExecutionBeforeMutation(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "A.mkv", "a")
	target := filepath.Join(root, "Season 01", "A.mkv")
	transaction, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Execute(&transaction, DefaultFileSystem()); err != nil {
		t.Fatal(err)
	}
	if _, err := Execute(&transaction, DefaultFileSystem()); err == nil || !strings.Contains(err.Error(), "already been executed") {
		t.Fatalf("second execution error = %v", err)
	}
	if data, err := os.ReadFile(target); err != nil || string(data) != "a" {
		t.Fatalf("target changed: %q %v", data, err)
	}
}

func TestExecuteRevalidatesMissingAndChangedSources(t *testing.T) {
	t.Run("missing", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "A.mkv", "a")
		transaction, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: filepath.Join(root, "S1", "A.mkv")}})
		if err != nil {
			t.Fatal(err)
		}
		if err := os.Remove(source); err != nil {
			t.Fatal(err)
		}
		if _, err := Execute(&transaction, DefaultFileSystem()); err == nil || !strings.Contains(err.Error(), "unavailable") {
			t.Fatalf("error = %v", err)
		}
	})
	t.Run("directory", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "A.mkv", "a")
		transaction, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: filepath.Join(root, "S1", "A.mkv")}})
		if err != nil {
			t.Fatal(err)
		}
		if err := os.Remove(source); err != nil {
			t.Fatal(err)
		}
		if err := os.Mkdir(source, 0755); err != nil {
			t.Fatal(err)
		}
		if _, err := Execute(&transaction, DefaultFileSystem()); err == nil || !strings.Contains(err.Error(), "not a regular file") {
			t.Fatalf("error = %v", err)
		}
	})
}

func TestPrepareAndExecuteUseInjectedValidation(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "A.mkv", "a")
	fs := DefaultFileSystem()
	rootCalls, pathCalls := 0, 0
	realRoot, realPath := fs.ValidateRoot, fs.ValidatePath
	fs.ValidateRoot = func(path string) (string, error) { rootCalls++; return realRoot(path) }
	fs.ValidatePath = func(root, path string) error { pathCalls++; return realPath(root, path) }
	transaction, err := PrepareWithFileSystem(root, []Candidate{{SourcePath: source, TargetPath: filepath.Join(root, "S1", "A.mkv")}}, fs)
	if err != nil {
		t.Fatal(err)
	}
	if rootCalls == 0 || pathCalls < 2 {
		t.Fatalf("prepare validation calls: root=%d path=%d", rootCalls, pathCalls)
	}
	beforeRoot, beforePath := rootCalls, pathCalls
	if _, err := Execute(&transaction, fs); err != nil {
		t.Fatal(err)
	}
	if rootCalls <= beforeRoot || pathCalls <= beforePath {
		t.Fatalf("execute did not revalidate: root=%d path=%d", rootCalls, pathCalls)
	}
}

func TestTemporaryPathCollisionUsesNextOwnedPath(t *testing.T) {
	root := t.TempDir()
	transaction := Transaction{ID: "fixed", Root: root}
	collision := filepath.Join(root, ".aniloom-transaction-fixed-0-0.tmp")
	fixture(t, root, filepath.Base(collision), "occupied")
	path, err := uniqueTemporaryPath(&transaction, 0, DefaultFileSystem())
	if err != nil {
		t.Fatal(err)
	}
	if path == collision || !strings.HasSuffix(path, "-0-1.tmp") {
		t.Fatalf("temporary path = %q", path)
	}
	if len(transaction.OwnedTemporaryPaths) != 1 || transaction.OwnedTemporaryPaths[0] != path {
		t.Fatalf("owned paths = %#v", transaction.OwnedTemporaryPaths)
	}
}

func TestExecuteSupportsTwoFileSwap(t *testing.T) {
	root := t.TempDir()
	a := fixture(t, root, "A.mkv", "alpha")
	b := fixture(t, root, "B.mkv", "beta")
	tx, err := Prepare(root, []Candidate{{SourcePath: a, TargetPath: b}, {SourcePath: b, TargetPath: a}})
	if err != nil {
		t.Fatal(err)
	}
	result, err := Execute(&tx, DefaultFileSystem())
	if err != nil || !result.Success {
		t.Fatalf("result=%+v err=%v", result, err)
	}
	if data, _ := os.ReadFile(a); string(data) != "beta" {
		t.Fatalf("A=%q", data)
	}
	if data, _ := os.ReadFile(b); string(data) != "alpha" {
		t.Fatalf("B=%q", data)
	}
}

func TestExecuteSupportsThreeFileCycle(t *testing.T) {
	root := t.TempDir()
	a := fixture(t, root, "A.mkv", "alpha")
	b := fixture(t, root, "B.mkv", "beta")
	c := fixture(t, root, "C.mkv", "gamma")
	tx, err := Prepare(root, []Candidate{{SourcePath: a, TargetPath: b}, {SourcePath: b, TargetPath: c}, {SourcePath: c, TargetPath: a}})
	if err != nil {
		t.Fatal(err)
	}
	result, err := Execute(&tx, DefaultFileSystem())
	if err != nil || !result.Success {
		t.Fatalf("result=%+v err=%v", result, err)
	}
	if data, _ := os.ReadFile(a); string(data) != "gamma" {
		t.Fatalf("A=%q", data)
	}
	if data, _ := os.ReadFile(b); string(data) != "alpha" {
		t.Fatalf("B=%q", data)
	}
	if data, _ := os.ReadFile(c); string(data) != "beta" {
		t.Fatalf("C=%q", data)
	}
}

func TestCycleSafeRollbackAfterPartialFinalization(t *testing.T) {
	root := t.TempDir()
	a := fixture(t, root, "A.mkv", "alpha")
	b := fixture(t, root, "B.mkv", "beta")
	c := fixture(t, root, "C.mkv", "gamma")
	tx, err := Prepare(root, []Candidate{{SourcePath: a, TargetPath: b}, {SourcePath: b, TargetPath: c}, {SourcePath: c, TargetPath: a}})
	if err != nil {
		t.Fatal(err)
	}
	fs := DefaultFileSystem()
	real := fs.Rename
	calls := 0
	fs.Rename = func(from, to string) error {
		calls++
		if calls == 5 {
			return errors.New("injected cycle finalization failure")
		}
		return real(from, to)
	}
	result, err := Execute(&tx, fs)
	if err == nil || result.Success || !result.RollbackComplete {
		t.Fatalf("result=%+v err=%v", result, err)
	}
	if len(result.LeftoverTemporaryPaths) != 0 {
		t.Fatalf("leftovers=%#v", result.LeftoverTemporaryPaths)
	}
	if data, _ := os.ReadFile(a); string(data) != "alpha" {
		t.Fatalf("A=%q", data)
	}
	if data, _ := os.ReadFile(b); string(data) != "beta" {
		t.Fatalf("B=%q", data)
	}
	if data, _ := os.ReadFile(c); string(data) != "gamma" {
		t.Fatalf("C=%q", data)
	}
}

func TestTemporaryPathAllocationExhaustionDoesNotClaimPath(t *testing.T) {
	root := t.TempDir()
	tx := Transaction{ID: "full", Root: root}
	fs := DefaultFileSystem()
	real := fs.Lstat
	fs.Lstat = func(path string) (os.FileInfo, error) {
		if strings.Contains(filepath.Base(path), ".aniloom-transaction-full-") {
			return os.Stat(root)
		}
		return real(path)
	}
	if _, err := uniqueTemporaryPath(&tx, 0, fs); err == nil || !strings.Contains(err.Error(), "could not allocate") {
		t.Fatalf("err=%v", err)
	}
	if len(tx.OwnedTemporaryPaths) != 0 {
		t.Fatalf("owned=%#v", tx.OwnedTemporaryPaths)
	}
}

func TestSameSourceAndTargetRejectedWithoutMutation(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "A.mkv", "alpha")
	if _, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: source}}); err == nil {
		t.Fatal("same source and target accepted")
	}
	if data, _ := os.ReadFile(source); string(data) != "alpha" {
		t.Fatalf("source=%q", data)
	}
}

func TestCycleRollbackEveryFinalizationPosition(t *testing.T) {
	for _, failCall := range []int{4, 5, 6} {
		t.Run(fmt.Sprintf("call-%d", failCall), func(t *testing.T) {
			root := t.TempDir()
			a := fixture(t, root, "A.mkv", "alpha")
			b := fixture(t, root, "B.mkv", "beta")
			c := fixture(t, root, "C.mkv", "gamma")
			tx, err := Prepare(root, []Candidate{{SourcePath: a, TargetPath: b}, {SourcePath: b, TargetPath: c}, {SourcePath: c, TargetPath: a}})
			if err != nil {
				t.Fatal(err)
			}
			fs := DefaultFileSystem()
			real := fs.Rename
			calls := 0
			fs.Rename = func(from, to string) error {
				calls++
				if calls == failCall {
					return errors.New("position failure")
				}
				return real(from, to)
			}
			result, err := Execute(&tx, fs)
			if err == nil || result.Success || !result.RollbackComplete {
				t.Fatalf("result=%+v err=%v", result, err)
			}
			if data, _ := os.ReadFile(a); string(data) != "alpha" {
				t.Fatalf("A=%q", data)
			}
			if data, _ := os.ReadFile(b); string(data) != "beta" {
				t.Fatalf("B=%q", data)
			}
			if data, _ := os.ReadFile(c); string(data) != "gamma" {
				t.Fatalf("C=%q", data)
			}
		})
	}
}

func TestFourFileCycleLateFailureRollsBack(t *testing.T) {
	root := t.TempDir()
	a := fixture(t, root, "A", "a")
	b := fixture(t, root, "B", "b")
	c := fixture(t, root, "C", "c")
	d := fixture(t, root, "D", "d")
	tx, err := Prepare(root, []Candidate{{SourcePath: a, TargetPath: b}, {SourcePath: b, TargetPath: c}, {SourcePath: c, TargetPath: d}, {SourcePath: d, TargetPath: a}})
	if err != nil {
		t.Fatal(err)
	}
	fs := DefaultFileSystem()
	real := fs.Rename
	calls := 0
	fs.Rename = func(from, to string) error {
		calls++
		if calls == 8 {
			return errors.New("late cycle failure")
		}
		return real(from, to)
	}
	result, err := Execute(&tx, fs)
	if err == nil || !result.RollbackComplete {
		t.Fatalf("result=%+v err=%v", result, err)
	}
	for path, want := range map[string]string{a: "a", b: "b", c: "c", d: "d"} {
		if data, _ := os.ReadFile(path); string(data) != want {
			t.Fatalf("%s=%q", path, data)
		}
	}
}

func TestExecuteSuccessMessageIsUserFacing(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "A.mkv", "a")
	target := filepath.Join(root, "Season 01", "A.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	result, err := Execute(&tx, DefaultFileSystem())
	if err != nil || result.Message != "Organization completed successfully." {
		t.Fatalf("result=%+v err=%v", result, err)
	}
}

func TestExecuteCleansNestedEmptySourcesAndPreservesRoot(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "Downloads/Nested/A.mkv", "a")
	target := filepath.Join(root, "Show", "Season 01", "A.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	result, err := Execute(&tx, DefaultFileSystem())
	if err != nil || !result.Success {
		t.Fatalf("result=%+v err=%v", result, err)
	}
	for _, d := range []string{filepath.Join(root, "Downloads", "Nested"), filepath.Join(root, "Downloads")} {
		if _, err := os.Stat(d); !os.IsNotExist(err) {
			t.Fatalf("empty source remains: %s %v", d, err)
		}
	}
	if _, err := os.Stat(root); err != nil {
		t.Fatalf("root removed: %v", err)
	}
	if len(tx.RemovedSourceDirectories) != 2 {
		t.Fatalf("removed=%#v", tx.RemovedSourceDirectories)
	}
}
func TestExecutePreservesNonEmptySource(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "Downloads/A.mkv", "a")
	keep := fixture(t, root, "Downloads/keep.txt", "keep")
	target := filepath.Join(root, "Show", "A.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	if result, err := Execute(&tx, DefaultFileSystem()); err != nil || !result.Success {
		t.Fatalf("result=%+v err=%v", result, err)
	}
	if data, err := os.ReadFile(keep); err != nil || string(data) != "keep" {
		t.Fatalf("keep=%q err=%v", data, err)
	}
	if len(tx.RemovedSourceDirectories) != 0 {
		t.Fatalf("removed=%#v", tx.RemovedSourceDirectories)
	}
}

func TestExecutePreMutationValidationFailureIsSafelyRecoverable(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "Downloads/A.mkv", "alpha")
	target := filepath.Join(root, "Show", "Season 01", "A.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(source); err != nil {
		t.Fatal(err)
	}
	result, execErr := Execute(&tx, DefaultFileSystem())
	if execErr == nil {
		t.Fatal("expected revalidation error")
	}
	if result.Success || !result.RollbackComplete || !strings.Contains(result.Message, "unavailable") {
		t.Fatalf("expected RollbackComplete=true with real message, got %+v (err=%v)", result, execErr)
	}
	if tx.Executed {
		t.Fatal("pre-mutation validation failure should not mark transaction executed")
	}
}

func TestExecuteCreateDirectoriesFailureCleansAndVerifiesDirectories(t *testing.T) {
	t.Run("clean removal marks RollbackComplete true", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "A.mkv", "alpha")
		target := filepath.Join(root, "Show", "Season 01", "A.mkv")
		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		fs := DefaultFileSystem()
		realMkdir := fs.Mkdir
		calls := 0
		fs.Mkdir = func(path string, perm os.FileMode) error {
			calls++
			if calls == 2 {
				return errors.New("injected mkdir failure")
			}
			return realMkdir(path, perm)
		}
		result, execErr := Execute(&tx, fs)
		if execErr == nil || !strings.Contains(execErr.Error(), "injected mkdir failure") {
			t.Fatalf("expected mkdir failure, got %v", execErr)
		}
		if result.Success || !result.RollbackComplete || len(result.CreatedDirectories) != 0 || len(tx.CreatedDirectories) != 0 {
			t.Fatalf("expected clean verified rollback, got result=%+v tx.Created=%#v", result, tx.CreatedDirectories)
		}
		if !strings.Contains(result.Message, "injected mkdir failure") {
			t.Fatalf("expected real message, got %q", result.Message)
		}
		if _, statErr := os.Stat(filepath.Join(root, "Show")); !os.IsNotExist(statErr) {
			t.Fatalf("partially created directory remained: %v", statErr)
		}
	})

	t.Run("failed cleanup keeps RollbackComplete false", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "A.mkv", "alpha")
		target := filepath.Join(root, "Show", "Season 01", "A.mkv")
		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		fs := DefaultFileSystem()
		realMkdir := fs.Mkdir
		calls := 0
		fs.Mkdir = func(path string, perm os.FileMode) error {
			calls++
			if calls == 2 {
				return errors.New("injected mkdir failure")
			}
			return realMkdir(path, perm)
		}
		fs.Remove = func(string) error {
			return errors.New("injected remove failure")
		}
		result, execErr := Execute(&tx, fs)
		if execErr == nil {
			t.Fatal("expected mkdir failure")
		}
		if result.Success || result.RollbackComplete || len(result.CreatedDirectories) != 1 || len(tx.CreatedDirectories) != 1 {
			t.Fatalf("expected incomplete cleanup lockout, got result=%+v tx.Created=%#v", result, tx.CreatedDirectories)
		}
		if !strings.Contains(result.Message, "incomplete") {
			t.Fatalf("expected incomplete message, got %q", result.Message)
		}
	})
}

func createLibOrgTestJunction(t *testing.T, link, target string) {
	t.Helper()
	if runtime.GOOS != "windows" {
		t.Skip("Windows NTFS junction test runs only on Windows")
	}
	if err := os.MkdirAll(filepath.Dir(link), 0755); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("cmd.exe", "/c", "mklink", "/J", link, target)
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Skipf("junction creation unavailable: %v (%s)", err, string(output))
	}
}

func TestPR65TransactionDirectoryCleanupSafety(t *testing.T) {
	t.Run("partial_mkdir_non_empty_parent_preserved_without_lockout", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "A.mkv", "alpha")
		target := filepath.Join(root, "Show", "Season 01", "A.mkv")
		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		fs := DefaultFileSystem()
		realMkdir := fs.Mkdir
		calls := 0
		keepPath := filepath.Join(root, "Show", "keep.txt")
		fs.Mkdir = func(path string, perm os.FileMode) error {
			calls++
			if calls == 2 {
				if err := os.WriteFile(keepPath, []byte("keep"), 0600); err != nil {
					return err
				}
				return errors.New("injected mkdir failure")
			}
			return realMkdir(path, perm)
		}
		result, execErr := Execute(&tx, fs)
		if execErr == nil || !strings.Contains(execErr.Error(), "injected mkdir failure") {
			t.Fatalf("expected mkdir failure, got %v", execErr)
		}
		if result.Success || !result.RollbackComplete || len(result.CreatedDirectories) != 0 || len(tx.CreatedDirectories) != 0 {
			t.Fatalf("expected non-empty dir preserved without lockout, got result=%+v tx.Created=%#v", result, tx.CreatedDirectories)
		}
		if strings.Contains(result.Message, "directory cleanup warnings") {
			t.Fatalf("did not expect warning for legitimately non-empty dir, got %q", result.Message)
		}
		if data, readErr := os.ReadFile(keepPath); readErr != nil || string(data) != "keep" {
			t.Fatalf("keep.txt altered: %q err=%v", data, readErr)
		}
	})

	t.Run("partial_mkdir_identity_capture_failure_fails_closed", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "A.mkv", "alpha")
		showDir := filepath.Join(root, "Show")
		target := filepath.Join(showDir, "Season 01", "A.mkv")
		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		fs := DefaultFileSystem()
		realMkdir := fs.Mkdir
		realLstat := fs.Lstat
		createdShow := false
		failedCapture := false
		fs.Mkdir = func(path string, perm os.FileMode) error {
			if err := realMkdir(path, perm); err != nil {
				return err
			}
			if pathKey(path) == pathKey(showDir) {
				createdShow = true
			}
			return nil
		}
		fs.Lstat = func(path string) (os.FileInfo, error) {
			if createdShow && !failedCapture && pathKey(path) == pathKey(showDir) {
				failedCapture = true
				return nil, errors.New("injected capture failure")
			}
			return realLstat(path)
		}
		result, execErr := Execute(&tx, fs)
		if execErr == nil || !strings.Contains(execErr.Error(), "capture created directory identity") {
			t.Fatalf("expected identity capture error, got %v", execErr)
		}
		if result.Success || result.RollbackComplete || len(result.CreatedDirectories) != 1 || !strings.Contains(result.Message, "without recorded ownership") {
			t.Fatalf("expected fail-closed incomplete cleanup, got %+v", result)
		}
		if info, statErr := os.Lstat(showDir); statErr != nil || !info.IsDir() {
			t.Fatalf("directory should be preserved when ownership capture fails: info=%v err=%v", info, statErr)
		}
	})

	t.Run("rollback_updates_created_dirs_and_reports_empty_dir_warning", func(t *testing.T) {
		for _, phase := range []string{"staging", "finalize"} {
			t.Run(phase, func(t *testing.T) {
				root := t.TempDir()
				source := fixture(t, root, "A.mkv", "alpha")
				destDir := filepath.Join(root, "Show", "Season 01")
				target := filepath.Join(destDir, "A.mkv")
				tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
				if err != nil {
					t.Fatal(err)
				}
				fs := DefaultFileSystem()
				realRename := fs.Rename
				calls := 0
				fs.Rename = func(oldPath, newPath string) error {
					calls++
					if phase == "staging" && calls == 1 {
						return errors.New("injected staging failure")
					}
					if phase == "finalize" && calls == 2 {
						return errors.New("injected finalize failure")
					}
					return realRename(oldPath, newPath)
				}
				result, execErr := Execute(&tx, fs)
				if execErr == nil {
					t.Fatalf("phase=%s expected error", phase)
				}
				if !result.RollbackComplete || len(result.CreatedDirectories) != 0 || len(tx.CreatedDirectories) != 0 {
					t.Fatalf("phase=%s expected empty CreatedDirectories after clean rollback, got result=%+v tx=%#v", phase, result, tx.CreatedDirectories)
				}

				// Now repeat with denied Remove on empty Season 01: files restored cleanly, warning surfaced, no lockout.
				root2 := t.TempDir()
				source2 := fixture(t, root2, "A.mkv", "alpha")
				destDir2 := filepath.Join(root2, "Show", "Season 01")
				target2 := filepath.Join(destDir2, "A.mkv")
				tx2, err := Prepare(root2, []Candidate{{SourcePath: source2, TargetPath: target2}})
				if err != nil {
					t.Fatal(err)
				}
				fs2 := DefaultFileSystem()
				realRename2 := fs2.Rename
				calls2 := 0
				fs2.Rename = func(oldPath, newPath string) error {
					calls2++
					if phase == "staging" && calls2 == 1 {
						return errors.New("injected staging failure")
					}
					if phase == "finalize" && calls2 == 2 {
						return errors.New("injected finalize failure")
					}
					return realRename2(oldPath, newPath)
				}
				fs2.Remove = func(path string) error {
					if pathKey(path) == pathKey(destDir2) {
						return os.ErrPermission
					}
					return os.Remove(path)
				}
				res2, execErr2 := Execute(&tx2, fs2)
				if execErr2 == nil {
					t.Fatalf("phase=%s expected error", phase)
				}
				if !res2.RollbackComplete || len(res2.CreatedDirectories) != 1 || !strings.Contains(res2.Message, "directory cleanup warnings:") || !strings.Contains(res2.Message, "Season 01") {
					t.Fatalf("phase=%s expected non-locking warning with remaining dir, got %+v", phase, res2)
				}
				if data, readErr := os.ReadFile(source2); readErr != nil || string(data) != "alpha" {
					t.Fatalf("phase=%s source not restored: %q err=%v", phase, data, readErr)
				}
			})
		}
	})

	t.Run("rollback_preserves_unowned_replacements_and_blocks_parent_traversal", func(t *testing.T) {
		setupCreated := func(t *testing.T) (string, string, string, Transaction) {
			t.Helper()
			root := t.TempDir()
			showDir := filepath.Join(root, "Show")
			destDir := filepath.Join(showDir, "Season 01")
			tx := Transaction{ID: "own-test", Root: root}
			if err := os.Mkdir(showDir, 0755); err != nil {
				t.Fatal(err)
			}
			recShow, err := captureCreatedDirectoryRecord(root, showDir, DefaultFileSystem())
			if err != nil {
				t.Fatal(err)
			}
			if err := os.Mkdir(destDir, 0755); err != nil {
				t.Fatal(err)
			}
			recDest, err := captureCreatedDirectoryRecord(root, destDir, DefaultFileSystem())
			if err != nil {
				t.Fatal(err)
			}
			tx.CreatedDirectories = []string{showDir, destDir}
			tx.createdDirectoryRecords = []createdDirectoryRecord{recShow, recDest}
			return root, showDir, destDir, tx
		}

		t.Run("regular_file", func(t *testing.T) {
			_, _, destDir, tx := setupCreated(t)
			if err := os.Remove(destDir); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(destDir, []byte("user-file"), 0600); err != nil {
				t.Fatal(err)
			}
			res := Rollback(&tx, DefaultFileSystem())
			if !res.RollbackComplete || !strings.Contains(res.Message, "directory cleanup warnings:") {
				t.Fatalf("expected non-locking warning for regular file replacement, got %+v", res)
			}
			if data, err := os.ReadFile(destDir); err != nil || string(data) != "user-file" {
				t.Fatalf("regular file replacement altered: %q err=%v", data, err)
			}
		})

		t.Run("symlink", func(t *testing.T) {
			root, _, destDir, tx := setupCreated(t)
			outside := t.TempDir()
			if err := os.Rename(destDir, filepath.Join(root, "MovedLeaf")); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(outside, destDir); err != nil {
				t.Skipf("symlink unavailable: %v", err)
			}
			res := Rollback(&tx, DefaultFileSystem())
			if !res.RollbackComplete || !strings.Contains(res.Message, "directory cleanup warnings:") {
				t.Fatalf("expected non-locking warning for symlink replacement, got %+v", res)
			}
			if info, err := os.Lstat(destDir); err != nil || info.Mode()&os.ModeSymlink == 0 {
				t.Fatalf("symlink replacement deleted: info=%v err=%v", info, err)
			}
		})

		t.Run("windows_junction", func(t *testing.T) {
			root, _, destDir, tx := setupCreated(t)
			outside := t.TempDir()
			if err := os.Rename(destDir, filepath.Join(root, "MovedLeaf")); err != nil {
				t.Fatal(err)
			}
			createLibOrgTestJunction(t, destDir, outside)
			res := Rollback(&tx, DefaultFileSystem())
			if !res.RollbackComplete || !strings.Contains(res.Message, "directory cleanup warnings:") {
				t.Fatalf("expected non-locking warning for junction replacement, got %+v", res)
			}
			if _, err := os.Lstat(destDir); err != nil {
				t.Fatalf("junction replacement deleted: %v", err)
			}
		})

		t.Run("parent_symlink_traversal", func(t *testing.T) {
			root, showDir, _, tx := setupCreated(t)
			outside := t.TempDir()
			outsideSeason := filepath.Join(outside, "Season 01")
			if err := os.MkdirAll(outsideSeason, 0755); err != nil {
				t.Fatal(err)
			}
			if err := os.Rename(showDir, filepath.Join(root, "MovedShow")); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(outside, showDir); err != nil {
				t.Skipf("symlink unavailable: %v", err)
			}
			res := Rollback(&tx, DefaultFileSystem())
			if !res.RollbackComplete || !strings.Contains(res.Message, "directory cleanup warnings:") {
				t.Fatalf("expected non-locking warning for parent symlink, got %+v", res)
			}
			if info, err := os.Stat(outsideSeason); err != nil || !info.IsDir() {
				t.Fatalf("outside child directory deleted via parent symlink: info=%v err=%v", info, err)
			}
		})

		t.Run("parent_windows_junction_traversal", func(t *testing.T) {
			root, showDir, _, tx := setupCreated(t)
			outside := t.TempDir()
			outsideSeason := filepath.Join(outside, "Season 01")
			if err := os.MkdirAll(outsideSeason, 0755); err != nil {
				t.Fatal(err)
			}
			if err := os.Rename(showDir, filepath.Join(root, "MovedShow")); err != nil {
				t.Fatal(err)
			}
			createLibOrgTestJunction(t, showDir, outside)
			res := Rollback(&tx, DefaultFileSystem())
			if !res.RollbackComplete || !strings.Contains(res.Message, "directory cleanup warnings:") {
				t.Fatalf("expected non-locking warning for parent junction, got %+v", res)
			}
			if info, err := os.Stat(outsideSeason); err != nil || !info.IsDir() {
				t.Fatalf("outside child directory deleted via parent junction: info=%v err=%v", info, err)
			}
		})

		t.Run("different_identity_directory", func(t *testing.T) {
			root, _, destDir, tx := setupCreated(t)
			moved := filepath.Join(root, "MovedLeaf")
			if err := os.Rename(destDir, moved); err != nil {
				t.Fatal(err)
			}
			if err := os.Mkdir(destDir, 0755); err != nil {
				t.Fatal(err)
			}
			res := Rollback(&tx, DefaultFileSystem())
			if !res.RollbackComplete || !strings.Contains(res.Message, "directory cleanup warnings:") {
				t.Fatalf("expected non-locking warning for replaced directory, got %+v", res)
			}
			if info, err := os.Lstat(destDir); err != nil || !info.IsDir() {
				t.Fatalf("replacement directory deleted: info=%v err=%v", info, err)
			}
		})

		t.Run("missing_ownership_record", func(t *testing.T) {
			root := t.TempDir()
			showDir := filepath.Join(root, "Show")
			if err := os.Mkdir(showDir, 0755); err != nil {
				t.Fatal(err)
			}
			tx := Transaction{ID: "no-own", Root: root, CreatedDirectories: []string{showDir}}
			res := Rollback(&tx, DefaultFileSystem())
			if !res.RollbackComplete || len(res.CreatedDirectories) != 1 || !strings.Contains(res.Message, "without recorded ownership") {
				t.Fatalf("expected fail-closed warning for missing ownership record, got %+v", res)
			}
			if info, err := os.Lstat(showDir); err != nil || !info.IsDir() {
				t.Fatalf("directory without ownership record was deleted: info=%v err=%v", info, err)
			}
		})
	})

	t.Run("cleanup_empty_source_directories_hardening", func(t *testing.T) {
		t.Run("validate_root_failure", func(t *testing.T) {
			root := t.TempDir()
			src := filepath.Join(root, "Downloads", "A.mkv")
			dst := filepath.Join(root, "Show", "A.mkv")
			tx := Transaction{Root: root, Operations: []Operation{{SourcePath: src, TargetPath: dst}}}
			fs := DefaultFileSystem()
			fs.ValidateRoot = func(string) (string, error) {
				return "", errors.New("unsafe root")
			}
			warnings := cleanupEmptySourceDirectories(&tx, fs)
			if len(warnings) == 0 || !strings.Contains(warnings[0], "unsafe root") {
				t.Fatalf("expected root validation warning, got %v", warnings)
			}
		})

		t.Run("regular_file_and_symlink_skipped", func(t *testing.T) {
			root := t.TempDir()
			outside := t.TempDir()
			filePath := filepath.Join(root, "FileSrc")
			if err := os.WriteFile(filePath, []byte("keep"), 0600); err != nil {
				t.Fatal(err)
			}
			txFile := Transaction{Root: root, Operations: []Operation{{SourcePath: filepath.Join(filePath, "A.mkv"), TargetPath: filepath.Join(root, "Show", "A.mkv")}}}
			warnings := cleanupEmptySourceDirectories(&txFile, DefaultFileSystem())
			if len(warnings) == 0 {
				t.Fatalf("expected warning for regular file blocking source path")
			}
			if data, err := os.ReadFile(filePath); err != nil || string(data) != "keep" {
				t.Fatalf("file altered: %q err=%v", data, err)
			}

			symPath := filepath.Join(root, "SymSrc")
			if err := os.Symlink(outside, symPath); err != nil {
				t.Skipf("symlink unavailable: %v", err)
			}
			txSym := Transaction{Root: root, Operations: []Operation{{SourcePath: filepath.Join(symPath, "A.mkv"), TargetPath: filepath.Join(root, "Show", "A.mkv")}}}
			symWarnings := cleanupEmptySourceDirectories(&txSym, DefaultFileSystem())
			if len(symWarnings) == 0 {
				t.Fatalf("expected warning for symlink source path")
			}
			if info, err := os.Lstat(symPath); err != nil || info.Mode()&os.ModeSymlink == 0 {
				t.Fatalf("symlink altered: info=%v err=%v", info, err)
			}
		})

		t.Run("concurrent_vanish_and_concurrent_populate_emit_no_spurious_warning", func(t *testing.T) {
			root := t.TempDir()
			dlDir := filepath.Join(root, "Downloads")
			if err := os.Mkdir(dlDir, 0755); err != nil {
				t.Fatal(err)
			}
			tx := Transaction{Root: root, Operations: []Operation{{SourcePath: filepath.Join(dlDir, "A.mkv"), TargetPath: filepath.Join(root, "Show", "A.mkv")}}}
			fsVanish := DefaultFileSystem()
			fsVanish.Remove = func(path string) error {
				if err := os.Remove(path); err != nil {
					return err
				}
				return os.ErrNotExist
			}
			if warnings := cleanupEmptySourceDirectories(&tx, fsVanish); len(warnings) != 0 {
				t.Fatalf("expected zero warnings on concurrent vanish, got %v", warnings)
			}

			dlDir2 := filepath.Join(root, "Downloads2")
			if err := os.Mkdir(dlDir2, 0755); err != nil {
				t.Fatal(err)
			}
			keepFile := filepath.Join(dlDir2, "keep.txt")
			tx2 := Transaction{Root: root, Operations: []Operation{{SourcePath: filepath.Join(dlDir2, "A.mkv"), TargetPath: filepath.Join(root, "Show", "A.mkv")}}}
			fsPopulate := DefaultFileSystem()
			fsPopulate.Remove = func(path string) error {
				if err := os.WriteFile(keepFile, []byte("keep"), 0600); err != nil {
					return err
				}
				return errors.New("directory not empty")
			}
			if warnings := cleanupEmptySourceDirectories(&tx2, fsPopulate); len(warnings) != 0 {
				t.Fatalf("expected zero warnings when file arrived before Remove, got %v", warnings)
			}
			if data, err := os.ReadFile(keepFile); err != nil || string(data) != "keep" {
				t.Fatalf("concurrent file lost: %q err=%v", data, err)
			}
		})
	})
}

func TestPR66TransactionRecoveryAndRollbackSafety(t *testing.T) {
	t.Run("leftover_temporary_path_lstat_error_locks_recovery", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "A.mkv", "alpha")
		target := filepath.Join(root, "Show", "Season 01", "A.mkv")
		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		fs := DefaultFileSystem()
		realRename := fs.Rename
		realLstat := fs.Lstat
		renameCalls := 0
		fs.Rename = func(oldPath, newPath string) error {
			renameCalls++
			if renameCalls == 2 {
				return errors.New("injected finalize failure")
			}
			return realRename(oldPath, newPath)
		}
		fs.Lstat = func(path string) (os.FileInfo, error) {
			if renameCalls >= 2 && strings.Contains(filepath.Base(path), ".aniloom-transaction-") {
				return nil, os.ErrPermission
			}
			return realLstat(path)
		}
		result, execErr := Execute(&tx, fs)
		if execErr == nil {
			t.Fatal("expected finalize failure")
		}
		if result.Success || result.RollbackComplete || len(result.LeftoverTemporaryPaths) != 1 || !strings.Contains(result.Message, "incomplete") {
			t.Fatalf("expected fail-closed incomplete recovery on temp Lstat error, got %+v", result)
		}
	})

	t.Run("ancestor_permission_error_preserves_incomplete_cleanup", func(t *testing.T) {
		root := t.TempDir()
		showDir := filepath.Join(root, "Show")
		if err := os.Mkdir(showDir, 0755); err != nil {
			t.Fatal(err)
		}
		source := fixture(t, root, "A.mkv", "alpha")
		seasonDir := filepath.Join(showDir, "Season 01")
		target := filepath.Join(seasonDir, "Nested", "A.mkv")
		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		fs := DefaultFileSystem()
		realMkdir := fs.Mkdir
		realLstat := fs.Lstat
		mkdirCalls := 0
		mkdirFailed := false
		fs.Mkdir = func(path string, perm os.FileMode) error {
			mkdirCalls++
			if mkdirCalls == 2 {
				mkdirFailed = true
				return errors.New("injected nested mkdir failure")
			}
			return realMkdir(path, perm)
		}
		fs.Lstat = func(path string) (os.FileInfo, error) {
			if mkdirFailed && pathKey(path) == pathKey(showDir) {
				return nil, os.ErrPermission
			}
			return realLstat(path)
		}
		result, execErr := Execute(&tx, fs)
		if execErr == nil || !strings.Contains(execErr.Error(), "injected nested mkdir failure") {
			t.Fatalf("expected nested mkdir failure, got %v", execErr)
		}
		if result.Success || result.RollbackComplete || len(result.CreatedDirectories) != 1 || len(tx.CreatedDirectories) != 1 {
			t.Fatalf("expected incomplete cleanup lockout on ancestor permission error, got result=%+v tx.Created=%#v", result, tx.CreatedDirectories)
		}
		if !strings.Contains(result.Message, "incomplete") || !strings.Contains(result.Message, "inspect parent directory") {
			t.Fatalf("expected ancestor inspection warning in message, got %q", result.Message)
		}
		if info, statErr := os.Lstat(seasonDir); statErr != nil || !info.IsDir() {
			t.Fatalf("expected Season 01 retained after ancestor inspection error, info=%v err=%v", info, statErr)
		}
	})

	t.Run("rollback_refuses_unsafe_paths", func(t *testing.T) {
		t.Run("target_symlink", func(t *testing.T) {
			root := t.TempDir()
			outside := t.TempDir()
			outsideFile := fixture(t, outside, "Season 01/A.mkv", "external")
			showDir := filepath.Join(root, "Show")
			if err := os.Symlink(outside, showDir); err != nil {
				t.Skipf("symlink unavailable: %v", err)
			}
			source := filepath.Join(root, "A.mkv")
			target := filepath.Join(showDir, "Season 01", "A.mkv")
			tx := Transaction{
				ID:   "rb-target-sym",
				Root: root,
				Operations: []Operation{{
					SourcePath: source,
					TargetPath: target,
					State:      OperationCompleted,
				}},
			}
			res := Rollback(&tx, DefaultFileSystem())
			if res.RollbackComplete || len(res.RollbackFailures) != 1 || !strings.Contains(res.RollbackFailures[0].Error, "unsafe rollback target path") {
				t.Fatalf("expected unsafe target rollback failure, got %+v", res)
			}
			if data, err := os.ReadFile(outsideFile); err != nil || string(data) != "external" {
				t.Fatalf("outside file altered: %q err=%v", data, err)
			}
			if _, err := os.Lstat(source); !os.IsNotExist(err) {
				t.Fatalf("unexpected source created: %v", err)
			}
		})

		t.Run("target_windows_junction", func(t *testing.T) {
			root := t.TempDir()
			outside := t.TempDir()
			outsideFile := fixture(t, outside, "Season 01/A.mkv", "external")
			showDir := filepath.Join(root, "Show")
			createLibOrgTestJunction(t, showDir, outside)
			source := filepath.Join(root, "A.mkv")
			target := filepath.Join(showDir, "Season 01", "A.mkv")
			tx := Transaction{
				ID:   "rb-target-junc",
				Root: root,
				Operations: []Operation{{
					SourcePath: source,
					TargetPath: target,
					State:      OperationCompleted,
				}},
			}
			res := Rollback(&tx, DefaultFileSystem())
			if res.RollbackComplete || len(res.RollbackFailures) != 1 || !strings.Contains(res.RollbackFailures[0].Error, "unsafe rollback target path") {
				t.Fatalf("expected unsafe target junction failure, got %+v", res)
			}
			if data, err := os.ReadFile(outsideFile); err != nil || string(data) != "external" {
				t.Fatalf("outside file altered: %q err=%v", data, err)
			}
		})

		t.Run("source_symlink", func(t *testing.T) {
			root := t.TempDir()
			outside := t.TempDir()
			tempPath := fixture(t, root, ".aniloom-transaction-rb-src-0-0.tmp", "staged")
			dlDir := filepath.Join(root, "Downloads")
			if err := os.Symlink(outside, dlDir); err != nil {
				t.Skipf("symlink unavailable: %v", err)
			}
			tx := Transaction{
				ID:                  "rb-src-sym",
				Root:                root,
				OwnedTemporaryPaths: []string{tempPath},
				Operations: []Operation{{
					SourcePath:    filepath.Join(dlDir, "A.mkv"),
					TemporaryPath: tempPath,
					TargetPath:    filepath.Join(root, "Show", "A.mkv"),
					State:         OperationStaged,
				}},
			}
			res := Rollback(&tx, DefaultFileSystem())
			if res.RollbackComplete || len(res.RollbackFailures) != 1 || !strings.Contains(res.RollbackFailures[0].Error, "unsafe rollback source path") {
				t.Fatalf("expected unsafe source rollback failure, got %+v", res)
			}
			if _, err := os.Lstat(filepath.Join(outside, "A.mkv")); !os.IsNotExist(err) {
				t.Fatalf("file moved outside root via symlink: %v", err)
			}
			if data, err := os.ReadFile(tempPath); err != nil || string(data) != "staged" {
				t.Fatalf("staged temp file lost: %q err=%v", data, err)
			}
		})

		t.Run("source_windows_junction", func(t *testing.T) {
			root := t.TempDir()
			outside := t.TempDir()
			tempPath := fixture(t, root, ".aniloom-transaction-rb-src-junc-0-0.tmp", "staged")
			dlDir := filepath.Join(root, "Downloads")
			createLibOrgTestJunction(t, dlDir, outside)
			tx := Transaction{
				ID:                  "rb-src-junc",
				Root:                root,
				OwnedTemporaryPaths: []string{tempPath},
				Operations: []Operation{{
					SourcePath:    filepath.Join(dlDir, "A.mkv"),
					TemporaryPath: tempPath,
					TargetPath:    filepath.Join(root, "Show", "A.mkv"),
					State:         OperationStaged,
				}},
			}
			res := Rollback(&tx, DefaultFileSystem())
			if res.RollbackComplete || len(res.RollbackFailures) != 1 || !strings.Contains(res.RollbackFailures[0].Error, "unsafe rollback source path") {
				t.Fatalf("expected unsafe source junction rollback failure, got %+v", res)
			}
			if _, err := os.Lstat(filepath.Join(outside, "A.mkv")); !os.IsNotExist(err) {
				t.Fatalf("file moved outside root via junction: %v", err)
			}
		})

		t.Run("temporary_path_symlink", func(t *testing.T) {
			root := t.TempDir()
			outside := t.TempDir()
			outsideFile := fixture(t, outside, "ext.mkv", "external")
			tempLink := filepath.Join(root, ".aniloom-transaction-rb-tmp-0-0.tmp")
			if err := os.Symlink(outsideFile, tempLink); err != nil {
				t.Skipf("symlink unavailable: %v", err)
			}
			source := filepath.Join(root, "A.mkv")
			tx := Transaction{
				ID:                  "rb-tmp-sym",
				Root:                root,
				OwnedTemporaryPaths: []string{tempLink},
				Operations: []Operation{{
					SourcePath:    source,
					TemporaryPath: tempLink,
					TargetPath:    filepath.Join(root, "Show", "A.mkv"),
					State:         OperationStaged,
				}},
			}
			res := Rollback(&tx, DefaultFileSystem())
			if res.RollbackComplete || len(res.RollbackFailures) != 1 || !strings.Contains(res.RollbackFailures[0].Error, "unsafe rollback temporary path") {
				t.Fatalf("expected unsafe temp rollback failure, got %+v", res)
			}
			if _, err := os.Lstat(source); !os.IsNotExist(err) {
				t.Fatalf("unexpected source created from unsafe temp link: %v", err)
			}
		})

		t.Run("unsafe_root_refuses_rename", func(t *testing.T) {
			root := t.TempDir()
			tempPath := fixture(t, root, ".aniloom-transaction-rb-root-0-0.tmp", "staged")
			tx := Transaction{
				ID:                  "rb-root",
				Root:                root,
				OwnedTemporaryPaths: []string{tempPath},
				Operations: []Operation{{
					SourcePath:    filepath.Join(root, "A.mkv"),
					TemporaryPath: tempPath,
					TargetPath:    filepath.Join(root, "Show", "A.mkv"),
					State:         OperationStaged,
				}},
			}
			fs := DefaultFileSystem()
			fs.ValidateRoot = func(string) (string, error) {
				return "", errors.New("unsafe root link")
			}
			fs.Rename = func(string, string) error {
				t.Fatal("Rename must not be called when root validation fails")
				return nil
			}
			res := Rollback(&tx, fs)
			if res.RollbackComplete || len(res.RollbackFailures) != 1 || !strings.Contains(res.RollbackFailures[0].Error, "revalidate library root") {
				t.Fatalf("expected root revalidation failure, got %+v", res)
			}
		})
	})
}

type multiUnwrapTestError struct {
	errs []error
}

func (e multiUnwrapTestError) Error() string {
	parts := make([]string, 0, len(e.errs))
	for _, item := range e.errs {
		if item != nil {
			parts = append(parts, item.Error())
		}
	}
	return strings.Join(parts, "\n")
}

func (e multiUnwrapTestError) Unwrap() []error {
	return e.errs
}

func TestExecuteSanitizesPathsAndPreservesFailureReasons(t *testing.T) {
	cases := []struct {
		name       string
		failOnCall int
		err        error
		wantTerms  []string
		banTerms   []string
	}{
		{
			name:       "windows_drive_link_error_wrapped_pre_stage",
			failOnCall: 1,
			err: fmt.Errorf("stage %s: %w", "S02E01.mkv", &os.LinkError{
				Op:  "rename",
				Old: `C:\Users\Alice\Videos\My Hero Academia\Season 02\S02E01.mkv`,
				New: `C:\Users\Alice\Videos\My Hero Academia\.aniloom-transaction-deadbeef-0-0.tmp`,
				Err: errors.New("The process cannot access the file because it is being used by another process."),
			}),
			wantTerms: []string{"S02E01.mkv", "being used by another process", "No files were changed."},
			banTerms:  []string{`C:\Users\Alice`, ".aniloom-transaction-"},
		},
		{
			name:       "windows_drive_link_error_after_staging_restores",
			failOnCall: 2,
			err: fmt.Errorf("finalize %s: %w", "S02E01.mkv", &os.LinkError{
				Op:  "rename",
				Old: `C:\Users\Alice\Videos\My Hero Academia\.aniloom-transaction-deadbeef-0-0.tmp`,
				New: `C:\Users\Alice\Videos\My Hero Academia\S02E01.mkv`,
				Err: errors.New("Access is denied."),
			}),
			wantTerms: []string{"S02E01.mkv", "Access is denied", "All original files were restored."},
			banTerms:  []string{`C:\Users\Alice`, ".aniloom-transaction-"},
		},
		{
			name:       "unc_link_error_with_spaces_nested_wrap",
			failOnCall: 2,
			err: fmt.Errorf("batch finalize: %w", fmt.Errorf("finalize %s: %w", "Ep 02.mkv", &os.LinkError{
				Op:  "rename",
				Old: `\\NAS-01\My Anime Share\Show (2024)\.aniloom-transaction-cafebabe-0-0.tmp`,
				New: `\\NAS-01\My Anime Share\Show (2024)\Ep 02.mkv`,
				Err: os.ErrPermission,
			})),
			wantTerms: []string{"Ep 02.mkv", os.ErrPermission.Error(), "restored"},
			banTerms:  []string{`\\NAS-01`, "My Anime Share", ".aniloom-transaction-"},
		},
		{
			name:       "posix_path_with_spaces_and_parens",
			failOnCall: 1,
			err: fmt.Errorf("outer step: %w", &os.PathError{
				Op:   "lstat",
				Path: "/home/alice/My Anime/Show (2024)/Ep 03 (1080p).mkv",
				Err:  os.ErrNotExist,
			}),
			wantTerms: []string{"Ep 03 (1080p).mkv", os.ErrNotExist.Error()},
			banTerms:  []string{"/home/alice", "/My Anime/"},
		},
		{
			name:       "parenthesized_paths_and_read_write_prose",
			failOnCall: 1,
			err: errors.New(
				`outer step (C:\Users\Alice\Show (2024)\Ep 01 (1080p).mkv). Read/write error; retry /home/alice/My Anime/custom.nfo failed (exit 1) / retry`,
			),
			wantTerms: []string{
				"outer step (Ep 01 (1080p).mkv). Read/write error",
				"retry custom.nfo failed (exit 1) / retry",
			},
			banTerms: []string{`C:\Users\Alice`, `Show (2024)`, `/home/alice`, `/My Anime/`},
		},
		{
			name:       "extensionless_directory_and_arbitrary_extension",
			failOnCall: 1,
			err: errors.New(
				`mkdir C:\Users\Alice\Show\Season 01. Read/write error; open C:\Users\Alice\Show\data.unknownext failed (exit 1) / retry`,
			),
			wantTerms: []string{
				"mkdir Season 01. Read/write error",
				"open data.unknownext failed (exit 1) / retry",
			},
			banTerms: []string{`C:\Users\Alice`},
		},
		{
			name:       "multi_unwrap_error_slice_with_dedup_and_mixed_paths",
			failOnCall: 1,
			err: multiUnwrapTestError{errs: []error{
				&os.PathError{Op: "open", Path: `D:\Private\Folder\A.mkv`, Err: errors.New("sharing violation")},
				&os.PathError{Op: "open", Path: `D:\Mirror\Folder\A.mkv`, Err: errors.New("sharing violation")},
				errors.New(`cleanup /var/tmp/work/.aniloom-transaction-1234-0-0.tmp failed`),
			}},
			wantTerms: []string{"A.mkv: sharing violation; cleanup temporary staging file failed"},
			banTerms:  []string{`D:\Private`, `D:\Mirror`, "/var/tmp", ".aniloom-transaction-"},
		},
		{
			name:       "wrapped_multi_unwrap_and_multiple_paths",
			failOnCall: 1,
			err: fmt.Errorf("batch failed: %w", multiUnwrapTestError{errs: []error{
				errors.New(`cannot move C:\Users\Bob\Anime\Ep04.mkv to \\Server\My Share\Show\.aniloom-transaction-99-0-0.tmp: access denied`),
				&os.PathError{Op: "stat", Path: `/mnt/media/My Show/Ep05.mkv`, Err: os.ErrPermission},
			}}),
			wantTerms: []string{
				"batch failed: cannot move Ep04.mkv to temporary staging file: access denied; Ep05.mkv: " + os.ErrPermission.Error(),
			},
			banTerms: []string{`C:\Users\Bob`, `\\Server\My Share`, `/mnt/media/`, ".aniloom-transaction-"},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			source := fixture(t, root, "Downloads/Ep.mkv", "alpha")
			target := filepath.Join(root, "Show", "Ep.mkv")
			tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
			if err != nil {
				t.Fatal(err)
			}
			fs := DefaultFileSystem()
			realRename := fs.Rename
			calls := 0
			fs.Rename = func(oldPath, newPath string) error {
				calls++
				if calls == tc.failOnCall {
					return tc.err
				}
				return realRename(oldPath, newPath)
			}
			res, execErr := Execute(&tx, fs)
			if execErr == nil || res.Success || !res.RollbackComplete {
				t.Fatalf("unexpected result=%+v err=%v", res, execErr)
			}
			for _, want := range tc.wantTerms {
				if !strings.Contains(res.Message, want) {
					t.Fatalf("message %q missing %q", res.Message, want)
				}
			}
			for _, ban := range tc.banTerms {
				if strings.Contains(res.Message, ban) {
					t.Fatalf("message %q leaked banned substring %q", res.Message, ban)
				}
			}
			if strings.Contains(res.Message, root) {
				t.Fatalf("message %q leaked temp root %q", res.Message, root)
			}
		})
	}
}

func TestExecuteCleanupWarningsSanitizePaths(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "Downloads/Ep.mkv", "alpha")
	target := filepath.Join(root, "Show", "Season 01", "Ep.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	fs := DefaultFileSystem()
	realRename := fs.Rename
	calls := 0
	fs.Rename = func(oldPath, newPath string) error {
		calls++
		if calls == 2 {
			return &os.LinkError{Op: "rename", Old: oldPath, New: newPath, Err: errors.New("final rename blocked")}
		}
		return realRename(oldPath, newPath)
	}
	fs.Remove = func(path string) error {
		return &os.PathError{Op: "remove", Path: path, Err: errors.New("cleanup permission denied")}
	}
	res, execErr := Execute(&tx, fs)
	if execErr == nil || res.Success || !res.RollbackComplete {
		t.Fatalf("expected clean rollback with cleanup warning, got res=%+v err=%v", res, execErr)
	}
	for _, want := range []string{"directory cleanup warnings:", "Season 01", "cleanup permission denied", "Ep.mkv"} {
		if !strings.Contains(res.Message, want) {
			t.Fatalf("message %q missing %q", res.Message, want)
		}
	}
	if strings.Contains(res.Message, root) || strings.Contains(res.Message, ".aniloom-transaction-") {
		t.Fatalf("message %q leaked internal path or temp filename", res.Message)
	}
}

func TestExecuteIncompleteRollbackPreservesReasonWithoutLeakingPaths(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "A.mkv", "alpha")
	target := filepath.Join(root, "Season 01", "A.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	fs := DefaultFileSystem()
	realRename := fs.Rename
	calls := 0
	fs.Rename = func(oldPath, newPath string) error {
		calls++
		if calls == 2 {
			return &os.LinkError{Op: "rename", Old: newPath, New: target, Err: errors.New("target locked")}
		}
		if calls == 3 {
			return errors.New("rollback permission denied")
		}
		return realRename(oldPath, newPath)
	}
	res, execErr := Execute(&tx, fs)
	if execErr == nil || res.Success || res.RollbackComplete {
		t.Fatalf("expected incomplete rollback, got res=%+v err=%v", res, execErr)
	}
	for _, want := range []string{"A.mkv", "target locked", "incomplete", "rollback permission denied"} {
		if !strings.Contains(res.Message, want) {
			t.Fatalf("message %q missing %q", res.Message, want)
		}
	}
	for _, ban := range []string{root, ".aniloom-transaction-"} {
		if strings.Contains(res.Message, ban) {
			t.Fatalf("message %q leaked %q", res.Message, ban)
		}
	}
}
