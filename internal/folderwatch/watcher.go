package folderwatch

import (
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
)

type Callback func(string)

type Watcher struct {
	opMu sync.Mutex
	mu   sync.Mutex

	watcher *fsnotify.Watcher
	stop    chan struct{}
	done    chan struct{}

	folder         string
	watchedFolders []string
	debounce       time.Duration
	callback       Callback

	timer           *time.Timer
	suppressedUntil time.Time
}

func New(debounce time.Duration, callback Callback) *Watcher {
	if debounce <= 0 {
		debounce = 450 * time.Millisecond
	}
	return &Watcher{debounce: debounce, callback: callback}
}

func (w *Watcher) Start(folder string) error {
	return w.StartFolders(folder, []string{folder})
}

func (w *Watcher) StartFolders(root string, folders []string) error {
	w.opMu.Lock()
	defer w.opMu.Unlock()
	root = filepath.Clean(strings.TrimSpace(root))
	if root == "." || root == "" {
		return errors.New("watch root is required")
	}
	cleanedFolders, err := validateWatchFolders(root, folders)
	if err != nil {
		return err
	}

	nextWatcher, err := fsnotify.NewWatcher()
	if err != nil {
		return err
	}
	for _, folder := range cleanedFolders {
		if err := nextWatcher.Add(folder); err != nil {
			_ = nextWatcher.Close()
			return err
		}
	}

	w.stopLocked()
	stop := make(chan struct{})
	done := make(chan struct{})
	w.mu.Lock()
	w.watcher = nextWatcher
	w.stop = stop
	w.done = done
	w.folder = root
	w.watchedFolders = append([]string(nil), cleanedFolders...)
	w.mu.Unlock()
	go w.run(nextWatcher, root, stop, done)
	return nil
}

func validateWatchFolders(root string, folders []string) ([]string, error) {
	absoluteRoot, err := filepath.Abs(root)
	if err != nil {
		return nil, err
	}
	absoluteRoot = filepath.Clean(absoluteRoot)
	seen := map[string]bool{}
	values := make([]string, 0, len(folders)+1)
	for _, value := range append([]string{absoluteRoot}, folders...) {
		absolute, err := filepath.Abs(strings.TrimSpace(value))
		if err != nil {
			return nil, err
		}
		absolute = filepath.Clean(absolute)
		relative, err := filepath.Rel(absoluteRoot, absolute)
		if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
			return nil, errors.New("watch folder must remain inside the library root")
		}
		info, err := os.Lstat(absolute)
		if err != nil {
			return nil, err
		}
		if !info.IsDir() {
			return nil, errors.New("watch folder must be an existing directory")
		}
		if info.Mode()&os.ModeSymlink != 0 || isReparsePoint(info) {
			return nil, errors.New("watch folder cannot be a symbolic link, junction, or reparse point")
		}
		key := strings.ToLower(filepath.ToSlash(absolute))
		if seen[key] {
			continue
		}
		seen[key] = true
		values = append(values, absolute)
	}
	sort.Slice(values, func(i, j int) bool {
		left := filepath.ToSlash(values[i])
		right := filepath.ToSlash(values[j])
		leftFolded := strings.ToLower(left)
		rightFolded := strings.ToLower(right)
		if leftFolded == rightFolded {
			return left < right
		}
		return leftFolded < rightFolded
	})
	return values, nil
}

func (w *Watcher) Stop() {
	w.opMu.Lock()
	defer w.opMu.Unlock()
	w.stopLocked()
}

func (w *Watcher) stopLocked() {
	w.mu.Lock()
	currentWatcher := w.watcher
	stop := w.stop
	done := w.done
	timer := w.timer
	w.watcher = nil
	w.stop = nil
	w.done = nil
	w.timer = nil
	w.folder = ""
	w.watchedFolders = nil
	w.mu.Unlock()
	if timer != nil {
		timer.Stop()
	}
	if stop != nil {
		select {
		case <-stop:
		default:
			close(stop)
		}
	}
	if currentWatcher != nil {
		_ = currentWatcher.Close()
	}
	if done != nil {
		select {
		case <-done:
		case <-time.After(2 * time.Second):
		}
	}
}

func (w *Watcher) Suppress(duration time.Duration) {
	if duration <= 0 {
		duration = 1200 * time.Millisecond
	}
	w.mu.Lock()
	w.suppressedUntil = time.Now().Add(duration)
	if w.timer != nil {
		w.timer.Stop()
		w.timer = nil
	}
	w.mu.Unlock()
}

func (w *Watcher) Folder() string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.folder
}

func (w *Watcher) WatchedFolders() []string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return append([]string(nil), w.watchedFolders...)
}

func (w *Watcher) run(source *fsnotify.Watcher, folder string, stop <-chan struct{}, done chan<- struct{}) {
	defer close(done)
	for {
		select {
		case <-stop:
			return
		case event, ok := <-source.Events:
			if !ok {
				return
			}
			if relevantEvent(event) {
				w.schedule(folder)
			}
		case _, ok := <-source.Errors:
			if !ok {
				return
			}
		}
	}
}

func relevantEvent(event fsnotify.Event) bool {
	if event.Op&(fsnotify.Create|fsnotify.Write|fsnotify.Remove|fsnotify.Rename) == 0 {
		return false
	}
	switch strings.ToLower(filepath.Ext(event.Name)) {
	case ".mkv", ".mp4", ".m4v", ".avi", ".mov", ".webm", ".ts", ".m2ts", ".srt", ".ass", ".ssa", ".vtt", ".sub":
		return true
	}
	if event.Op&fsnotify.Create != 0 {
		info, err := os.Stat(event.Name)
		return err == nil && info.IsDir()
	}
	return event.Op&(fsnotify.Remove|fsnotify.Rename) != 0
}

func (w *Watcher) schedule(folder string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if time.Now().Before(w.suppressedUntil) {
		return
	}
	if w.timer != nil {
		w.timer.Stop()
	}
	w.timer = time.AfterFunc(w.debounce, func() {
		w.mu.Lock()
		if time.Now().Before(w.suppressedUntil) {
			w.timer = nil
			w.mu.Unlock()
			return
		}
		callback := w.callback
		activeFolder := w.folder
		w.timer = nil
		w.mu.Unlock()
		if callback != nil && samePath(activeFolder, folder) {
			callback(folder)
		}
	})
}

func samePath(left, right string) bool {
	return strings.EqualFold(filepath.Clean(left), filepath.Clean(right))
}
