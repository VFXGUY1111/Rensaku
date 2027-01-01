//go:build windows

package secrets

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

type legacyDataBlob struct {
	size uint32
	data *byte
}

func legacyProtectCurrentUserFixture(t *testing.T, value []byte) []byte {
	t.Helper()
	crypt32 := windows.NewLazySystemDLL("crypt32.dll")
	procProtect := crypt32.NewProc("CryptProtectData")
	procFree := windows.NewLazySystemDLL("kernel32.dll").NewProc("LocalFree")

	var input legacyDataBlob
	if len(value) > 0 {
		input = legacyDataBlob{
			size: uint32(len(value)),
			data: &value[0],
		}
	}
	var output legacyDataBlob
	res, _, callErr := procProtect.Call(
		uintptr(unsafe.Pointer(&input)),
		0,
		0,
		0,
		0,
		0x1,
		uintptr(unsafe.Pointer(&output)),
	)
	if res == 0 {
		t.Fatalf("legacy CryptProtectData failed: %v", callErr)
	}
	defer procFree.Call(uintptr(unsafe.Pointer(output.data)))
	if output.size == 0 || output.data == nil {
		return nil
	}
	src := unsafe.Slice(output.data, output.size)
	out := make([]byte, len(src))
	copy(out, src)
	return out
}

func legacyUnprotectCurrentUserFixture(t *testing.T, value []byte) []byte {
	t.Helper()
	crypt32 := windows.NewLazySystemDLL("crypt32.dll")
	procUnprotect := crypt32.NewProc("CryptUnprotectData")
	procFree := windows.NewLazySystemDLL("kernel32.dll").NewProc("LocalFree")

	var input legacyDataBlob
	if len(value) > 0 {
		input = legacyDataBlob{
			size: uint32(len(value)),
			data: &value[0],
		}
	}
	var output legacyDataBlob
	res, _, callErr := procUnprotect.Call(
		uintptr(unsafe.Pointer(&input)),
		0,
		0,
		0,
		0,
		0x1,
		uintptr(unsafe.Pointer(&output)),
	)
	if res == 0 {
		t.Fatalf("legacy CryptUnprotectData failed: %v", callErr)
	}
	defer procFree.Call(uintptr(unsafe.Pointer(output.data)))
	if output.size == 0 || output.data == nil {
		return nil
	}
	src := unsafe.Slice(output.data, output.size)
	out := make([]byte, len(src))
	copy(out, src)
	return out
}

func TestAniDBSecretDPAPIRoundTripAndRandomization(t *testing.T) {
	passwords := []string{
		"simple-ascii-pass",
		"秘密-パスワード-🔒",
		"p@ss!#$%^&*()_+-=\tspace",
		strings.Repeat("A", 512),
	}

	for _, pw := range passwords {
		ct1, err := protectCurrentUser([]byte(pw))
		if err != nil {
			t.Fatalf("protectCurrentUser(%q) failed: %v", pw, err)
		}
		if bytes.Equal(ct1, []byte(pw)) {
			t.Fatalf("ciphertext matched plaintext for %q", pw)
		}

		ct2, err := protectCurrentUser([]byte(pw))
		if err != nil {
			t.Fatalf("second protectCurrentUser(%q) failed: %v", pw, err)
		}
		if bytes.Equal(ct1, ct2) {
			t.Fatalf("DPAPI ciphertext did not randomize across calls for %q", pw)
		}

		plain, err := unprotectCurrentUser(ct1)
		if err != nil {
			t.Fatalf("unprotectCurrentUser failed: %v", err)
		}
		if string(plain) != pw {
			t.Fatalf("round-trip mismatch: got %q, want %q", string(plain), pw)
		}
		zeroSecretBytes(plain)
		for i, b := range plain {
			if b != 0 {
				t.Fatalf("zeroSecretBytes left byte %d non-zero: %d", i, b)
			}
		}
	}
}

