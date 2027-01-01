package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"rensaku/internal/folderwatch"
	"rensaku/internal/libraryorganization"
)

func TestExecuteAndUndoLibraryOrganization(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(root, "Downloads", "Episode.mkv")
	target := filepath.Join(root, "Show", "Season 01", "Episode.mkv")
	if err := os.MkdirAll(filepath.Dir(source), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, []byte("episode"), 0600); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	response, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{Root: root, Candidates: []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target, Kind: "video"}}})
	if err != nil || !response.Result.Success || !response.CanUndo {
		t.Fatalf("response=%+v err=%v", response, err)
	}
	if data, err := os.ReadFile(target); err != nil || string(data) != "episode" {
		t.Fatalf("target=%q err=%v", data, err)
	}
	undo, err := app.UndoLibraryOrganization()
	if err != nil || !undo.Result.Success || undo.CanUndo {
		t.Fatalf("undo=%+v err=%v", undo, err)
	}
	if data, err := os.ReadFile(source); err != nil || string(data) != "episode" {
		t.Fatalf("source=%q err=%v", data, err)
	}
}

func TestExecuteLibraryOrganizationRequiresExecutablePlan(t *testing.T) {
	app := NewApp("test")
	if _, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{Root: t.TempDir()}); err == nil {
		t.Fatal("empty plan accepted")
	}
}

func TestExecuteLibraryOrganizationRequiresPreviousUndoResolution(t *testing.T) {
	root := t.TempDir()
	first := filepath.Join(root, "A")
	target := filepath.Join(root, "B")
	if err := os.WriteFile(first, []byte("a"), 0600); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	request := ExecuteLibraryOrganizationRequest{Root: root, Candidates: []OrganizationPlanCandidate{{SourcePath: first, TargetPath: target}}}
	if _, err := app.ExecuteLibraryOrganization(request); err != nil {
		t.Fatal(err)
	}
	if _, err := app.ExecuteLibraryOrganization(request); err == nil {
		t.Fatal("second transaction accepted")
	}
}

func TestClearLibraryOrganizationUndoPreservesUnresolvedRecovery(t *testing.T) {
	app := NewApp("test")
	transaction := &libraryorganization.Transaction{ID: "unresolved"}
	app.organizationTransaction = transaction
	app.organizationRecoveryUnresolved = true
	app.ClearLibraryOrganizationUndo()
	if app.organizationTransaction != transaction {
		t.Fatal("unresolved recovery transaction was cleared")
	}
}

func TestGetLibraryOrganizationUndoState(t *testing.T) {
	app := NewApp("test")
	if state := app.GetLibraryOrganizationUndoState(); state.Available || state.RecoveryUnresolved || state.TransactionID != "" {
		t.Fatalf("empty state = %+v", state)
	}
	app.organizationTransaction = &libraryorganization.Transaction{ID: "completed"}
	if state := app.GetLibraryOrganizationUndoState(); !state.Available || state.RecoveryUnresolved || state.TransactionID != "completed" {
		t.Fatalf("available state = %+v", state)
	}
	app.organizationRecoveryUnresolved = true
	if state := app.GetLibraryOrganizationUndoState(); state.Available || !state.RecoveryUnresolved || state.TransactionID != "completed" {
		t.Fatalf("unresolved state = %+v", state)
	}
}

func TestExecuteAndUndoCleansAndRecreatesSourceDirectory(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(root, "Downloads", "Episode.mkv")
	target := filepath.Join(root, "Show", "Episode.mkv")
	if err := os.MkdirAll(filepath.Dir(source), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, []byte("episode"), 0600); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	response, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{Root: root, Candidates: []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target, Kind: "video"}}})
	if err != nil || !response.Result.Success {
		t.Fatalf("response=%+v err=%v", response, err)
	}
	if _, err := os.Stat(filepath.Dir(source)); !os.IsNotExist(err) {
		t.Fatalf("empty source remains: %v", err)
	}
	undo, err := app.UndoLibraryOrganization()
	if err != nil || !undo.Result.Success {
		t.Fatalf("undo=%+v err=%v", undo, err)
	}
	if data, err := os.ReadFile(source); err != nil || string(data) != "episode" {
		t.Fatalf("source=%q err=%v", data, err)
	}
}

