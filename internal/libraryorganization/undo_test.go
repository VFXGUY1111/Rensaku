package libraryorganization

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestUndoRestoresMultiSeasonTransactionAndRemovesOwnedDirectories(t *testing.T) {
	root := t.TempDir()
	first := fixture(t, root, "Downloads/S1E01.mkv", "s1")
	subtitle := fixture(t, root, "Downloads/S1E01.en.ass", "sub")
	second := fixture(t, root, "Downloads/S2E01.mkv", "s2")
	candidates := []Candidate{
		{SourcePath: first, TargetPath: filepath.Join(root, "Show", "Season 01", "Show S01E01.mkv"), Kind: "video", Group: "s1e1"},
		{SourcePath: subtitle, TargetPath: filepath.Join(root, "Show", "Season 01", "Show S01E01.en.ass"), Kind: "subtitle", Group: "s1e1"},
		{SourcePath: second, TargetPath: filepath.Join(root, "Show", "Season 02", "Show S02E01.mkv"), Kind: "video", Group: "s2e1"},
	}
	transaction, err := Prepare(root, candidates)
	if err != nil {
		t.Fatal(err)
	}
	execution, err := Execute(&transaction, DefaultFileSystem())
	if err != nil || !execution.Success {
		t.Fatalf("execute = %+v, %v", execution, err)
	}

	undo, err := Undo(transaction, DefaultFileSystem())
	if err != nil || !undo.Success || len(undo.Restored) != 3 {
		t.Fatalf("undo = %+v, %v", undo, err)
	}
	for _, candidate := range candidates {
		if _, statErr := os.Stat(candidate.SourcePath); statErr != nil {
			t.Fatalf("source was not restored: %q: %v", candidate.SourcePath, statErr)
		}
		if _, statErr := os.Stat(candidate.TargetPath); !os.IsNotExist(statErr) {
			t.Fatalf("organized target still exists: %q: %v", candidate.TargetPath, statErr)
		}
	}
	if _, statErr := os.Stat(filepath.Join(root, "Show")); !os.IsNotExist(statErr) {
		t.Fatalf("transaction-created directory remains: %v", statErr)
	}
}

func TestUndoFailureRecoversOrganizedState(t *testing.T) {
	root := t.TempDir()
	first := fixture(t, root, "Downloads/A.mkv", "a")
	second := fixture(t, root, "Downloads/B.mkv", "b")
	candidates := []Candidate{
		{SourcePath: first, TargetPath: filepath.Join(root, "Show", "Season 01", "A.mkv")},
		{SourcePath: second, TargetPath: filepath.Join(root, "Show", "Season 02", "B.mkv")},
	}
	transaction, err := Prepare(root, candidates)
	if err != nil {
		t.Fatal(err)
	}
	execution, err := Execute(&transaction, DefaultFileSystem())
	if err != nil || !execution.Success {
		t.Fatalf("execute = %+v, %v", execution, err)
	}

	fs := DefaultFileSystem()
	realRename := fs.Rename
	calls := 0
	fs.Rename = func(oldPath, newPath string) error {
		calls++
		if calls == 4 {
			return errors.New("injected undo finalization failure")
		}
		return realRename(oldPath, newPath)
	}
	result, err := Undo(transaction, fs)
	if err == nil || !strings.Contains(err.Error(), "undo finalization failure") {
		t.Fatalf("error = %v", err)
	}
	if result.Success || len(result.RecoveryFailures) != 0 || len(result.ForwardRecovered) != 2 {
		t.Fatalf("undo result = %+v", result)
	}
	for _, candidate := range candidates {
		if _, statErr := os.Stat(candidate.TargetPath); statErr != nil {
			t.Fatalf("organized state was not recovered: %q: %v", candidate.TargetPath, statErr)
		}
		if _, statErr := os.Stat(candidate.SourcePath); !os.IsNotExist(statErr) {
			t.Fatalf("original path exists after failed undo recovery: %q", candidate.SourcePath)
		}
	}
}

func TestPrepareUndoRejectsIncompleteTransactionWithoutMutation(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "A.mkv", "a")
	transaction := Transaction{
		Root: root,
		Operations: []Operation{{
			SourcePath: source,
			TargetPath: filepath.Join(root, "Season 01", "A.mkv"),
			State:      OperationPlanned,
		}},
	}
	if _, err := PrepareUndo(transaction); err == nil || !strings.Contains(err.Error(), "not complete") {
		t.Fatalf("error = %v", err)
	}
	if _, err := os.Stat(source); err != nil {
		t.Fatalf("preflight changed source: %v", err)
	}
}

