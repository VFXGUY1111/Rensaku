package libraryorganization

import (
	"os"

	"aniloom/internal/libraryscan"
)

type FileSystem struct {
	Rename       func(string, string) error
	Lstat        func(string) (os.FileInfo, error)
	Mkdir        func(string, os.FileMode) error
	Remove       func(string) error
	ReadDir      func(string) ([]os.DirEntry, error)
	ValidateRoot func(string) (string, error)
	ValidatePath func(string, string) error
}

func DefaultFileSystem() FileSystem {
	return FileSystem{
		Rename:       os.Rename,
		Lstat:        os.Lstat,
		Mkdir:        os.Mkdir,
		Remove:       os.Remove,
		ReadDir:      os.ReadDir,
		ValidateRoot: libraryscan.ValidateRoot,
		ValidatePath: libraryscan.ValidateExistingPathComponents,
	}
}