func TestExecuteLibraryOrganizationPreMutationFailureDoesNotLockRecovery(t *testing.T) {
	root := t.TempDir()
	missing := filepath.Join(root, "Downloads", "Missing.mkv")
	target := filepath.Join(root, "Show", "Season 01", "Missing.mkv")
	app := NewApp("test")
	if _, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{
		Root:       root,
		Candidates: []OrganizationPlanCandidate{{SourcePath: missing, TargetPath: target, Kind: "video"}},
	}); err == nil {
		t.Fatal("expected missing source error")
	}
	if state := app.GetLibraryOrganizationUndoState(); state.Available || state.RecoveryUnresolved || state.TransactionID != "" {
		t.Fatalf("unexpected recovery state after pre-mutation failure: %+v", state)
	}

	validSource := filepath.Join(root, "Downloads", "Valid.mkv")
	validTarget := filepath.Join(root, "Show", "Season 01", "Valid.mkv")
	if err := os.MkdirAll(filepath.Dir(validSource), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(validSource, []byte("ok"), 0600); err != nil {
		t.Fatal(err)
	}
	resp, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{
		Root:       root,
		Candidates: []OrganizationPlanCandidate{{SourcePath: validSource, TargetPath: validTarget, Kind: "video"}},
	})
	if err != nil || !resp.Result.Success || !resp.CanUndo {
		t.Fatalf("subsequent organization failed: resp=%+v err=%v", resp, err)
	}
}

func TestUndoLibraryOrganizationOccupiedDestinationRemainsRetryable(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(root, "Downloads", "Episode.mkv")
	target := filepath.Join(root, "Show", "Season 01", "Episode.mkv")
	if err := os.MkdirAll(filepath.Dir(source), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, []byte("episode"), 0600); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	execResp, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{
		Root:       root,
		Candidates: []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target, Kind: "video"}},
	})
	if err != nil || !execResp.Result.Success || !execResp.CanUndo {
		t.Fatalf("execute=%+v err=%v", execResp, err)
	}

	if err := os.MkdirAll(filepath.Dir(source), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, []byte("intruder"), 0600); err != nil {
		t.Fatal(err)
	}
	undoResp, err := app.UndoLibraryOrganization()
	if err != nil {
		t.Fatalf("unexpected RPC error: %v", err)
	}
	if undoResp.Result.Success || !undoResp.Result.RecoveryComplete || !undoResp.CanUndo {
		t.Fatalf("expected retryable undo failure, got %+v", undoResp)
	}
	if !strings.Contains(strings.ToLower(undoResp.Result.Message), "target already exists") {
		t.Fatalf("expected real conflict message, got %q", undoResp.Result.Message)
	}
	if state := app.GetLibraryOrganizationUndoState(); !state.Available || state.RecoveryUnresolved {
		t.Fatalf("undo state should stay available and unlocked: %+v", state)
	}
	if data, readErr := os.ReadFile(source); readErr != nil || string(data) != "intruder" {
		t.Fatalf("intruder changed: %q, %v", data, readErr)
	}
	if data, readErr := os.ReadFile(target); readErr != nil || string(data) != "episode" {
		t.Fatalf("organized file changed: %q, %v", data, readErr)
	}

	if err := os.Remove(source); err != nil {
		t.Fatal(err)
	}
	retryResp, err := app.UndoLibraryOrganization()
	if err != nil || !retryResp.Result.Success || retryResp.CanUndo {
		t.Fatalf("retry undo failed: resp=%+v err=%v", retryResp, err)
	}
	if data, readErr := os.ReadFile(source); readErr != nil || string(data) != "episode" {
		t.Fatalf("original file not restored on retry: %q, %v", data, readErr)
	}
}