func TestUndoPreservesPreexistingAndNonEmptyDirectories(t *testing.T) {
	root := t.TempDir()
	preexisting := filepath.Join(root, "Show")
	if err := os.MkdirAll(preexisting, 0755); err != nil {
		t.Fatal(err)
	}
	source := fixture(t, root, "A.mkv", "a")
	transaction, err := Prepare(root, []Candidate{{
		SourcePath: source,
		TargetPath: filepath.Join(preexisting, "Season 01", "A.mkv"),
	}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Execute(&transaction, DefaultFileSystem()); err != nil {
		t.Fatal(err)
	}
	keep := filepath.Join(transaction.CreatedDirectories[0], "keep.txt")
	if err := os.WriteFile(keep, []byte("keep"), 0600); err != nil {
		t.Fatal(err)
	}
	result, err := Undo(transaction, DefaultFileSystem())
	if err != nil || !result.Success {
		t.Fatalf("undo = %+v, %v", result, err)
	}
	if _, err := os.Stat(preexisting); err != nil {
		t.Fatalf("pre-existing directory was removed: %v", err)
	}
	if _, err := os.Stat(filepath.Dir(keep)); err != nil {
		t.Fatalf("non-empty transaction directory was removed: %v", err)
	}
}

func TestUndoRefusesOccupiedOriginalDestination(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "Downloads/A.mkv", "a")
	target := filepath.Join(root, "Show", "Season 01", "A.mkv")
	transaction, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Execute(&transaction, DefaultFileSystem()); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(source), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, []byte("intruder"), 0600); err != nil {
		t.Fatal(err)
	}
	result, err := Undo(transaction, DefaultFileSystem())
	if err == nil || result.Success {
		t.Fatalf("result=%+v err=%v", result, err)
	}
	if data, readErr := os.ReadFile(source); readErr != nil || string(data) != "intruder" {
		t.Fatalf("occupied source changed: %q %v", data, readErr)
	}
	if data, readErr := os.ReadFile(target); readErr != nil || string(data) != "a" {
		t.Fatalf("organized target changed: %q %v", data, readErr)
	}
}

func TestPrepareUndoUsesInjectedFileSystem(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "A.mkv", "a")
	target := filepath.Join(root, "S1", "A.mkv")
	transaction, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Execute(&transaction, DefaultFileSystem()); err != nil {
		t.Fatal(err)
	}
	fs := DefaultFileSystem()
	calls := 0
	real := fs.Lstat
	fs.Lstat = func(path string) (os.FileInfo, error) { calls++; return real(path) }
	if _, err := PrepareUndoWithFileSystem(transaction, fs); err != nil {
		t.Fatal(err)
	}
	if calls == 0 {
		t.Fatal("injected Lstat was not used")
	}
}

func TestRepeatedUndoFailsBeforeMutation(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "A.mkv", "alpha")
	target := filepath.Join(root, "S1", "A.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = Execute(&tx, DefaultFileSystem()); err != nil {
		t.Fatal(err)
	}
	if result, err := Undo(tx, DefaultFileSystem()); err != nil || !result.Success {
		t.Fatalf("first undo=%+v err=%v", result, err)
	}
	if _, err := Undo(tx, DefaultFileSystem()); err == nil {
		t.Fatal("second undo unexpectedly succeeded")
	}
	if data, _ := os.ReadFile(source); string(data) != "alpha" {
		t.Fatalf("source=%q", data)
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatalf("target recreated: %v", err)
	}
}

func TestUndoRecoveryMessageRequiresCompleteRecovery(t *testing.T) {
	result := UndoResult{RecoveryComplete: false, RecoveryFailures: []Operation{}}
	if result.RecoveryComplete {
		t.Fatal("invalid incomplete recovery fixture")
	}
}

func TestUndoSuccessMessageIsUserFacing(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "A.mkv", "a")
	target := filepath.Join(root, "Season 01", "A.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Execute(&tx, DefaultFileSystem()); err != nil {
		t.Fatal(err)
	}
	result, err := Undo(tx, DefaultFileSystem())
	if err != nil || result.Message != "Organization was undone successfully." {
		t.Fatalf("result=%+v err=%v", result, err)
	}
}

