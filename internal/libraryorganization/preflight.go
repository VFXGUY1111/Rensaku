package libraryorganization

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"rensaku/internal/libraryscan"
)

func newTransactionID() (string, error) {
	value := make([]byte, 12)
	if _, err := rand.Read(value); err != nil {
		return "", fmt.Errorf("create transaction identity: %w", err)
	}
	return hex.EncodeToString(value), nil
}

func pathKey(path string) string {
	absolute, err := filepath.Abs(filepath.Clean(path))
	if err == nil {
		path = absolute
	}
	return strings.ToLower(filepath.ToSlash(filepath.Clean(path)))
}

func Prepare(root string, candidates []Candidate) (Transaction, error) {
	return PrepareWithFileSystem(root, candidates, DefaultFileSystem())
}

func PrepareWithFileSystem(root string, candidates []Candidate, fs FileSystem) (Transaction, error) {
	validatedRoot, err := fs.ValidateRoot(root)
	if err != nil {
		return Transaction{}, err
	}
	id, err := newTransactionID()
	if err != nil {
		return Transaction{}, err
	}
	transaction := Transaction{
		ID:                  id,
		Root:                validatedRoot,
		Operations:          []Operation{},
		CreatedDirectories:  []string{},
		OwnedTemporaryPaths: []string{},
	}
	sources := make(map[string]bool, len(candidates))
	targets := make(map[string]bool, len(candidates))

	for _, candidate := range candidates {
		rawSource := strings.TrimSpace(candidate.SourcePath)
		rawTarget := strings.TrimSpace(candidate.TargetPath)
		cleanTarget := filepath.Clean(rawTarget)
		source, sourceErr := filepath.Abs(filepath.Clean(rawSource))
		if sourceErr != nil || rawSource == "" || rawTarget == "" {
			return Transaction{}, errors.New("organization operation contains an invalid path")
		}
		if !libraryscan.PathInsideRoot(validatedRoot, source) {
			return Transaction{}, errors.New("organization operation must stay inside the selected library root")
		}
		if filepath.IsAbs(cleanTarget) && libraryscan.PathInsideRoot(validatedRoot, cleanTarget) {
			if err := libraryscan.ValidateTargetPathName(validatedRoot, cleanTarget); err != nil {
				return Transaction{}, fmt.Errorf("unsafe target path: %w", err)
			}
		}
		target, targetErr := filepath.Abs(cleanTarget)
		if targetErr != nil {
			return Transaction{}, errors.New("organization operation contains an invalid path")
		}
		if !libraryscan.PathInsideRoot(validatedRoot, target) {
			return Transaction{}, errors.New("organization operation must stay inside the selected library root")
		}
		if err := fs.ValidatePath(validatedRoot, source); err != nil {
			return Transaction{}, fmt.Errorf("unsafe source path: %w", err)
		}
		if err := libraryscan.ValidateTargetPathName(validatedRoot, target); err != nil {
			return Transaction{}, fmt.Errorf("unsafe target path: %w", err)
		}
		if err := fs.ValidatePath(validatedRoot, target); err != nil {
			return Transaction{}, fmt.Errorf("unsafe target path: %w", err)
		}
		info, err := fs.Lstat(source)
		if err != nil {
			return Transaction{}, fmt.Errorf("source is unavailable: %s: %w", filepath.Base(source), err)
		}
		if !info.Mode().IsRegular() {
			return Transaction{}, fmt.Errorf("source is not a regular file: %s", filepath.Base(source))
		}
		sourceKey := pathKey(source)
		targetKey := pathKey(target)
		if sources[sourceKey] {
			return Transaction{}, fmt.Errorf("duplicate source path: %s", filepath.Base(source))
		}
		if targets[targetKey] {
			return Transaction{}, fmt.Errorf("duplicate target path: %s", filepath.Base(target))
		}
		sources[sourceKey] = true
		targets[targetKey] = true
		transaction.Operations = append(transaction.Operations, Operation{
			SourcePath: source,
			TargetPath: target,
			Kind:       strings.TrimSpace(candidate.Kind),
			Group:      strings.TrimSpace(candidate.Group),
			State:      OperationPlanned,
		})
	}

	for _, operation := range transaction.Operations {
		targetKey := pathKey(operation.TargetPath)
		if sources[targetKey] && targetKey != pathKey(operation.SourcePath) {
			continue
		}
		if _, err := fs.Lstat(operation.TargetPath); err == nil {
			return Transaction{}, fmt.Errorf("target already exists: %s", filepath.Base(operation.TargetPath))
		} else if !os.IsNotExist(err) {
			return Transaction{}, err
		}
	}
	return transaction, nil
}
