package libraryorganization

import (
	"errors"
	"fmt"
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
	if !strings.Contains(result.Message, "undo finalization failure") || !strings.Contains(result.Message, "restored") {
		t.Fatalf("expected failure reason and restoration notice, got %q", result.Message)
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

func TestPR65UndoDirectoryCleanupSafety(t *testing.T) {
	t.Run("failed_recreate_non_empty_parent_preserved_without_lockout", func(t *testing.T) {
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
		keepPath := filepath.Join(root, "Downloads", "keep.txt")
		fs := DefaultFileSystem()
		realMkdir := fs.Mkdir
		calls := 0
		fs.Mkdir = func(path string, perm os.FileMode) error {
			calls++
			if calls == 2 {
				if err := os.WriteFile(keepPath, []byte("keep"), 0600); err != nil {
					return err
				}
				return errors.New("injected recreate failure")
			}
			return realMkdir(path, perm)
		}
		result, undoErr := Undo(tx, fs)
		if undoErr == nil || !strings.Contains(undoErr.Error(), "injected recreate failure") {
			t.Fatalf("expected recreate failure, got %v", undoErr)
		}
		if result.Success || !result.RecoveryComplete || len(result.RecreatedDirectories) != 0 {
			t.Fatalf("expected non-empty recreated dir preserved without lockout, got %+v", result)
		}
		if data, readErr := os.ReadFile(keepPath); readErr != nil || string(data) != "keep" {
			t.Fatalf("keep.txt altered: %q err=%v", data, readErr)
		}
	})

	t.Run("failed_recreate_identity_capture_failure_fails_closed", func(t *testing.T) {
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
		downloadsDir := filepath.Join(root, "Downloads")
		fs := DefaultFileSystem()
		realMkdir := fs.Mkdir
		realLstat := fs.Lstat
		createdDownloads := false
		failedCapture := false
		fs.Mkdir = func(path string, perm os.FileMode) error {
			if err := realMkdir(path, perm); err != nil {
				return err
			}
			if pathKey(path) == pathKey(downloadsDir) {
				createdDownloads = true
			}
			return nil
		}
		fs.Lstat = func(path string) (os.FileInfo, error) {
			if createdDownloads && !failedCapture && pathKey(path) == pathKey(downloadsDir) {
				failedCapture = true
				return nil, errors.New("injected capture failure")
			}
			return realLstat(path)
		}
		result, undoErr := Undo(tx, fs)
		if undoErr == nil || !strings.Contains(undoErr.Error(), "capture created directory identity") {
			t.Fatalf("expected capture error, got %v", undoErr)
		}
		if result.Success || result.RecoveryComplete || len(result.RecreatedDirectories) != 1 || !strings.Contains(result.Message, "without recorded ownership") {
			t.Fatalf("expected fail-closed incomplete recreated cleanup, got %+v", result)
		}
		if info, statErr := os.Lstat(downloadsDir); statErr != nil || !info.IsDir() {
			t.Fatalf("Downloads dir should remain preserved: info=%v err=%v", info, statErr)
		}
	})

	t.Run("failed_reverse_execute_cleanup_error_and_non_empty_semantics", func(t *testing.T) {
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
		nestedDir := filepath.Join(root, "Downloads", "Nested")
		fsErr := DefaultFileSystem()
		realLstat := fsErr.Lstat
		targetStats := 0
		fsErr.Lstat = func(path string) (os.FileInfo, error) {
			if pathKey(path) == pathKey(target) {
				targetStats++
				if targetStats == 2 {
					return nil, errors.New("injected revalidation stat failure")
				}
			}
			return realLstat(path)
		}
		fsErr.Remove = func(path string) error {
			if pathKey(path) == pathKey(nestedDir) {
				return os.ErrPermission
			}
			return os.Remove(path)
		}
		res, undoErr := Undo(tx, fsErr)
		if undoErr == nil || res.RecoveryComplete || !strings.Contains(res.Message, "recreated directory cleanup was incomplete") || strings.Contains(res.Message, "forward recovery was incomplete") {
			t.Fatalf("expected accurate recreated-cleanup-incomplete message, got res=%+v err=%v", res, undoErr)
		}

		// Non-empty recreated directory stays unlocked when reverse Execute fails pre-validation.
		root2 := t.TempDir()
		source2 := fixture(t, root2, "Downloads/Nested/A.mkv", "alpha")
		target2 := filepath.Join(root2, "Show", "A.mkv")
		tx2, err := Prepare(root2, []Candidate{{SourcePath: source2, TargetPath: target2}})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := Execute(&tx2, DefaultFileSystem()); err != nil {
			t.Fatal(err)
		}
		keepPath := filepath.Join(root2, "Downloads", "Nested", "keep.txt")
		fsKeep := DefaultFileSystem()
		realLstat2 := fsKeep.Lstat
		stats2 := 0
		fsKeep.Lstat = func(path string) (os.FileInfo, error) {
			if pathKey(path) == pathKey(target2) {
				stats2++
				if stats2 == 2 {
					if err := os.WriteFile(keepPath, []byte("keep"), 0600); err != nil {
						return nil, err
					}
					return nil, errors.New("injected revalidation stat failure")
				}
			}
			return realLstat2(path)
		}
		resKeep, undoErrKeep := Undo(tx2, fsKeep)
		if undoErrKeep == nil || !resKeep.RecoveryComplete || len(resKeep.RecreatedDirectories) != 0 {
			t.Fatalf("expected non-empty recreated dir preserved without lockout, got res=%+v err=%v", resKeep, undoErrKeep)
		}
		if data, readErr := os.ReadFile(keepPath); readErr != nil || string(data) != "keep" {
			t.Fatalf("keep.txt altered: %q err=%v", data, readErr)
		}
	})

	t.Run("successful_undo_preserves_unowned_replacements_and_tracks_removed", func(t *testing.T) {
		setupEmptyLeafCase := func(t *testing.T) (string, string, string, string, string, Transaction) {
			t.Helper()
			root := t.TempDir()
			outside := t.TempDir()
			source := fixture(t, root, "Downloads/A.mkv", "alpha")
			showDir := filepath.Join(root, "Show")
			destDir := filepath.Join(showDir, "Season 01")
			keepDir := filepath.Join(root, "LiveDir")
			tx, err := Prepare(root, []Candidate{
				{SourcePath: source, TargetPath: filepath.Join(keepDir, "A.mkv")},
			})
			if err != nil {
				t.Fatal(err)
			}
			if _, err := Execute(&tx, DefaultFileSystem()); err != nil {
				t.Fatal(err)
			}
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
			tx.CreatedDirectories = append(tx.CreatedDirectories, showDir, destDir)
			tx.createdDirectoryRecords = append(tx.createdDirectoryRecords, recShow, recDest)
			return root, outside, source, showDir, destDir, tx
		}
		t.Run("tracks_removed_owned_empty_dirs", func(t *testing.T) {
			root, _, source, showDir, destDir, tx := setupEmptyLeafCase(t)
			res, err := Undo(tx, DefaultFileSystem())
			if err != nil || !res.Success || !res.RecoveryComplete {
				t.Fatalf("unexpected Undo result: res=%+v err=%v", res, err)
			}
			if res.Message != "Organization was undone successfully." {
				t.Fatalf("unexpected Undo message: %q", res.Message)
			}
			liveDir := filepath.Join(root, "LiveDir")
			if len(res.RemovedDirectories) != 3 || pathKey(res.RemovedDirectories[0]) != pathKey(destDir) || pathKey(res.RemovedDirectories[1]) != pathKey(showDir) || pathKey(res.RemovedDirectories[2]) != pathKey(liveDir) {
				t.Fatalf("expected [%q, %q, %q] in RemovedDirectories, got %#v", destDir, showDir, liveDir, res.RemovedDirectories)
			}
			if _, statErr := os.Stat(showDir); !os.IsNotExist(statErr) {
				t.Fatalf("expected Show removed, err=%v", statErr)
			}
			if _, statErr := os.Stat(liveDir); !os.IsNotExist(statErr) {
				t.Fatalf("expected LiveDir removed by ownership-verified Undo cleanup, err=%v", statErr)
			}
			if data, rerr := os.ReadFile(source); rerr != nil || string(data) != "alpha" {
				t.Fatalf("source not restored: %q err=%v", data, rerr)
			}
		})

		t.Run("regular_file", func(t *testing.T) {
			root, _, source, _, destDir, tx := setupEmptyLeafCase(t)
			if err := os.Remove(destDir); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(destDir, []byte("user-file"), 0600); err != nil {
				t.Fatal(err)
			}
			res, err := Undo(tx, DefaultFileSystem())
			if err != nil || !res.Success || !res.RecoveryComplete || !strings.Contains(res.Message, "directory cleanup warnings:") {
				t.Fatalf("unexpected Undo result: res=%+v err=%v", res, err)
			}
			liveDir := filepath.Join(root, "LiveDir")
			if len(res.RemovedDirectories) != 1 || pathKey(res.RemovedDirectories[0]) != pathKey(liveDir) {
				t.Fatalf("expected [%q] in RemovedDirectories when LiveDir was removed and Season 01 was skipped, got %#v", liveDir, res.RemovedDirectories)
			}
			if _, statErr := os.Stat(liveDir); !os.IsNotExist(statErr) {
				t.Fatalf("expected LiveDir removed by ownership-verified Undo cleanup, err=%v", statErr)
			}
			if data, rerr := os.ReadFile(destDir); rerr != nil || string(data) != "user-file" {
				t.Fatalf("regular file altered: %q err=%v", data, rerr)
			}
			if data, rerr := os.ReadFile(source); rerr != nil || string(data) != "alpha" {
				t.Fatalf("source not restored: %q err=%v", data, rerr)
			}
		})

		t.Run("symlink", func(t *testing.T) {
			root, outside, _, _, destDir, tx := setupEmptyLeafCase(t)
			if err := os.Rename(destDir, filepath.Join(root, "MovedLeaf")); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(outside, destDir); err != nil {
				t.Skipf("symlink unavailable: %v", err)
			}
			res, err := Undo(tx, DefaultFileSystem())
			if err != nil || !res.Success || !res.RecoveryComplete || !strings.Contains(res.Message, "directory cleanup warnings:") {
				t.Fatalf("unexpected Undo result: res=%+v err=%v", res, err)
			}
			if info, lerr := os.Lstat(destDir); lerr != nil || info.Mode()&os.ModeSymlink == 0 {
				t.Fatalf("symlink deleted: info=%v err=%v", info, lerr)
			}
		})

		t.Run("windows_junction", func(t *testing.T) {
			root, outside, _, _, destDir, tx := setupEmptyLeafCase(t)
			if err := os.Rename(destDir, filepath.Join(root, "MovedLeaf")); err != nil {
				t.Fatal(err)
			}
			createLibOrgTestJunction(t, destDir, outside)
			res, err := Undo(tx, DefaultFileSystem())
			if err != nil || !res.Success || !res.RecoveryComplete || !strings.Contains(res.Message, "directory cleanup warnings:") {
				t.Fatalf("unexpected Undo result: res=%+v err=%v", res, err)
			}
			if _, lerr := os.Lstat(destDir); lerr != nil {
				t.Fatalf("junction deleted: %v", lerr)
			}
		})

		t.Run("parent_symlink_traversal", func(t *testing.T) {
			root, outside, _, showDir, _, tx := setupEmptyLeafCase(t)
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
			res, err := Undo(tx, DefaultFileSystem())
			if err != nil || !res.Success || !res.RecoveryComplete || !strings.Contains(res.Message, "directory cleanup warnings:") {
				t.Fatalf("unexpected Undo result: res=%+v err=%v", res, err)
			}
			if info, serr := os.Stat(outsideSeason); serr != nil || !info.IsDir() {
				t.Fatalf("outside child deleted through parent symlink: info=%v err=%v", info, serr)
			}
		})

		t.Run("parent_windows_junction_traversal", func(t *testing.T) {
			root, outside, _, showDir, _, tx := setupEmptyLeafCase(t)
			outsideSeason := filepath.Join(outside, "Season 01")
			if err := os.MkdirAll(outsideSeason, 0755); err != nil {
				t.Fatal(err)
			}
			if err := os.Rename(showDir, filepath.Join(root, "MovedShow")); err != nil {
				t.Fatal(err)
			}
			createLibOrgTestJunction(t, showDir, outside)
			res, err := Undo(tx, DefaultFileSystem())
			if err != nil || !res.Success || !res.RecoveryComplete || !strings.Contains(res.Message, "directory cleanup warnings:") {
				t.Fatalf("unexpected Undo result: res=%+v err=%v", res, err)
			}
			if info, serr := os.Stat(outsideSeason); serr != nil || !info.IsDir() {
				t.Fatalf("outside child deleted through parent junction: info=%v err=%v", info, serr)
			}
		})

		t.Run("different_identity_directory", func(t *testing.T) {
			root, _, _, _, destDir, tx := setupEmptyLeafCase(t)
			if err := os.Rename(destDir, filepath.Join(root, "MovedLeaf")); err != nil {
				t.Fatal(err)
			}
			if err := os.Mkdir(destDir, 0755); err != nil {
				t.Fatal(err)
			}
			res, err := Undo(tx, DefaultFileSystem())
			if err != nil || !res.Success || !res.RecoveryComplete || !strings.Contains(res.Message, "directory cleanup warnings:") {
				t.Fatalf("unexpected Undo result: res=%+v err=%v", res, err)
			}
			if info, serr := os.Lstat(destDir); serr != nil || !info.IsDir() {
				t.Fatalf("replacement dir deleted: info=%v err=%v", info, serr)
			}
		})

		t.Run("missing_ownership_record", func(t *testing.T) {
			_, _, _, _, destDir, tx := setupEmptyLeafCase(t)
			tx.createdDirectoryRecords = nil
			res, err := Undo(tx, DefaultFileSystem())
			if err != nil || !res.Success || !res.RecoveryComplete || !strings.Contains(res.Message, "without recorded ownership") {
				t.Fatalf("unexpected Undo result: res=%+v err=%v", res, err)
			}
			if len(res.RemovedDirectories) != 0 {
				t.Fatalf("expected zero RemovedDirectories without ownership records, got %#v", res.RemovedDirectories)
			}
			if info, serr := os.Lstat(destDir); serr != nil || !info.IsDir() {
				t.Fatalf("unowned dir deleted: info=%v err=%v", info, serr)
			}
		})
	})

	t.Run("successful_undo_remove_permission_error_keeps_success_and_reports_warning", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "Downloads/A.mkv", "alpha")
		destDir := filepath.Join(root, "Show", "Season 01")
		target := filepath.Join(destDir, "A.mkv")
		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := Execute(&tx, DefaultFileSystem()); err != nil {
			t.Fatal(err)
		}
		fs := DefaultFileSystem()
		fs.Remove = func(path string) error {
			if pathKey(path) == pathKey(destDir) {
				return os.ErrPermission
			}
			return os.Remove(path)
		}
		res, undoErr := Undo(tx, fs)
		if undoErr != nil || !res.Success || !res.RecoveryComplete {
			t.Fatalf("expected successful non-locking Undo, got res=%+v err=%v", res, undoErr)
		}
		if len(res.RemovedDirectories) != 0 || !strings.Contains(res.Message, "directory cleanup warnings:") {
			t.Fatalf("expected warning and empty RemovedDirectories, got %+v", res)
		}
		if data, rerr := os.ReadFile(source); rerr != nil || string(data) != "alpha" {
			t.Fatalf("source not restored: %q err=%v", data, rerr)
		}
	})
}