func TestUndoRecreatesRemovedNestedSourceDirectories(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "Downloads/Nested/A.mkv", "a")
	target := filepath.Join(root, "Show", "A.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	if result, err := Execute(&tx, DefaultFileSystem()); err != nil || !result.Success {
		t.Fatalf("execute=%+v err=%v", result, err)
	}
	undo, err := Undo(tx, DefaultFileSystem())
	if err != nil || !undo.Success {
		t.Fatalf("undo=%+v err=%v", undo, err)
	}
	if data, err := os.ReadFile(source); err != nil || string(data) != "a" {
		t.Fatalf("source=%q err=%v", data, err)
	}
	if len(undo.RecreatedDirectories) != 2 {
		t.Fatalf("recreated=%#v", undo.RecreatedDirectories)
	}
}

func TestUndoPreMutationFailureIsRetryableAndLeavesNoRecreatedDirectories(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "Downloads/Nested/A.mkv", "alpha")
	target := filepath.Join(root, "Show", "Season 01", "A.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Execute(&tx, DefaultFileSystem()); err != nil {
		t.Fatal(err)
	}
	backupTarget := filepath.Join(root, "backup.mkv")
	if err := os.Rename(target, backupTarget); err != nil {
		t.Fatal(err)
	}
	result, undoErr := Undo(tx, DefaultFileSystem())
	if undoErr == nil {
		t.Fatal("expected missing organized file error")
	}
	if result.Success || !result.RecoveryComplete || len(result.RecreatedDirectories) != 0 || !strings.Contains(result.Message, "unavailable") {
		t.Fatalf("unexpected pre-mutation undo result: %+v (err=%v)", result, undoErr)
	}
	if _, statErr := os.Stat(filepath.Join(root, "Downloads")); !os.IsNotExist(statErr) {
		t.Fatalf("removed source directory was recreated despite failed Undo preflight: %v", statErr)
	}

	if err := os.Rename(backupTarget, target); err != nil {
		t.Fatal(err)
	}
	retry, retryErr := Undo(tx, DefaultFileSystem())
	if retryErr != nil || !retry.Success || !retry.RecoveryComplete {
		t.Fatalf("retry undo failed: result=%+v err=%v", retry, retryErr)
	}
	if data, readErr := os.ReadFile(source); readErr != nil || string(data) != "alpha" {
		t.Fatalf("restored source mismatch: %q, %v", data, readErr)
	}
}

func TestUndoRejectsRemovedSourceDirectoryOccupiedByFile(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "Downloads/Nested/A.mkv", "alpha")
	target := filepath.Join(root, "Show", "A.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Execute(&tx, DefaultFileSystem()); err != nil {
		t.Fatal(err)
	}
	blockingFile := filepath.Join(root, "Downloads")
	if err := os.WriteFile(blockingFile, []byte("blocker"), 0600); err != nil {
		t.Fatal(err)
	}
	result, undoErr := Undo(tx, DefaultFileSystem())
	if undoErr == nil {
		t.Fatal("expected occupied removed source directory error")
	}
	if result.Success || !result.RecoveryComplete || len(result.RecreatedDirectories) != 0 || strings.TrimSpace(result.Message) == "" {
		t.Fatalf("unexpected result: %+v (err=%v)", result, undoErr)
	}
	if data, readErr := os.ReadFile(blockingFile); readErr != nil || string(data) != "blocker" {
		t.Fatalf("blocking file changed: %q, %v", data, readErr)
	}
	if data, readErr := os.ReadFile(target); readErr != nil || string(data) != "alpha" {
		t.Fatalf("organized file changed: %q, %v", data, readErr)
	}
}

