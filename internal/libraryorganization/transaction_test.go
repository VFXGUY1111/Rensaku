package libraryorganization

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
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
