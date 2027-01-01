//go:build windows

package secrets

import (
	"errors"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"unsafe"

	"golang.org/x/sys/windows"
)

const AniDBSecretFilename = "anidb-password.dpapi"

func AniDBSecretPath(dir string) string {
	return filepath.Join(dir, AniDBSecretFilename)
}

func zeroSecretBytes(b []byte) {
	clear(b)
}

func extractNonEmptySecret(plain []byte) (string, error) {
	if len(plain) == 0 {
		return "", errors.New("decrypted AniDB secret is empty")
	}
	return string(plain), nil
}

func bytesBlob(value []byte) (windows.DataBlob, error) {
	if uint64(len(value)) > math.MaxUint32 {
		return windows.DataBlob{}, errors.New("AniDB secret exceeds maximum DPAPI size")
	}
	if len(value) == 0 {
		return windows.DataBlob{}, nil
	}
	return windows.DataBlob{
		Size: uint32(len(value)),
		Data: &value[0],
	}, nil
}

func blobBytes(blob windows.DataBlob) []byte {
	if blob.Size == 0 || blob.Data == nil {
		return nil
	}
	source := unsafe.Slice(blob.Data, blob.Size)
	result := make([]byte, len(source))
	copy(result, source)
	return result
}

func protectCurrentUser(value []byte) ([]byte, error) {
	if len(value) == 0 {
		return nil, errors.New("AniDB secret is empty")
	}
	input, err := bytesBlob(value)
	if err != nil {
		return nil, err
	}
	var output windows.DataBlob

	err = windows.CryptProtectData(
		&input,
		nil,
		nil,
		0,
		nil,
		windows.CRYPTPROTECT_UI_FORBIDDEN,
		&output,
	)
	runtime.KeepAlive(value)
	if err != nil {
		return nil, err
	}
	if output.Data != nil {
		defer func() {
			_, _ = windows.LocalFree(windows.Handle(unsafe.Pointer(output.Data)))
		}()
	}

	return blobBytes(output), nil
}

func unprotectCurrentUser(value []byte) ([]byte, error) {
	if len(value) == 0 {
		return nil, errors.New("encrypted AniDB secret is empty")
	}
	input, err := bytesBlob(value)
	if err != nil {
		return nil, err
	}
	var output windows.DataBlob

	err = windows.CryptUnprotectData(
		&input,
		nil,
		nil,
		0,
		nil,
		windows.CRYPTPROTECT_UI_FORBIDDEN,
		&output,
	)
	runtime.KeepAlive(value)
	if err != nil {
		return nil, err
	}
	if output.Data != nil {
		defer func() {
			if output.Size > 0 {
				clear(unsafe.Slice(output.Data, output.Size))
				runtime.KeepAlive(output.Data)
			}
			_, _ = windows.LocalFree(windows.Handle(unsafe.Pointer(output.Data)))
		}()
	}

	return blobBytes(output), nil
}

func SaveAniDB(dir, password string) error {
	return saveAniDBSecretAt(AniDBSecretPath(dir), password)
}

func saveAniDBSecretAt(path string, password string) error {
	if password == "" {
		return errors.New("AniDB password is empty")
	}

	plainBytes := []byte(password)
	defer zeroSecretBytes(plainBytes)

	protected, err := protectCurrentUser(plainBytes)
	if err != nil {
		return err
	}

	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}

	tmpFile, err := os.CreateTemp(dir, ".anidb-password-*.tmp")
	if err != nil {
		return err
	}
	tmpPath := tmpFile.Name()
	cleanupTemp := true
	defer func() {
		if cleanupTemp {
			_ = os.Remove(tmpPath)
		}
	}()

	if _, err := tmpFile.Write(protected); err != nil {
		_ = tmpFile.Close()
		return err
	}
	if err := tmpFile.Sync(); err != nil {
		_ = tmpFile.Close()
		return err
	}
	if err := tmpFile.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpPath, path); err != nil {
		return err
	}
	cleanupTemp = false
	return nil
}

func LoadAniDB(dir string) (string, bool, error) {
	return loadAniDBSecretAt(AniDBSecretPath(dir))
}

func loadAniDBSecretAt(path string) (string, bool, error) {
	protected, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	if len(protected) == 0 {
		return "", false, errors.New("saved AniDB secret is empty")
	}

	plain, err := unprotectCurrentUser(protected)
	if err != nil {
		return "", false, err
	}
	defer zeroSecretBytes(plain)

	secret, err := extractNonEmptySecret(plain)
	if err != nil {
		return "", false, err
	}

	return secret, true, nil
}

func DeleteAniDB(dir string) error {
	return deleteAniDBSecretAt(AniDBSecretPath(dir))
}

func deleteAniDBSecretAt(path string) error {
	err := os.Remove(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}