func TestPR66UndoOwnershipBoundaryAndRemovedDirectories(t *testing.T) {
	t.Run("preexisting_empty_show_survives_undo_while_created_season_removed", func(t *testing.T) {
		root := t.TempDir()
		preexistingShow := filepath.Join(root, "Show")
		if err := os.Mkdir(preexistingShow, 0755); err != nil {
			t.Fatal(err)
		}
		source := fixture(t, root, "Episode.mkv", "episode")
		seasonDir := filepath.Join(preexistingShow, "Season 01")
		target := filepath.Join(seasonDir, "Episode.mkv")

		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		if execRes, execErr := Execute(&tx, DefaultFileSystem()); execErr != nil || !execRes.Success {
			t.Fatalf("execute failed: res=%+v err=%v", execRes, execErr)
		}
		if len(tx.CreatedDirectories) != 1 || pathKey(tx.CreatedDirectories[0]) != pathKey(seasonDir) {
			t.Fatalf("expected only Season 01 created, got %#v", tx.CreatedDirectories)
		}

		undoRes, undoErr := Undo(tx, DefaultFileSystem())
		if undoErr != nil || !undoRes.Success || !undoRes.RecoveryComplete {
			t.Fatalf("undo failed: res=%+v err=%v", undoRes, undoErr)
		}
		if undoRes.Message != "Organization was undone successfully." {
			t.Fatalf("unexpected undo message: %q", undoRes.Message)
		}
		if len(undoRes.RemovedDirectories) != 1 || pathKey(undoRes.RemovedDirectories[0]) != pathKey(seasonDir) {
			t.Fatalf("expected only Season 01 in RemovedDirectories, got %#v", undoRes.RemovedDirectories)
		}
		if _, statErr := os.Lstat(seasonDir); !os.IsNotExist(statErr) {
			t.Fatalf("created Season 01 was not removed: %v", statErr)
		}
		if info, statErr := os.Lstat(preexistingShow); statErr != nil || !info.IsDir() {
			t.Fatalf("pre-existing empty Show directory was deleted: info=%v err=%v", info, statErr)
		}
		if data, readErr := os.ReadFile(source); readErr != nil || string(data) != "episode" {
			t.Fatalf("source not restored: %q err=%v", data, readErr)
		}
	})

	t.Run("normal_multi_season_undo_reports_all_removed_owned_directories", func(t *testing.T) {
		root := t.TempDir()
		s1 := fixture(t, root, "Downloads/S1E01.mkv", "s1")
		s2 := fixture(t, root, "Downloads/S2E01.mkv", "s2")
		t1 := filepath.Join(root, "Show", "Season 01", "S1E01.mkv")
		t2 := filepath.Join(root, "Show", "Season 02", "S2E01.mkv")

		tx, err := Prepare(root, []Candidate{
			{SourcePath: s1, TargetPath: t1},
			{SourcePath: s2, TargetPath: t2},
		})
		if err != nil {
			t.Fatal(err)
		}
		if execRes, execErr := Execute(&tx, DefaultFileSystem()); execErr != nil || !execRes.Success {
			t.Fatalf("execute failed: res=%+v err=%v", execRes, execErr)
		}

		undoRes, undoErr := Undo(tx, DefaultFileSystem())
		if undoErr != nil || !undoRes.Success || !undoRes.RecoveryComplete {
			t.Fatalf("undo failed: res=%+v err=%v", undoRes, undoErr)
		}
		removedSet := map[string]bool{}
		for _, p := range undoRes.RemovedDirectories {
			removedSet[pathKey(p)] = true
		}
		want := []string{
			filepath.Join(root, "Show"),
			filepath.Join(root, "Show", "Season 01"),
			filepath.Join(root, "Show", "Season 02"),
		}
		if len(undoRes.RemovedDirectories) != len(want) {
			t.Fatalf("RemovedDirectories = %#v, want 3 owned directories", undoRes.RemovedDirectories)
		}
		for _, w := range want {
			if !removedSet[pathKey(w)] {
				t.Fatalf("missing %q in RemovedDirectories: %#v", w, undoRes.RemovedDirectories)
			}
		}
		if _, statErr := os.Lstat(filepath.Join(root, "Show")); !os.IsNotExist(statErr) {
			t.Fatalf("expected Show removed, err=%v", statErr)
		}
	})

	t.Run("replaced_real_target_directory_survives_undo", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "Downloads/A.mkv", "alpha")
		seasonDir := filepath.Join(root, "Show", "Season 01")
		target := filepath.Join(seasonDir, "A.mkv")

		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		if execRes, execErr := Execute(&tx, DefaultFileSystem()); execErr != nil || !execRes.Success {
			t.Fatalf("execute failed: res=%+v err=%v", execRes, execErr)
		}

		// Replace the real target folder with a different-identity directory holding the organized file.
		movedAside := filepath.Join(root, "MovedSeason01")
		if err := os.Rename(seasonDir, movedAside); err != nil {
			t.Fatal(err)
		}
		if err := os.Mkdir(seasonDir, 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.Rename(filepath.Join(movedAside, "A.mkv"), target); err != nil {
			t.Fatal(err)
		}

		undoRes, undoErr := Undo(tx, DefaultFileSystem())
		if undoErr != nil || !undoRes.Success || !undoRes.RecoveryComplete {
			t.Fatalf("undo failed: res=%+v err=%v", undoRes, undoErr)
		}
		if len(undoRes.RemovedDirectories) != 0 {
			t.Fatalf("expected zero RemovedDirectories when target dir was replaced, got %#v", undoRes.RemovedDirectories)
		}
		if !strings.Contains(undoRes.Message, "directory cleanup warnings:") || !strings.Contains(undoRes.Message, "skip replaced directory") {
			t.Fatalf("expected non-locking replaced-directory warning, got %q", undoRes.Message)
		}
		if info, statErr := os.Lstat(seasonDir); statErr != nil || !info.IsDir() {
			t.Fatalf("replaced real target directory was deleted: info=%v err=%v", info, statErr)
		}
		if data, readErr := os.ReadFile(source); readErr != nil || string(data) != "alpha" {
			t.Fatalf("source not restored: %q err=%v", data, readErr)
		}
	})

	t.Run("missing_ownership_records_prevent_deleting_real_target_directory", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "Downloads/A.mkv", "alpha")
		seasonDir := filepath.Join(root, "Show", "Season 01")
		target := filepath.Join(seasonDir, "A.mkv")

		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		if execRes, execErr := Execute(&tx, DefaultFileSystem()); execErr != nil || !execRes.Success {
			t.Fatalf("execute failed: res=%+v err=%v", execRes, execErr)
		}
		tx.createdDirectoryRecords = nil

		undoRes, undoErr := Undo(tx, DefaultFileSystem())
		if undoErr != nil || !undoRes.Success || !undoRes.RecoveryComplete {
			t.Fatalf("undo failed: res=%+v err=%v", undoRes, undoErr)
		}
		if len(undoRes.RemovedDirectories) != 0 || !strings.Contains(undoRes.Message, "without recorded ownership") {
			t.Fatalf("expected fail-closed missing-ownership warning and zero removals, got %+v", undoRes)
		}
		if info, statErr := os.Lstat(seasonDir); statErr != nil || !info.IsDir() {
			t.Fatalf("real target directory deleted despite missing ownership records: info=%v err=%v", info, statErr)
		}
		if data, readErr := os.ReadFile(source); readErr != nil || string(data) != "alpha" {
			t.Fatalf("source not restored: %q err=%v", data, readErr)
		}
	})

	t.Run("failed_undo_recreate_ancestor_permission_error_locks_recovery", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "Downloads/Sub/Nested/A.mkv", "alpha")
		target := filepath.Join(root, "Show", "A.mkv")
		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := Execute(&tx, DefaultFileSystem()); err != nil {
			t.Fatal(err)
		}
		downloadsDir := filepath.Join(root, "Downloads")
		if err := os.Mkdir(downloadsDir, 0755); err != nil {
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
				return errors.New("injected recreate nested failure")
			}
			return realMkdir(path, perm)
		}
		fs.Lstat = func(path string) (os.FileInfo, error) {
			if mkdirFailed && pathKey(path) == pathKey(downloadsDir) {
				return nil, os.ErrPermission
			}
			return realLstat(path)
		}
		res, undoErr := Undo(tx, fs)
		if undoErr == nil || res.Success || res.RecoveryComplete || len(res.RecreatedDirectories) != 1 {
			t.Fatalf("expected incomplete recovery on ancestor permission error, got res=%+v err=%v", res, undoErr)
		}
		if !strings.Contains(res.Message, "incomplete") || !strings.Contains(res.Message, "inspect parent directory") {
			t.Fatalf("expected ancestor inspection warning in message, got %q", res.Message)
		}
	})
}

