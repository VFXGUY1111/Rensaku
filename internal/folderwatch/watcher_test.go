package folderwatch

import (
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/fsnotify/fsnotify"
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

func TestWatcherStartFoldersIncludesNestedVideoAndSubtitleChanges(t *testing.T) {
	root := t.TempDir()
	season := filepath.Join(root, "Season 01")
	if err := os.MkdirAll(season, 0755); err != nil {
		t.Fatal(err)
	}
	events := make(chan string, 4)
	watcher := New(60*time.Millisecond, func(path string) { events <- path })
	defer watcher.Stop()
	if err := watcher.StartFolders(root, []string{root, season}); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"Show S01E01.mkv", "Show S01E01.en.srt"} {
		if err := os.WriteFile(filepath.Join(season, name), []byte("test"), 0600); err != nil {
			t.Fatal(err)
		}
		select {
		case received := <-events:
			if !samePath(received, root) {
				t.Fatalf("callback path = %q, want root %q", received, root)
			}
		case <-time.After(3 * time.Second):
			t.Fatalf("timed out waiting for nested event from %s", name)
		}
	}
}

func TestWatcherStartFoldersDeduplicatesAndReplacesWatchSet(t *testing.T) {
	firstRoot := t.TempDir()
	firstSeason := filepath.Join(firstRoot, "Season 01")
	secondRoot := t.TempDir()
	secondSeason := filepath.Join(secondRoot, "Season 02")
	for _, folder := range []string{firstSeason, secondSeason} {
		if err := os.MkdirAll(folder, 0755); err != nil {
			t.Fatal(err)
		}
	}
	events := make(chan string, 4)
	watcher := New(60*time.Millisecond, func(path string) { events <- path })
	defer watcher.Stop()
	if err := watcher.StartFolders(firstRoot, []string{firstRoot, firstSeason, firstSeason}); err != nil {
		t.Fatal(err)
	}
	if got := watcher.WatchedFolders(); len(got) != 2 {
		t.Fatalf("deduplicated watch set = %#v", got)
	}
	if err := watcher.StartFolders(secondRoot, []string{secondSeason}); err != nil {
		t.Fatal(err)
	}
	if got := watcher.WatchedFolders(); len(got) != 2 {
		t.Fatalf("replacement watch set = %#v", got)
	}
	if err := os.WriteFile(filepath.Join(firstSeason, "Old.mkv"), []byte("old"), 0600); err != nil {
		t.Fatal(err)
	}
	select {
	case received := <-events:
		t.Fatalf("unexpected callback from replaced watch set: %q", received)
	case <-time.After(180 * time.Millisecond):
	}
	if err := os.WriteFile(filepath.Join(secondSeason, "New.mkv"), []byte("new"), 0600); err != nil {
		t.Fatal(err)
	}
	select {
	case received := <-events:
		if !samePath(received, secondRoot) {
			t.Fatalf("callback path = %q, want %q", received, secondRoot)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for replacement watch-set event")
	}
}

func TestWatcherStartFoldersSuppressionAndStop(t *testing.T) {
	root := t.TempDir()
	nested := filepath.Join(root, "Season 01")
	if err := os.MkdirAll(nested, 0755); err != nil {
		t.Fatal(err)
	}
	events := make(chan string, 2)
	watcher := New(50*time.Millisecond, func(path string) { events <- path })
	if err := watcher.StartFolders(root, []string{nested}); err != nil {
		t.Fatal(err)
	}
	watcher.Suppress(250 * time.Millisecond)
	if err := os.WriteFile(filepath.Join(nested, "Suppressed.mkv"), []byte("x"), 0600); err != nil {
		t.Fatal(err)
	}
	select {
	case received := <-events:
		t.Fatalf("unexpected suppressed callback %q", received)
	case <-time.After(180 * time.Millisecond):
	}
	watcher.Stop()
	if watcher.Folder() != "" || len(watcher.WatchedFolders()) != 0 {
		t.Fatalf("watcher did not clear state: root=%q folders=%#v", watcher.Folder(), watcher.WatchedFolders())
	}
}

func TestWatcherStartFoldersRejectsOutsideAndInvalidDirectories(t *testing.T) {
	root := t.TempDir()
	inside := filepath.Join(root, "Season 01")
	if err := os.MkdirAll(inside, 0755); err != nil {
		t.Fatal(err)
	}
	filePath := filepath.Join(root, "not-a-directory")
	if err := os.WriteFile(filePath, []byte("x"), 0600); err != nil {
		t.Fatal(err)
	}
	watcher := New(50*time.Millisecond, nil)
	defer watcher.Stop()
	if err := watcher.StartFolders(root, []string{root, inside, inside}); err != nil {
		t.Fatal(err)
	}
	if len(watcher.WatchedFolders()) != 2 {
		t.Fatalf("deduplicated folders = %#v", watcher.WatchedFolders())
	}
	for _, invalid := range []string{filepath.Dir(root), t.TempDir(), filepath.Join(root, "missing"), filePath} {
		if err := watcher.StartFolders(root, []string{invalid}); err == nil {
			t.Fatalf("expected invalid watch folder %q to fail", invalid)
		}
	}
	link := filepath.Join(root, "linked")
	if err := os.Symlink(inside, link); err == nil {
		if err := watcher.StartFolders(root, []string{link}); err == nil {
			t.Fatal("expected symbolic-link watch folder to fail")
		}
	}
}

func TestWatcherFailedReplacementKeepsOldWatchSet(t *testing.T) {
	root := t.TempDir()
	inside := filepath.Join(root, "Season 01")
	if err := os.MkdirAll(inside, 0755); err != nil {
		t.Fatal(err)
	}
	events := make(chan string, 1)
	watcher := New(50*time.Millisecond, func(path string) { events <- path })
	defer watcher.Stop()
	if err := watcher.StartFolders(root, []string{inside}); err != nil {
		t.Fatal(err)
	}
	if err := watcher.StartFolders(root, []string{filepath.Join(root, "missing")}); err == nil {
		t.Fatal("expected failed replacement")
	}
	if err := os.WriteFile(filepath.Join(inside, "StillWatched.mkv"), []byte("x"), 0600); err != nil {
		t.Fatal(err)
	}
	select {
	case received := <-events:
		if !samePath(received, root) {
			t.Fatalf("callback root = %q", received)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("old watch set did not survive failed replacement")
	}
}

func TestRelevantEventDistinguishesDirectoriesFromExtensionlessFiles(t *testing.T) {
	root := t.TempDir()
	dottedDirectory := filepath.Join(root, "Season 1.5")
	if err := os.MkdirAll(dottedDirectory, 0755); err != nil {
		t.Fatal(err)
	}
	if !relevantEvent(fsnotify.Event{Name: dottedDirectory, Op: fsnotify.Create}) {
		t.Fatal("dotted directory creation should trigger refresh")
	}
	extensionless := filepath.Join(root, "README")
	if err := os.WriteFile(extensionless, []byte("x"), 0600); err != nil {
		t.Fatal(err)
	}
	if relevantEvent(fsnotify.Event{Name: extensionless, Op: fsnotify.Create}) {
		t.Fatal("extensionless ordinary file should not trigger refresh")
	}
	if relevantEvent(fsnotify.Event{Name: filepath.Join(root, "notes.txt"), Op: fsnotify.Write}) {
		t.Fatal("unrelated text write should not trigger refresh")
	}
	if !relevantEvent(fsnotify.Event{Name: filepath.Join(root, "Season 03"), Op: fsnotify.Rename}) {
		t.Fatal("directory rename should trigger conservative refresh")
	}
	if !relevantEvent(fsnotify.Event{Name: filepath.Join(root, "Season 03"), Op: fsnotify.Remove}) {
		t.Fatal("directory removal should trigger conservative refresh")
	}
}

func TestWatcherConcurrentStartFoldersAndStop(t *testing.T) {
	rootA := t.TempDir()
	rootB := t.TempDir()
	events := make(chan string, 64)
	watcher := New(40*time.Millisecond, func(path string) {
		select {
		case events <- path:
		default:
		}
	})
	defer watcher.Stop()

	var wg sync.WaitGroup
	for worker := 0; worker < 4; worker++ {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			for step := 0; step < 8; step++ {
				switch (id + step) % 3 {
				case 0:
					_ = watcher.StartFolders(rootA, []string{rootA})
				case 1:
					_ = watcher.StartFolders(rootB, []string{rootB})
				default:
					watcher.Stop()
				}
			}
		}(worker)
	}
	wg.Wait()

	watcher.Stop()
	if watcher.Folder() != "" || len(watcher.WatchedFolders()) != 0 {
		t.Fatalf("watcher retained state after Stop: folder=%q watched=%#v", watcher.Folder(), watcher.WatchedFolders())
	}
	// Allow any pre-Stop timer callback to drain before checking for leaked watchers.
	time.Sleep(120 * time.Millisecond)
	for len(events) > 0 {
		<-events
	}

	for _, dir := range []string{rootA, rootB} {
		if err := os.WriteFile(filepath.Join(dir, "AfterStop.mkv"), []byte("x"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	select {
	case leaked := <-events:
		t.Fatalf("received event from leaked watcher after Stop: %q", leaked)
	case <-time.After(220 * time.Millisecond):
	}

	if err := watcher.StartFolders(rootA, []string{rootA}); err != nil {
		t.Fatalf("watcher restart after concurrent ops failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(rootA, "Restarted.mkv"), []byte("ok"), 0600); err != nil {
		t.Fatal(err)
	}
	select {
	case received := <-events:
		if !samePath(received, rootA) {
			t.Fatalf("callback root = %q, want %q", received, rootA)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for event after watcher restart")
	}
}
