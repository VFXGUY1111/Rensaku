package folderwatch

import (
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
)

type Callback func(string)

type Watcher struct {
	mu sync.Mutex

	watcher *fsnotify.Watcher
	stop    chan struct{}
	done    chan struct{}

	folder   string
	debounce time.Duration
	callback Callback

	timer           *time.Timer
	suppressedUntil time.Time
}

func New(debounce time.Duration, callback Callback) *Watcher {
	if debounce <= 0 {
		debounce = 450 * time.Millisecond
	}

	return &Watcher{
		debounce: debounce,
		callback: callback,
	}
}

func (w *Watcher) Start(folder string) error {
	folder = filepath.Clean(strings.TrimSpace(folder))

	nextWatcher, err := fsnotify.NewWatcher()
	if err != nil {
		return err
	}

	if err := nextWatcher.Add(folder); err != nil {
		_ = nextWatcher.Close()
		return err
	}

	w.Stop()

	stop := make(chan struct{})
	done := make(chan struct{})

	w.mu.Lock()
	w.watcher = nextWatcher
	w.stop = stop
	w.done = done
	w.folder = folder
	w.mu.Unlock()

	go w.run(nextWatcher, folder, stop, done)

	return nil
}

func (w *Watcher) Stop() {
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

func (w *Watcher) run(
	source *fsnotify.Watcher,
	folder string,
	stop <-chan struct{},
	done chan<- struct{},
) {
	defer close(done)

	for {
		select {
		case <-stop:
			return

		case event, ok := <-source.Events:
			if !ok {
				return
			}

			if !relevantEvent(event) {
				continue
			}

			w.schedule(folder)

		case _, ok := <-source.Errors:
			if !ok {
				return
			}
		}
	}
}

func relevantEvent(event fsnotify.Event) bool {
	if event.Op&(fsnotify.Create|
		fsnotify.Write|
		fsnotify.Remove|
		fsnotify.Rename) == 0 {
		return false
	}

	switch strings.ToLower(filepath.Ext(event.Name)) {
	case ".mkv", ".mp4", ".m4v", ".avi", ".mov", ".webm", ".ts", ".m2ts", ".srt", ".ass", ".ssa", ".vtt", ".sub":
		return true
	default:
		return false
	}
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
	return strings.EqualFold(
		filepath.Clean(left),
		filepath.Clean(right),
	)
}
