package libraryorganization

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
)

type UndoResult struct {
	Restored               []MoveResult `json:"restored"`
	ForwardRecovered       []MoveResult `json:"forwardRecovered"`
	RecoveryFailures       []Operation  `json:"recoveryFailures"`
	LeftoverTemporaryPaths []string     `json:"leftoverTemporaryPaths"`
	RecoveryComplete       bool         `json:"recoveryComplete"`
	RemovedDirectories     []string     `json:"removedDirectories"`
	RecreatedDirectories   []string     `json:"recreatedDirectories"`
	Success                bool         `json:"success"`
	Message                string       `json:"message"`
}

func validateRemovedSourceDirectories(completed Transaction, fs FileSystem) ([]string, error) {
	directories := append([]string(nil), completed.RemovedSourceDirectories...)
	sort.Slice(directories, func(i, j int) bool {
		if directoryDepth(directories[i]) == directoryDepth(directories[j]) {
			return pathKey(directories[i]) < pathKey(directories[j])
		}
		return directoryDepth(directories[i]) < directoryDepth(directories[j])
	})
	for _, directory := range directories {
		if pathKey(directory) == pathKey(completed.Root) {
			return nil, errors.New("refusing to recreate library root")
		}
		if err := fs.ValidatePath(completed.Root, directory); err != nil {
			return nil, fmt.Errorf("validate removed source directory: %w", err)
		}
		info, err := fs.Lstat(directory)
		if err == nil {
			if !info.IsDir() {
				return nil, fmt.Errorf("removed source path is occupied: %s", filepath.Base(directory))
			}
			continue
		}
		if !os.IsNotExist(err) {
			return nil, err
		}
	}
	return directories, nil
}

func recreateRemovedSourceDirectories(completed Transaction, fs FileSystem) ([]string, error) {
	directories, err := validateRemovedSourceDirectories(completed, fs)
	if err != nil {
		return nil, err
	}
	recreated := []string{}
	for _, directory := range directories {
		info, err := fs.Lstat(directory)
		if err == nil {
			if !info.IsDir() {
				return recreated, fmt.Errorf("removed source path is occupied: %s", filepath.Base(directory))
			}
			continue
		}
		if !os.IsNotExist(err) {
			return recreated, err
		}
		if err := fs.Mkdir(directory, 0755); err != nil {
			return recreated, fmt.Errorf("recreate source directory %s: %w", filepath.Base(directory), err)
		}
		recreated = append(recreated, directory)
	}
	return recreated, nil
}

func PrepareUndo(completed Transaction) (Transaction, error) {
	return PrepareUndoWithFileSystem(completed, DefaultFileSystem())
}

func PrepareUndoWithFileSystem(completed Transaction, fs FileSystem) (Transaction, error) {
	if len(completed.Operations) == 0 {
		return Transaction{}, errors.New("organization transaction has no operations to undo")
	}
	candidates := make([]Candidate, 0, len(completed.Operations))
	for _, operation := range completed.Operations {
		if operation.State != OperationCompleted {
			return Transaction{}, fmt.Errorf(
				"organization operation is not complete: %s",
				filepath.Base(operation.TargetPath),
			)
		}
		candidates = append(candidates, Candidate{
			SourcePath: operation.TargetPath,
			TargetPath: operation.SourcePath,
			Kind:       operation.Kind,
			Group:      operation.Group,
		})
	}
	return PrepareWithFileSystem(completed.Root, candidates, fs)
}

func Undo(completed Transaction, fs FileSystem) (UndoResult, error) {
	reverse, err := PrepareUndoWithFileSystem(completed, fs)
	if err != nil {
		return UndoResult{
			Restored:               []MoveResult{},
			ForwardRecovered:       []MoveResult{},
			RecoveryFailures:       []Operation{},
			LeftoverTemporaryPaths: []string{},
			RecoveryComplete:       true,
			Success:                false,
			Message:                err.Error(),
		}, err
	}
	recreated, err := recreateRemovedSourceDirectories(completed, fs)
	if err != nil {
		cleanupDirectories(recreated, fs)
		leftoverRecreated := remainingDirectories(recreated, fs)
		result := UndoResult{
			Restored:               []MoveResult{},
			ForwardRecovered:       []MoveResult{},
			RecoveryFailures:       []Operation{},
			LeftoverTemporaryPaths: []string{},
			RecreatedDirectories:   leftoverRecreated,
			RecoveryComplete:       len(leftoverRecreated) == 0,
			Success:                false,
		}
		if result.RecoveryComplete {
			result.Message = err.Error()
		} else {
			result.Message = fmt.Sprintf("%s; recreated directory cleanup was incomplete", err.Error())
		}
		return result, err
	}
	execution, executeErr := Execute(&reverse, fs)
	result := UndoResult{
		RecreatedDirectories:   append([]string(nil), recreated...),
		Restored:               append([]MoveResult(nil), execution.Completed...),
		ForwardRecovered:       []MoveResult{},
		RecoveryFailures:       append([]Operation(nil), execution.RollbackFailures...),
		LeftoverTemporaryPaths: append([]string(nil), execution.LeftoverTemporaryPaths...),
		RecoveryComplete:       execution.RollbackComplete,
	}
	if executeErr != nil {
		for _, operation := range reverse.Operations {
			if operation.State == OperationRolledBack {
				result.ForwardRecovered = append(result.ForwardRecovered, MoveResult{
					SourcePath: operation.TargetPath,
					TargetPath: operation.SourcePath,
				})
			}
		}
		if result.RecoveryComplete {
			cleanupDirectories(recreated, fs)
			leftoverRecreated := remainingDirectories(recreated, fs)
			result.RecreatedDirectories = leftoverRecreated
			if len(leftoverRecreated) > 0 {
				result.RecoveryComplete = false
			}
		}
		result.Success = false
		if result.RecoveryComplete {
			if len(result.ForwardRecovered) > 0 || len(execution.CreatedDirectories) > 0 {
				result.Message = "undo failed; original organized state was restored"
			} else {
				result.Message = executeErr.Error()
			}
		} else {
			result.Message = "undo failed and forward recovery was incomplete"
		}
		return result, executeErr
	}

	before := existingDirectories(completed.CreatedDirectories, fs)
	cleanupDirectories(completed.CreatedDirectories, fs)
	after := existingDirectories(completed.CreatedDirectories, fs)
	for _, directory := range completed.CreatedDirectories {
		key := pathKey(directory)
		if before[key] && !after[key] {
			result.RemovedDirectories = append(result.RemovedDirectories, directory)
		}
	}
	result.Success = true
	result.RecoveryComplete = true
	result.Message = "Organization was undone successfully."
	return result, nil
}

func existingDirectories(paths []string, fs FileSystem) map[string]bool {
	existing := make(map[string]bool, len(paths))
	for _, path := range paths {
		if info, err := fs.Lstat(path); err == nil && info.IsDir() {
			existing[pathKey(path)] = true
		}
	}
	return existing
}
