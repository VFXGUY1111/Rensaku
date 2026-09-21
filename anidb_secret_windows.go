//go:build windows

package main

import (
	"errors"
	"os"
	"path/filepath"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	cryptProtectUIForbidden = 0x1
	aniDBSecretFilename     = "anidb-password.dpapi"
)

type dataBlob struct {
	size uint32
	data *byte
}

var (
	crypt32                = windows.NewLazySystemDLL("crypt32.dll")
	kernel32               = windows.NewLazySystemDLL("kernel32.dll")
	procCryptProtectData   = crypt32.NewProc("CryptProtectData")
	procCryptUnprotectData = crypt32.NewProc("CryptUnprotectData")
	procLocalFree          = kernel32.NewProc("LocalFree")
)

func aniDBSecretPath() string {
	return filepath.Join(appDir(), aniDBSecretFilename)
}

func bytesBlob(value []byte) dataBlob {
	if len(value) == 0 {
		return dataBlob{}
	}
	return dataBlob{
		size: uint32(len(value)),
		data: &value[0],
	}
}

func blobBytes(blob dataBlob) []byte {
	if blob.size == 0 || blob.data == nil {
		return nil
	}
	source := unsafe.Slice(blob.data, blob.size)
	result := make([]byte, len(source))
	copy(result, source)
	return result
}

func protectCurrentUser(value []byte) ([]byte, error) {
	input := bytesBlob(value)
	var output dataBlob

	result, _, callErr := procCryptProtectData.Call(
		uintptr(unsafe.Pointer(&input)),
		0,
		0,
		0,
		0,
		cryptProtectUIForbidden,
		uintptr(unsafe.Pointer(&output)),
	)
	if result == 0 {
		return nil, callErr
	}
	defer procLocalFree.Call(uintptr(unsafe.Pointer(output.data)))

	return blobBytes(output), nil
}

func unprotectCurrentUser(value []byte) ([]byte, error) {
	input := bytesBlob(value)
	var output dataBlob

	result, _, callErr := procCryptUnprotectData.Call(
		uintptr(unsafe.Pointer(&input)),
		0,
		0,
		0,
		0,
		cryptProtectUIForbidden,
		uintptr(unsafe.Pointer(&output)),
	)
	if result == 0 {
		return nil, callErr
	}
	defer procLocalFree.Call(uintptr(unsafe.Pointer(output.data)))

	return blobBytes(output), nil
}

func saveAniDBSecret(password string) error {
	if password == "" {
		return errors.New("AniDB password is empty")
	}

	protected, err := protectCurrentUser([]byte(password))
	if err != nil {
		return err
	}

	if err := os.MkdirAll(appDir(), 0700); err != nil {
		return err
	}

	return os.WriteFile(aniDBSecretPath(), protected, 0600)
}

func loadAniDBSecret() (string, bool, error) {
	protected, err := os.ReadFile(aniDBSecretPath())
	if os.IsNotExist(err) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}

	plain, err := unprotectCurrentUser(protected)
	if err != nil {
		return "", false, err
	}

	return string(plain), true, nil
}

func deleteAniDBSecret() error {
	err := os.Remove(aniDBSecretPath())
	if os.IsNotExist(err) {
		return nil
	}
	return err
}