func TestUndoRecreateDirectoriesFailureCleansUpAndVerifies(t *testing.T) {
	t.Run("clean cleanup marks RecoveryComplete true", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "Downloads/Nested/A.mkv", "alpha")
		target := filepath.Join(root, "Show", "A.mkv")
		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := Execute(&tx, DefaultFileSystem()); err != nil {
			t.Fatal(err)
		}
		fs := DefaultFileSystem()
		realMkdir := fs.Mkdir
		calls := 0
		fs.Mkdir = func(path string, perm os.FileMode) error {
			calls++
			if calls == 2 {
				return errors.New("injected recreate failure")
			}
			return realMkdir(path, perm)
		}
		result, undoErr := Undo(tx, fs)
		if undoErr == nil || !strings.Contains(undoErr.Error(), "injected recreate failure") {
			t.Fatalf("expected recreate failure, got %v", undoErr)
		}
		if result.Success || !result.RecoveryComplete || len(result.RecreatedDirectories) != 0 || !strings.Contains(result.Message, "injected recreate failure") {
			t.Fatalf("unexpected result: %+v", result)
		}
		if _, statErr := os.Stat(filepath.Join(root, "Downloads")); !os.IsNotExist(statErr) {
			t.Fatalf("partially recreated directory remained: %v", statErr)
		}
	})

	t.Run("failed cleanup keeps RecoveryComplete false", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "Downloads/Nested/A.mkv", "alpha")
		target := filepath.Join(root, "Show", "A.mkv")
		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := Execute(&tx, DefaultFileSystem()); err != nil {
			t.Fatal(err)
		}
		fs := DefaultFileSystem()
		realMkdir := fs.Mkdir
		calls := 0
		fs.Mkdir = func(path string, perm os.FileMode) error {
			calls++
			if calls == 2 {
				return errors.New("injected recreate failure")
			}
			return realMkdir(path, perm)
		}
		fs.Remove = func(string) error {
			return errors.New("injected remove failure")
		}
		result, undoErr := Undo(tx, fs)
		if undoErr == nil {
			t.Fatal("expected recreate failure")
		}
		if result.Success || result.RecoveryComplete || len(result.RecreatedDirectories) != 1 || !strings.Contains(result.Message, "incomplete") {
			t.Fatalf("unexpected incomplete cleanup result: %+v", result)
		}
	})
}

func TestUndoExecutePreValidationFailureIsRetryableAndCleansRecreatedDirectories(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "Downloads/Nested/A.mkv", "alpha")
	target := filepath.Join(root, "Show", "A.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Execute(&tx, DefaultFileSystem()); err != nil {
		t.Fatal(err)
	}
	fs := DefaultFileSystem()
	realLstat := fs.Lstat
	targetStats := 0
	fs.Lstat = func(path string) (os.FileInfo, error) {
		if pathKey(path) == pathKey(target) {
			targetStats++
			if targetStats == 2 {
				return nil, errors.New("injected revalidation stat failure")
			}
		}
		return realLstat(path)
	}
	result, undoErr := Undo(tx, fs)
	if undoErr == nil || !strings.Contains(undoErr.Error(), "injected revalidation stat failure") {
		t.Fatalf("expected revalidation failure, got %v", undoErr)
	}
	if result.Success || !result.RecoveryComplete || len(result.RecreatedDirectories) != 0 || len(result.ForwardRecovered) != 0 {
		t.Fatalf("expected retryable clean undo failure, got %+v", result)
	}
	if !strings.Contains(result.Message, "injected revalidation stat failure") {
		t.Fatalf("expected real message, got %q", result.Message)
	}
	if _, statErr := os.Stat(filepath.Join(root, "Downloads")); !os.IsNotExist(statErr) {
		t.Fatalf("recreated source directory leaked: %v", statErr)
	}
	retry, retryErr := Undo(tx, DefaultFileSystem())
	if retryErr != nil || !retry.Success || !retry.RecoveryComplete {
		t.Fatalf("retry undo failed: result=%+v err=%v", retry, retryErr)
	}
}

func TestUndoIncompleteForwardRecoveryRetainsIncompleteStatus(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "Downloads/A.mkv", "alpha")
	target := filepath.Join(root, "Show", "Season 01", "A.mkv")
	tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Execute(&tx, DefaultFileSystem()); err != nil {
		t.Fatal(err)
	}
	fs := DefaultFileSystem()
	realRename := fs.Rename
	calls := 0
	fs.Rename = func(oldPath, newPath string) error {
		calls++
		if calls == 2 {
			return errors.New("injected undo finalize failure")
		}
		if calls == 3 {
			return errors.New("injected undo forward recovery failure")
		}
		return realRename(oldPath, newPath)
	}
	result, undoErr := Undo(tx, fs)
	if undoErr == nil {
		t.Fatal("expected undo failure")
	}
	if result.Success || result.RecoveryComplete || len(result.RecoveryFailures) != 1 || len(result.LeftoverTemporaryPaths) != 1 {
		t.Fatalf("expected incomplete recovery protection, got %+v", result)
	}
	if !strings.Contains(result.Message, "incomplete") {
		t.Fatalf("expected incomplete message, got %q", result.Message)
	}
}