func TestAniDBSecretBackwardCompatibilityWithLegacyImplementation(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, AniDBSecretFilename)
	const secret = "legacy-compat-p@ss-日本語"

	// Encrypt using the exact original LazyProc DPAPI implementation and verify new loader decrypts it.
	legacyCiphertext := legacyProtectCurrentUserFixture(t, []byte(secret))
	if err := os.WriteFile(path, legacyCiphertext, 0600); err != nil {
		t.Fatalf("write legacy fixture: %v", err)
	}

	got, found, err := loadAniDBSecretAt(path)
	if err != nil || !found || got != secret {
		t.Fatalf("loadAniDBSecretAt(legacy fixture) = (%q, %v, %v), want (%q, true, nil)", got, found, err, secret)
	}

	// Encrypt using new saveAniDBSecretAt and verify legacy LazyProc DPAPI code can also decrypt it.
	const updatedSecret = "new-to-legacy-compat-2026"
	if err := saveAniDBSecretAt(path, updatedSecret); err != nil {
		t.Fatalf("saveAniDBSecretAt failed: %v", err)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read saved ciphertext: %v", err)
	}
	legacyPlain := legacyUnprotectCurrentUserFixture(t, raw)
	if string(legacyPlain) != updatedSecret {
		t.Fatalf("legacy decrypt of new ciphertext = %q, want %q", string(legacyPlain), updatedSecret)
	}
}

func TestAniDBSecretRejectsEmptyAndCorruptedData(t *testing.T) {
	if _, err := protectCurrentUser(nil); err == nil {
		t.Fatal("expected error for protectCurrentUser(nil)")
	}
	if _, err := protectCurrentUser([]byte{}); err == nil {
		t.Fatal("expected error for protectCurrentUser(empty)")
	}
	if _, err := unprotectCurrentUser(nil); err == nil {
		t.Fatal("expected error for unprotectCurrentUser(nil)")
	}
	if _, err := unprotectCurrentUser([]byte{}); err == nil {
		t.Fatal("expected error for unprotectCurrentUser(empty)")
	}
	if _, err := unprotectCurrentUser([]byte("not-valid-dpapi-data")); err == nil {
		t.Fatal("expected error for corrupted ciphertext")
	}

	ct, err := protectCurrentUser([]byte("valid-secret"))
	if err != nil {
		t.Fatalf("protectCurrentUser failed: %v", err)
	}
	tampered := append([]byte(nil), ct...)
	tampered[len(tampered)/2] ^= 0xff
	if _, err := unprotectCurrentUser(tampered); err == nil {
		t.Fatal("expected error for tampered ciphertext")
	}

	dir := t.TempDir()
	emptyPath := filepath.Join(dir, "empty.dpapi")
	if err := os.WriteFile(emptyPath, []byte{}, 0600); err != nil {
		t.Fatalf("write empty file: %v", err)
	}
	if got, found, err := loadAniDBSecretAt(emptyPath); err == nil || found || got != "" {
		t.Fatalf("loadAniDBSecretAt(0-byte file) = (%q, %v, %v), want error", got, found, err)
	}

	// Empty decrypted plaintext must always fail closed.
	if got, err := extractNonEmptySecret(nil); err == nil || got != "" {
		t.Fatalf("extractNonEmptySecret(nil) = (%q, %v), want error", got, err)
	}
	if got, err := extractNonEmptySecret([]byte{}); err == nil || got != "" {
		t.Fatalf("extractNonEmptySecret(empty) = (%q, %v), want error", got, err)
	}

	// If Windows DPAPI accepts a 0-byte blob with a non-nil pointer, loadAniDBSecretAt must still fail closed.
	var dummyByte byte
	var emptyOut windows.DataBlob
	if err := windows.CryptProtectData(
		&windows.DataBlob{Size: 0, Data: &dummyByte},
		nil,
		nil,
		0,
		nil,
		windows.CRYPTPROTECT_UI_FORBIDDEN,
		&emptyOut,
	); err == nil {
		if emptyOut.Data != nil {
			defer windows.LocalFree(windows.Handle(unsafe.Pointer(emptyOut.Data)))
		}
		zeroPayloadPath := filepath.Join(dir, "zero-payload.dpapi")
		if err := os.WriteFile(zeroPayloadPath, blobBytes(emptyOut), 0600); err != nil {
			t.Fatalf("write zero-payload dpapi file: %v", err)
		}
		if got, found, err := loadAniDBSecretAt(zeroPayloadPath); err == nil || found || got != "" {
			t.Fatalf("loadAniDBSecretAt(empty DPAPI payload) = (%q, %v, %v), want error", got, found, err)
		}
	} else {
		t.Logf("Windows CryptProtectData rejected 0-byte input natively: %v", err)
	}
}