func TestExecuteLibraryOrganizationDirectoryCreationFailureDoesNotLockRecovery(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(root, "Episode.mkv")
	if err := os.WriteFile(source, []byte("episode"), 0600); err != nil {
		t.Fatal(err)
	}
	blockingFile := filepath.Join(root, "Show")
	if err := os.WriteFile(blockingFile, []byte("not-a-dir"), 0600); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(blockingFile, "Season 01", "Episode.mkv")
	app := NewApp("test")
	resp, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{
		Root:       root,
		Candidates: []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target, Kind: "video"}},
	})
	if err == nil {
		if resp.Result.Success || !resp.Result.RollbackComplete || strings.TrimSpace(resp.Result.Message) == "" {
			t.Fatalf("expected safe recoverable failure result, got %+v", resp)
		}
	}
	if state := app.GetLibraryOrganizationUndoState(); state.Available || state.RecoveryUnresolved {
		t.Fatalf("directory creation failure must not lock recovery: %+v", state)
	}
	if data, readErr := os.ReadFile(source); readErr != nil || string(data) != "episode" {
		t.Fatalf("source changed: %q, %v", data, readErr)
	}
}

func TestExecuteLibraryOrganizationUnresolvedRecoveryBlocksNextOperation(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(root, "A.mkv")
	target := filepath.Join(root, "B.mkv")
	if err := os.WriteFile(source, []byte("a"), 0600); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	app.organizationTransaction = &libraryorganization.Transaction{ID: "unresolved"}
	app.organizationRecoveryUnresolved = true
	_, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{
		Root:       root,
		Candidates: []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target, Kind: "video"}},
	})
	if err == nil || !strings.Contains(err.Error(), "unresolved recovery artifacts") {
		t.Fatalf("expected unresolved recovery lockout error, got %v", err)
	}
	if state := app.GetLibraryOrganizationUndoState(); state.Available || !state.RecoveryUnresolved {
		t.Fatalf("unresolved recovery state changed: %+v", state)
	}
}

func TestUndoLibraryOrganizationRefusesUnresolvedRecovery(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(root, "Downloads", "Episode.mkv")
	target := filepath.Join(root, "Show", "Episode.mkv")
	if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(target, []byte("episode"), 0600); err != nil {
		t.Fatal(err)
	}
	tx := &libraryorganization.Transaction{
		ID:   "unresolved-tx",
		Root: root,
		Operations: []libraryorganization.Operation{{
			SourcePath: source,
			TargetPath: target,
			Kind:       "video",
			State:      libraryorganization.OperationRollbackFailed,
		}},
		Executed: true,
	}
	app := NewApp("test")
	app.organizationTransaction = tx
	app.organizationRecoveryUnresolved = true

	resp, err := app.UndoLibraryOrganization()
	if err == nil || !strings.Contains(err.Error(), "unresolved recovery artifacts") {
		t.Fatalf("expected unresolved recovery lockout error, got resp=%+v err=%v", resp, err)
	}
	if resp.Result.Success || resp.CanUndo {
		t.Fatalf("expected failed non-undoable response, got %+v", resp)
	}
	state := app.GetLibraryOrganizationUndoState()
	if !state.RecoveryUnresolved || state.Available || state.TransactionID != "unresolved-tx" {
		t.Fatalf("unexpected undo state after refused Undo: %+v", state)
	}
	if app.organizationTransaction != tx || len(tx.Operations) != 1 || tx.Operations[0].State != libraryorganization.OperationRollbackFailed {
		t.Fatalf("transaction state mutated: %+v", app.organizationTransaction)
	}
	if data, readErr := os.ReadFile(target); readErr != nil || string(data) != "episode" {
		t.Fatalf("target file changed: %q, %v", data, readErr)
	}
	if _, statErr := os.Stat(source); !os.IsNotExist(statErr) {
		t.Fatalf("source path should remain absent: %v", statErr)
	}
	if _, statErr := os.Stat(filepath.Dir(source)); !os.IsNotExist(statErr) {
		t.Fatalf("removed source directory should not be recreated: %v", statErr)
	}
}

