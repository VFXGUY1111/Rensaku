package folderwatch

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestWatcherDebouncesMKVChanges(t *testing.T) {
	folder := t.TempDir()
	events := make(chan string, 4)

	watcher := New(80*time.Millisecond, func(path string) {
		events <- path
	})
	defer watcher.Stop()

	if err := watcher.Start(folder); err != nil {
		t.Fatalf("Start() error = %v", err)
	}

	first := filepath.Join(folder, "Show E01.mkv")
	second := filepath.Join(folder, "Show E02.mkv")

	if err := os.WriteFile(first, []byte("one"), 0600); err != nil {
		t.Fatalf("WriteFile(first) error = %v", err)
	}

	if err := os.WriteFile(second, []byte("two"), 0600); err != nil {
		t.Fatalf("WriteFile(second) error = %v", err)
	}

	select {
	case received := <-events:
		if !samePath(received, folder) {
			t.Fatalf("callback path = %q, want %q", received, folder)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for debounced folder event")
	}

	select {
	case received := <-events:
		t.Fatalf("unexpected duplicate callback for %q", received)
	case <-time.After(250 * time.Millisecond):
	}
}

func TestWatcherIgnoresUnsupportedFiles(t *testing.T) {
	folder := t.TempDir()
	events := make(chan string, 1)

	watcher := New(60*time.Millisecond, func(path string) {
		events <- path
	})
	defer watcher.Stop()

	if err := watcher.Start(folder); err != nil {
		t.Fatalf("Start() error = %v", err)
	}

	textPath := filepath.Join(folder, "notes.txt")

	if err := os.WriteFile(textPath, []byte("notes"), 0600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	select {
	case received := <-events:
		t.Fatalf("unexpected callback for unsupported file in %q", received)
	case <-time.After(250 * time.Millisecond):
	}
}

func TestWatcherSuppressionBlocksOwnRenameEvents(t *testing.T) {
	folder := t.TempDir()
	events := make(chan string, 1)

	watcher := New(60*time.Millisecond, func(path string) {
		events <- path
	})
	defer watcher.Stop()

	if err := watcher.Start(folder); err != nil {
		t.Fatalf("Start() error = %v", err)
	}

	watcher.Suppress(500 * time.Millisecond)

	path := filepath.Join(folder, "Show E01.mkv")

	if err := os.WriteFile(path, []byte("episode"), 0600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	select {
	case received := <-events:
		t.Fatalf("unexpected callback while suppressed for %q", received)
	case <-time.After(250 * time.Millisecond):
	}
}

func TestWatcherStartReplacesPreviousFolder(t *testing.T) {
	firstFolder := t.TempDir()
	secondFolder := t.TempDir()
	events := make(chan string, 4)

	watcher := New(60*time.Millisecond, func(path string) {
		events <- path
	})
	defer watcher.Stop()

	if err := watcher.Start(firstFolder); err != nil {
		t.Fatalf("Start(first) error = %v", err)
	}

	if err := watcher.Start(secondFolder); err != nil {
		t.Fatalf("Start(second) error = %v", err)
	}

	if !samePath(watcher.Folder(), secondFolder) {
		t.Fatalf(
			"Folder() = %q, want %q",
			watcher.Folder(),
			secondFolder,
		)
	}

	firstPath := filepath.Join(firstFolder, "Old E01.mkv")
	if err := os.WriteFile(firstPath, []byte("old"), 0600); err != nil {
		t.Fatalf("WriteFile(first) error = %v", err)
	}

	select {
	case received := <-events:
		t.Fatalf("unexpected callback from replaced folder %q", received)
	case <-time.After(180 * time.Millisecond):
	}

	secondPath := filepath.Join(secondFolder, "New E01.mkv")
	if err := os.WriteFile(secondPath, []byte("new"), 0600); err != nil {
		t.Fatalf("WriteFile(second) error = %v", err)
	}

	select {
	case received := <-events:
		if !samePath(received, secondFolder) {
			t.Fatalf("callback path = %q, want %q", received, secondFolder)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for replacement watcher event")
	}
}

func TestWatcherIncludesSubtitleChanges(t *testing.T) {
	folder := t.TempDir()
	events := make(chan string, 1)
	watcher := New(60*time.Millisecond, func(path string) { events <- path })
	defer watcher.Stop()
	if err := watcher.Start(folder); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(folder, "Show S01E01.en.ass"), []byte("sub"), 0600); err != nil {
		t.Fatal(err)
	}
	select {
	case <-events:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for subtitle event")
	}
}