func TestAniDBSecretAtomicOverwriteAndLifecycle(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, AniDBSecretFilename)

	// Missing file & idempotent delete
	if got, found, err := loadAniDBSecretAt(path); err != nil || found || got != "" {
		t.Fatalf("missing load = (%q, %v, %v), want (\"\", false, nil)", got, found, err)
	}
	if err := deleteAniDBSecretAt(path); err != nil {
		t.Fatalf("delete missing file failed: %v", err)
	}

	// Empty password rejected without creating file
	if err := saveAniDBSecretAt(path, ""); err == nil {
		t.Fatal("expected error for empty password")
	}
	if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected no file after empty save, got err=%v", err)
	}

	// Initial save
	if err := saveAniDBSecretAt(path, "first-password"); err != nil {
		t.Fatalf("initial save failed: %v", err)
	}
	if got, found, err := loadAniDBSecretAt(path); err != nil || !found || got != "first-password" {
		t.Fatalf("initial load = (%q, %v, %v)", got, found, err)
	}

	// Atomic overwrite when destination already exists
	if err := saveAniDBSecretAt(path, "second-password"); err != nil {
		t.Fatalf("overwrite existing destination failed: %v", err)
	}
	if got, found, err := loadAniDBSecretAt(path); err != nil || !found || got != "second-password" {
		t.Fatalf("overwritten load = (%q, %v, %v)", got, found, err)
	}

	// Failed save preserves existing secret and leaves zero stray temp files
	if err := saveAniDBSecretAt(path, ""); err == nil {
		t.Fatal("expected error on invalid empty overwrite")
	}
	if got, found, err := loadAniDBSecretAt(path); err != nil || !found || got != "second-password" {
		t.Fatalf("preserved load after invalid save = (%q, %v, %v)", got, found, err)
	}

	// Verify failed rename (destination is a non-empty directory) cleans up its temp file
	blockedDir := filepath.Join(dir, "blocked-target")
	if err := os.MkdirAll(filepath.Join(blockedDir, "nested"), 0700); err != nil {
		t.Fatalf("mkdir blockedDir failed: %v", err)
	}
	if err := saveAniDBSecretAt(blockedDir, "should-fail-rename"); err == nil {
		t.Fatal("expected rename over directory to fail")
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("ReadDir failed: %v", err)
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".anidb-password-") {
			t.Fatalf("stray temp file left behind: %s", entry.Name())
		}
	}

	// Delete removes credential cleanly
	if err := deleteAniDBSecretAt(path); err != nil {
		t.Fatalf("delete failed: %v", err)
	}
	if got, found, err := loadAniDBSecretAt(path); err != nil || found || got != "" {
		t.Fatalf("post-delete load = (%q, %v, %v), want (\"\", false, nil)", got, found, err)
	}
}

func TestAniDBSecretGCStress(t *testing.T) {
	iterations := 64
	if testing.Short() {
		iterations = 24
	}

	var wg sync.WaitGroup
	for g := range 4 {
		wg.Add(1)
		go func(worker int) {
			defer wg.Done()
			for i := range iterations {
				secret := []byte(strings.Repeat("k", 32) + string(rune('a'+(worker+i)%26)))
				expected := string(secret)
				runtime.GC()
				ct, err := protectCurrentUser(secret)
				zeroSecretBytes(secret)
				if err != nil {
					t.Errorf("worker %d iter %d protect failed: %v", worker, i, err)
					return
				}
				runtime.GC()
				plain, err := unprotectCurrentUser(ct)
				if err != nil {
					t.Errorf("worker %d iter %d unprotect failed: %v", worker, i, err)
					return
				}
				if string(plain) != expected {
					t.Errorf("worker %d iter %d mismatch: got %q want %q", worker, i, string(plain), expected)
					zeroSecretBytes(plain)
					return
				}
				zeroSecretBytes(plain)
			}
		}(g)
	}
	wg.Wait()
}