func TestLibraryOrganizationUndoRootLifecycle(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(root, "Downloads", "Episode.mkv")
	target := filepath.Join(root, "Show", "Season 01", "Episode.mkv")
	if err := os.MkdirAll(filepath.Dir(source), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, []byte("episode"), 0600); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	if state := app.GetLibraryOrganizationUndoState(); state.Root != "" || state.Available || state.RecoveryUnresolved {
		t.Fatalf("expected empty undo state, got %+v", state)
	}

	execResp, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{
		Root:       root,
		Candidates: []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target, Kind: "video"}},
	})
	if err != nil || !execResp.Result.Success || !execResp.CanUndo {
		t.Fatalf("execute failed: resp=%+v err=%v", execResp, err)
	}
	if !sameCleanPath(execResp.Root, root) {
		t.Fatalf("execute root = %q, want %q", execResp.Root, root)
	}
	state := app.GetLibraryOrganizationUndoState()
	if !state.Available || state.RecoveryUnresolved || !sameCleanPath(state.Root, execResp.Root) {
		t.Fatalf("unexpected undo state after execute: %+v", state)
	}

	// Retryable Undo failure still returns canonical root and preserves undo state.
	if err := os.MkdirAll(filepath.Dir(source), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, []byte("intruder"), 0600); err != nil {
		t.Fatal(err)
	}
	failedUndo, err := app.UndoLibraryOrganization()
	if err != nil || failedUndo.Result.Success || !failedUndo.CanUndo || !sameCleanPath(failedUndo.Root, execResp.Root) {
		t.Fatalf("expected retryable undo with root, got resp=%+v err=%v", failedUndo, err)
	}
	if err := os.Remove(source); err != nil {
		t.Fatal(err)
	}

	undoResp, err := app.UndoLibraryOrganization()
	if err != nil || !undoResp.Result.Success || undoResp.CanUndo || !sameCleanPath(undoResp.Root, execResp.Root) {
		t.Fatalf("undo failed: resp=%+v err=%v", undoResp, err)
	}
	if state := app.GetLibraryOrganizationUndoState(); state.Available || state.RecoveryUnresolved || state.TransactionID != "" || state.Root != "" {
		t.Fatalf("undo state should clear after successful undo: %+v", state)
	}

	// Resolved Clear clears Root; unresolved Clear preserves Root and lockout.
	execResp2, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{
		Root:       root,
		Candidates: []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target, Kind: "video"}},
	})
	if err != nil || !execResp2.Result.Success {
		t.Fatalf("second execute failed: resp=%+v err=%v", execResp2, err)
	}
	app.ClearLibraryOrganizationUndo()
	if state := app.GetLibraryOrganizationUndoState(); state.Available || state.RecoveryUnresolved || state.TransactionID != "" || state.Root != "" {
		t.Fatalf("resolved clear should clear root: %+v", state)
	}

	app.organizationTransaction = &libraryorganization.Transaction{ID: "unresolved-root-tx", Root: root}
	app.organizationRecoveryUnresolved = true
	app.ClearLibraryOrganizationUndo()
	unresolvedState := app.GetLibraryOrganizationUndoState()
	if unresolvedState.Available || !unresolvedState.RecoveryUnresolved || unresolvedState.TransactionID != "unresolved-root-tx" || !sameCleanPath(unresolvedState.Root, root) {
		t.Fatalf("unresolved clear must preserve root and lockout: %+v", unresolvedState)
	}
	if _, err := app.UndoLibraryOrganization(); err == nil || !strings.Contains(err.Error(), "unresolved recovery artifacts") {
		t.Fatalf("unresolved undo should remain blocked: %v", err)
	}
	if after := app.GetLibraryOrganizationUndoState(); !after.RecoveryUnresolved || !sameCleanPath(after.Root, root) {
		t.Fatalf("unresolved state mutated: %+v", after)
	}
}

