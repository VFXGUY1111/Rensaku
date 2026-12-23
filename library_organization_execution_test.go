package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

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
