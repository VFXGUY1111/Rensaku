package main

import (
	"os"
	"path/filepath"
	"testing"

	"aniloom/internal/libraryorganization"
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