func TestPR65OrganizationWatcherLifecycle(t *testing.T) {
	watcherFolderOf := func(app *App) string {
		app.watcherMu.Lock()
		defer app.watcherMu.Unlock()
		if app.watcher == nil {
			return ""
		}
		return app.watcher.Folder()
	}

	t.Run("execute_and_undo_stop_affected_watcher_and_restore_root", func(t *testing.T) {
		root := t.TempDir()
		source := filepath.Join(root, "Downloads", "Episode.mkv")
		destDir := filepath.Join(root, "Show", "Season 01")
		target := filepath.Join(destDir, "Episode.mkv")
		if err := os.MkdirAll(filepath.Dir(source), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(source, []byte("episode"), 0600); err != nil {
			t.Fatal(err)
		}

		app := NewApp("test")
		app.watcher = folderwatch.New(50*time.Millisecond, nil)
		t.Cleanup(func() { app.stopFolderWatcher() })
		if err := app.startFolderWatcher(root); err != nil {
			t.Fatal(err)
		}

		execResp, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{
			Root:       root,
			Candidates: []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target, Kind: "video"}},
		})
		if err != nil || !execResp.Result.Success || execResp.WatcherWarning != "" {
			t.Fatalf("execute failed: resp=%+v err=%v", execResp, err)
		}
		if !sameCleanPath(watcherFolderOf(app), root) {
			t.Fatalf("expected root watcher restored after Execute, got %q", watcherFolderOf(app))
		}

		// Watch the organized destination folder itself before Undo; Undo must stop it before removing it.
		if err := app.startFolderWatcher(destDir); err != nil {
			t.Fatal(err)
		}
		undoResp, err := app.UndoLibraryOrganization()
		if err != nil || !undoResp.Result.Success || undoResp.WatcherWarning != "" {
			t.Fatalf("undo failed: resp=%+v err=%v", undoResp, err)
		}
		if watcherFolderOf(app) != "" {
			t.Fatalf("expected removed destination watcher stopped, got %q", watcherFolderOf(app))
		}
		if _, err := os.Stat(filepath.Join(root, "Show")); !os.IsNotExist(err) {
			t.Fatalf("expected Show removed cleanly after stopping watcher, err=%v", err)
		}
		if data, err := os.ReadFile(source); err != nil || string(data) != "episode" {
			t.Fatalf("source not restored: %q err=%v", data, err)
		}
	})

	t.Run("unrelated_watcher_preserved_across_execute_and_undo", func(t *testing.T) {
		root := t.TempDir()
		otherDir := t.TempDir()
		source := filepath.Join(root, "Downloads", "Episode.mkv")
		target := filepath.Join(root, "Show", "Season 01", "Episode.mkv")
		if err := os.MkdirAll(filepath.Dir(source), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(source, []byte("episode"), 0600); err != nil {
			t.Fatal(err)
		}

		app := NewApp("test")
		app.watcher = folderwatch.New(50*time.Millisecond, nil)
		t.Cleanup(func() { app.stopFolderWatcher() })
		if err := app.startFolderWatcher(otherDir); err != nil {
			t.Fatal(err)
		}

		execResp, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{
			Root:       root,
			Candidates: []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target, Kind: "video"}},
		})
		if err != nil || !execResp.Result.Success || execResp.WatcherWarning != "" {
			t.Fatalf("execute failed: resp=%+v err=%v", execResp, err)
		}
		if !sameCleanPath(watcherFolderOf(app), otherDir) {
			t.Fatalf("unrelated watcher altered after Execute: got %q want %q", watcherFolderOf(app), otherDir)
		}

		undoResp, err := app.UndoLibraryOrganization()
		if err != nil || !undoResp.Result.Success || undoResp.WatcherWarning != "" {
			t.Fatalf("undo failed: resp=%+v err=%v", undoResp, err)
		}
		if !sameCleanPath(watcherFolderOf(app), otherDir) {
			t.Fatalf("unrelated watcher altered after Undo: got %q want %q", watcherFolderOf(app), otherDir)
		}
	})

	t.Run("restore_stops_stale_watcher_when_root_removed_or_unsafe", func(t *testing.T) {
		root := t.TempDir()
		watchedDir := filepath.Join(root, "Sub")
		if err := os.Mkdir(watchedDir, 0755); err != nil {
			t.Fatal(err)
		}
		app := NewApp("test")
		app.watcher = folderwatch.New(50*time.Millisecond, nil)
		t.Cleanup(func() { app.stopFolderWatcher() })
		if err := app.startFolderWatcher(watchedDir); err != nil {
			t.Fatal(err)
		}
		if err := os.Remove(watchedDir); err != nil {
			t.Fatal(err)
		}
		app.restoreOrganizationWatchers(organizationWatcherState{operationalRoot: watchedDir, operationalActive: true}, root)
		if watcherFolderOf(app) != "" {
			t.Fatalf("expected stale watcher stopped when root removed, got %q", watcherFolderOf(app))
		}

		outside := t.TempDir()
		unsafeDir := filepath.Join(root, "UnsafeSub")
		if err := os.Mkdir(unsafeDir, 0755); err != nil {
			t.Fatal(err)
		}
		if err := app.startFolderWatcher(unsafeDir); err != nil {
			t.Fatal(err)
		}
		if err := os.Rename(unsafeDir, filepath.Join(root, "MovedUnsafe")); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(outside, unsafeDir); err != nil {
			t.Skipf("symlink unavailable: %v", err)
		}
		warning := app.restoreOrganizationWatchers(organizationWatcherState{operationalRoot: unsafeDir, operationalActive: true}, root)
		if watcherFolderOf(app) != "" || !strings.Contains(warning, "symbolic link") {
			t.Fatalf("expected stale unsafe watcher stopped with warning, got folder=%q warning=%q", watcherFolderOf(app), warning)
		}
	})
}