type undoMultiUnwrapTestError struct {
	errs []error
}

func (e undoMultiUnwrapTestError) Error() string {
	parts := make([]string, 0, len(e.errs))
	for _, item := range e.errs {
		if item != nil {
			parts = append(parts, item.Error())
		}
	}
	return strings.Join(parts, "\n")
}

func (e undoMultiUnwrapTestError) Unwrap() []error {
	return e.errs
}

func TestUndoSanitizesPathsAndPreservesFailureReasons(t *testing.T) {
	cases := []struct {
		name      string
		err       error
		wantTerms []string
		banTerms  []string
	}{
		{
			name: "windows_drive_link_error",
			err: fmt.Errorf("undo rename: %w", &os.LinkError{
				Op:  "rename",
				Old: `C:\Users\Alice\Show\Season 01\A.mkv`,
				New: `C:\Users\Alice\Show\.aniloom-transaction-deadbeef-0-0.tmp`,
				Err: errors.New("file is open in another program"),
			}),
			wantTerms: []string{"A.mkv", "file is open in another program", "restored"},
			banTerms:  []string{`C:\Users\Alice`, ".aniloom-transaction-"},
		},
		{
			name: "unc_and_posix_wrapped",
			err: fmt.Errorf(
				`cannot touch /mnt/anime/Show/.aniloom-transaction-abcd-1-0.tmp: %w`,
				&os.PathError{Op: "lstat", Path: `\\NAS-01\Media\Show\B.mkv`, Err: os.ErrPermission},
			),
			wantTerms: []string{"B.mkv", os.ErrPermission.Error(), "temporary staging file", "restored"},
			banTerms:  []string{`\\NAS-01`, "/mnt/anime", ".aniloom-transaction-"},
		},
		{
			name: "undo_multi_unwrap_with_parens",
			err: undoMultiUnwrapTestError{errs: []error{
				errors.New(`blocked (C:\Users\Alice\Show (2024)\B.mkv). Read/write error`),
				&os.PathError{Op: "rename", Path: `/home/alice/My Anime/A.mkv`, Err: os.ErrPermission},
			}},
			wantTerms: []string{
				"blocked (B.mkv). Read/write error",
				"A.mkv: " + os.ErrPermission.Error(),
				"restored",
			},
			banTerms: []string{`C:\Users\Alice`, `Show (2024)`, `/home/alice`, `/My Anime/`, ".aniloom-transaction-"},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			first := fixture(t, root, "Downloads/A.mkv", "a")
			second := fixture(t, root, "Downloads/B.mkv", "b")
			tx, err := Prepare(root, []Candidate{
				{SourcePath: first, TargetPath: filepath.Join(root, "Show", "Season 01", "A.mkv")},
				{SourcePath: second, TargetPath: filepath.Join(root, "Show", "Season 02", "B.mkv")},
			})
			if err != nil {
				t.Fatal(err)
			}
			if execRes, execErr := Execute(&tx, DefaultFileSystem()); execErr != nil || !execRes.Success {
				t.Fatalf("execute=%+v err=%v", execRes, execErr)
			}
			fs := DefaultFileSystem()
			realRename := fs.Rename
			calls := 0
			fs.Rename = func(oldPath, newPath string) error {
				calls++
				if calls == 4 {
					return tc.err
				}
				return realRename(oldPath, newPath)
			}
			res, undoErr := Undo(tx, fs)
			if undoErr == nil || res.Success || !res.RecoveryComplete {
				t.Fatalf("unexpected undo res=%+v err=%v", res, undoErr)
			}
			for _, want := range tc.wantTerms {
				if !strings.Contains(res.Message, want) {
					t.Fatalf("undo message %q missing %q", res.Message, want)
				}
			}
			for _, ban := range tc.banTerms {
				if strings.Contains(res.Message, ban) {
					t.Fatalf("undo message %q leaked %q", res.Message, ban)
				}
			}
			if strings.Contains(res.Message, root) {
				t.Fatalf("undo message %q leaked root %q", res.Message, root)
			}
		})
	}
}
func TestUndoSanitizesDirectoryCleanupWarnings(t *testing.T) {
	t.Run("undo_success_sanitizes_cleanup_warnings", func(t *testing.T) {
		root := t.TempDir()
		source := fixture(t, root, "Downloads/A.mkv", "a")
		target := filepath.Join(root, "Show", "Season 01", "A.mkv")
		tx, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: target}})
		if err != nil {
			t.Fatal(err)
		}
		if execRes, execErr := Execute(&tx, DefaultFileSystem()); execErr != nil || !execRes.Success {
			t.Fatalf("execute=%+v err=%v", execRes, execErr)
		}
		fs := DefaultFileSystem()
		fs.Remove = func(path string) error {
			return &os.PathError{Op: "remove", Path: path, Err: errors.New("cleanup permission denied")}
		}
		res, undoErr := Undo(tx, fs)
		if undoErr != nil || !res.Success || !res.RecoveryComplete {
			t.Fatalf("expected successful Undo with warning, got res=%+v err=%v", res, undoErr)
		}
		for _, want := range []string{"Organization was undone successfully.", "directory cleanup warnings:", "Season 01", "cleanup permission denied"} {
			if !strings.Contains(res.Message, want) {
				t.Fatalf("undo message %q missing %q", res.Message, want)
			}
		}
		if strings.Contains(res.Message, root) || strings.Contains(res.Message, ".aniloom-transaction-") {
			t.Fatalf("undo message %q leaked internal path", res.Message)
		}
	})

	t.Run("undo_failure_sanitizes_cleanup_warnings", func(t *testing.T) {
		root := t.TempDir()
		first := fixture(t, root, "Downloads/A.mkv", "a")
		second := fixture(t, root, "Downloads/B.mkv", "b")
		tx, err := Prepare(root, []Candidate{
			{SourcePath: first, TargetPath: filepath.Join(root, "Show", "Season 01", "A.mkv")},
			{SourcePath: second, TargetPath: filepath.Join(root, "Show", "Season 02", "B.mkv")},
		})
		if err != nil {
			t.Fatal(err)
		}
		if execRes, execErr := Execute(&tx, DefaultFileSystem()); execErr != nil || !execRes.Success {
			t.Fatalf("execute=%+v err=%v", execRes, execErr)
		}
		fs := DefaultFileSystem()
		realRename := fs.Rename
		calls := 0
		fs.Rename = func(oldPath, newPath string) error {
			calls++
			if calls == 4 {
				return &os.LinkError{Op: "rename", Old: oldPath, New: newPath, Err: errors.New("undo finalization blocked")}
			}
			return realRename(oldPath, newPath)
		}
		fs.Remove = func(path string) error {
			return &os.PathError{Op: "remove", Path: path, Err: errors.New("recreated dir cleanup denied")}
		}
		res, undoErr := Undo(tx, fs)
		if undoErr == nil || res.Success || res.RecoveryComplete {
			t.Fatalf("expected failed Undo with incomplete dir cleanup recovery and warning, got res=%+v err=%v", res, undoErr)
		}
		for _, want := range []string{"recreated directory cleanup was incomplete", "directory cleanup warnings:", "Downloads", "recreated dir cleanup denied", "undo finalization blocked", "B.mkv"} {
			if !strings.Contains(res.Message, want) {
				t.Fatalf("undo message %q missing %q", res.Message, want)
			}
		}
		if strings.Contains(res.Message, root) || strings.Contains(res.Message, ".aniloom-transaction-") {
			t.Fatalf("undo message %q leaked internal path", res.Message)
		}
	})
}