func TestPR66PreviewWatcherScopingAndOperationalErrors(t *testing.T) {
	libraryWatcherFolderOf := func(app *App) string {
		app.watcherMu.Lock()
		defer app.watcherMu.Unlock()
		if app.libraryWatcher == nil {
			return ""
		}
		return app.libraryWatcher.Folder()
	}
	libraryWatchedFoldersOf := func(app *App) []string {
		app.watcherMu.Lock()
		defer app.watcherMu.Unlock()
		if app.libraryWatcher == nil {
			return nil
		}
		return app.libraryWatcher.WatchedFolders()
	}
	operationalWatcherFolderOf := func(app *App) string {
		app.watcherMu.Lock()
		defer app.watcherMu.Unlock()
		if app.watcher == nil {
			return ""
		}
		return app.watcher.Folder()
	}
	hasWatchedFolder := func(folders []string, want string) bool {
		for _, folder := range folders {
			if sameCleanPath(folder, want) {
				return true
			}
		}
		return false
	}

	t.Run("unrelated_library_watcher_preserved_across_execute_and_undo", func(t *testing.T) {
		root := t.TempDir()
		otherRoot := t.TempDir()
		source := filepath.Join(root, "Downloads", "Episode.mkv")
		target := filepath.Join(root, "Show", "Season 01", "Episode.mkv")
		if err := os.MkdirAll(filepath.Dir(source), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(source, []byte("episode"), 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(otherRoot, "Other.mkv"), []byte("other"), 0600); err != nil {
			t.Fatal(err)
		}

		app := NewApp("test")
		app.libraryWatcher = folderwatch.New(50*time.Millisecond, nil)
		t.Cleanup(func() { app.StopLibraryPreviewWatcher() })
		if err := app.libraryWatcher.StartFolders(otherRoot, []string{otherRoot}); err != nil {
			t.Fatal(err)
		}

		execResp, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{
			Root:       root,
			Candidates: []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target, Kind: "video"}},
		})
		if err != nil || !execResp.Result.Success || execResp.WatcherWarning != "" {
			t.Fatalf("execute failed: resp=%+v err=%v", execResp, err)
		}
		if !sameCleanPath(libraryWatcherFolderOf(app), otherRoot) {
			t.Fatalf("unrelated libraryWatcher retargeted after Execute: got %q want %q", libraryWatcherFolderOf(app), otherRoot)
		}

		undoResp, err := app.UndoLibraryOrganization()
		if err != nil || !undoResp.Result.Success || undoResp.WatcherWarning != "" {
			t.Fatalf("undo failed: resp=%+v err=%v", undoResp, err)
		}
		if !sameCleanPath(libraryWatcherFolderOf(app), otherRoot) {
			t.Fatalf("unrelated libraryWatcher retargeted after Undo: got %q want %q", libraryWatcherFolderOf(app), otherRoot)
		}
	})

	t.Run("parent_library_watcher_retains_original_parent_root_across_execute_and_undo", func(t *testing.T) {
		parent := t.TempDir()
		rootA := filepath.Join(parent, "RootA")
		sibling := filepath.Join(parent, "Sibling")
		source := filepath.Join(rootA, "Downloads", "Episode.mkv")
		target := filepath.Join(rootA, "Show", "Season 01", "Episode.mkv")
		if err := os.MkdirAll(filepath.Dir(source), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.MkdirAll(sibling, 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(source, []byte("episode"), 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(sibling, "Other.mkv"), []byte("other"), 0600); err != nil {
			t.Fatal(err)
		}

		app := NewApp("test")
		app.libraryWatcher = folderwatch.New(50*time.Millisecond, nil)
		t.Cleanup(func() { app.StopLibraryPreviewWatcher() })
		if err := app.libraryWatcher.StartFolders(parent, []string{parent, rootA, filepath.Dir(source), sibling}); err != nil {
			t.Fatal(err)
		}

		execResp, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{
			Root:       rootA,
			Candidates: []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target, Kind: "video"}},
		})
		if err != nil || !execResp.Result.Success || execResp.WatcherWarning != "" {
			t.Fatalf("execute failed: resp=%+v err=%v", execResp, err)
		}
		if !sameCleanPath(libraryWatcherFolderOf(app), parent) {
			t.Fatalf("parent libraryWatcher shrunk after Execute: got %q want %q", libraryWatcherFolderOf(app), parent)
		}
		watchedAfterExec := libraryWatchedFoldersOf(app)
		if !hasWatchedFolder(watchedAfterExec, sibling) || !hasWatchedFolder(watchedAfterExec, filepath.Dir(target)) {
			t.Fatalf("parent watch set missing sibling or new organized dir: %#v", watchedAfterExec)
		}

		undoResp, err := app.UndoLibraryOrganization()
		if err != nil || !undoResp.Result.Success || undoResp.WatcherWarning != "" {
			t.Fatalf("undo failed: resp=%+v err=%v", undoResp, err)
		}
		if !sameCleanPath(libraryWatcherFolderOf(app), parent) {
			t.Fatalf("parent libraryWatcher shrunk after Undo: got %q want %q", libraryWatcherFolderOf(app), parent)
		}
		watchedAfterUndo := libraryWatchedFoldersOf(app)
		if !hasWatchedFolder(watchedAfterUndo, sibling) || !hasWatchedFolder(watchedAfterUndo, filepath.Dir(source)) {
			t.Fatalf("parent watch set missing sibling or restored source dir: %#v", watchedAfterUndo)
		}
	})

	t.Run("restore_reports_unexpected_operational_watcher_errors", func(t *testing.T) {
		root := t.TempDir()
		watchedDir := filepath.Join(root, "Sub")
		if err := os.Mkdir(watchedDir, 0755); err != nil {
			t.Fatal(err)
		}
		app := NewApp("test")
		app.watcher = folderwatch.New(50*time.Millisecond, nil)
		t.Cleanup(func() { app.stopFolderWatcher() })
		if err := app.startFolderWatcher(watchedDir); err != nil {
			t.Fatal(err)
		}
		if err := os.Remove(watchedDir); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(watchedDir, []byte("file-now"), 0600); err != nil {
			t.Fatal(err)
		}
		warning := app.restoreOrganizationWatchers(organizationWatcherState{operationalRoot: watchedDir, operationalActive: true}, root)
		if operationalWatcherFolderOf(app) != "" || !strings.Contains(warning, "watched path is no longer a folder") {
			t.Fatalf("expected non-folder operational watcher warning and stop, got folder=%q warning=%q", operationalWatcherFolderOf(app), warning)
		}

		watchedDir2 := filepath.Join(root, "SubPerm")
		if err := os.Mkdir(watchedDir2, 0755); err != nil {
			t.Fatal(err)
		}
		if err := app.startFolderWatcher(watchedDir2); err != nil {
			t.Fatal(err)
		}
		warningPerm := app.restoreOrganizationWatchersWithLstat(
			organizationWatcherState{operationalRoot: watchedDir2, operationalActive: true},
			root,
			func(string) (os.FileInfo, error) { return nil, os.ErrPermission },
		)
		if operationalWatcherFolderOf(app) != "" || !strings.Contains(warningPerm, "operational watcher:") || !strings.Contains(warningPerm, os.ErrPermission.Error()) {
			t.Fatalf("expected permission operational watcher warning and stop, got folder=%q warning=%q", operationalWatcherFolderOf(app), warningPerm)
		}
	})
}
func TestExecuteAndUndoLibraryOrganizationErrorMessages(t *testing.T) {
	t.Run("mid_execution_failure_surfaces_reason_without_paths_or_lockout", func(t *testing.T) {
		root := t.TempDir()
		fileA := filepath.Join(root, "A.mkv")
		fileB := filepath.Join(root, "B.mkv")
		if err := os.WriteFile(fileA, []byte("alpha"), 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(fileB, []byte("beta"), 0600); err != nil {
			t.Fatal(err)
		}
		targetA := filepath.Join(root, "Sub", "A.mkv")
		targetB := filepath.Join(root, "Sub")

		app := NewApp("test")
		resp, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{
			Root: root,
			Candidates: []OrganizationPlanCandidate{
				{SourcePath: fileA, TargetPath: targetA, Kind: "video"},
				{SourcePath: fileB, TargetPath: targetB, Kind: "video"},
			},
		})
		if err != nil {
			t.Fatalf("expected structured failure response, got RPC error: %v", err)
		}
		if resp.Result.Success || !resp.Result.RollbackComplete || resp.CanUndo {
			t.Fatalf("expected clean rolled-back failure response, got %+v", resp)
		}
		if !strings.Contains(resp.Result.Message, "final target became occupied") || !strings.Contains(resp.Result.Message, "restored") {
			t.Fatalf("expected failure cause and restoration notice, got %q", resp.Result.Message)
		}
		if strings.Contains(strings.ToLower(resp.Result.Message), "organization transaction") || strings.Contains(resp.Result.Message, root) || strings.Contains(resp.Result.Message, ".aniloom-transaction-") {
			t.Fatalf("unexpected jargon or path leak in message: %q", resp.Result.Message)
		}
		if state := app.GetLibraryOrganizationUndoState(); state.Available || state.RecoveryUnresolved {
			t.Fatalf("unexpected undo/recovery lockout after clean rollback: %+v", state)
		}
		if data, readErr := os.ReadFile(fileA); readErr != nil || string(data) != "alpha" {
			t.Fatalf("A.mkv not restored: %q %v", data, readErr)
		}
		if data, readErr := os.ReadFile(fileB); readErr != nil || string(data) != "beta" {
			t.Fatalf("B.mkv not restored: %q %v", data, readErr)
		}
	})

	t.Run("undo_failure_message_preserves_cause_without_root_path", func(t *testing.T) {
		root := t.TempDir()
		source := filepath.Join(root, "Downloads", "Episode.mkv")
		target := filepath.Join(root, "Show", "Episode.mkv")
		if err := os.MkdirAll(filepath.Dir(source), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(source, []byte("episode"), 0600); err != nil {
			t.Fatal(err)
		}
		app := NewApp("test")
		if resp, err := app.ExecuteLibraryOrganization(ExecuteLibraryOrganizationRequest{
			Root:       root,
			Candidates: []OrganizationPlanCandidate{{SourcePath: source, TargetPath: target, Kind: "video"}},
		}); err != nil || !resp.Result.Success {
			t.Fatalf("execute failed: resp=%+v err=%v", resp, err)
		}
		if err := os.MkdirAll(filepath.Dir(source), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(source, []byte("blocker"), 0600); err != nil {
			t.Fatal(err)
		}
		undoResp, err := app.UndoLibraryOrganization()
		if err != nil {
			t.Fatalf("expected structured undo failure response, got %v", err)
		}
		if undoResp.Result.Success || !undoResp.Result.RecoveryComplete || !undoResp.CanUndo {
			t.Fatalf("unexpected undo response: %+v", undoResp)
		}
		if !strings.Contains(strings.ToLower(undoResp.Result.Message), "target already exists") {
			t.Fatalf("expected conflict cause in message, got %q", undoResp.Result.Message)
		}
		if strings.Contains(undoResp.Result.Message, root) || strings.Contains(undoResp.Result.Message, ".aniloom-transaction-") {
			t.Fatalf("undo message leaked internal path: %q", undoResp.Result.Message)
		}
	})
}

func TestInspectLibraryOrganizationPlanDoesNotMutateAppState(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(root, "E01.mkv")
	if err := os.WriteFile(source, []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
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
