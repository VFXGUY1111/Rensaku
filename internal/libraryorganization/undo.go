package libraryorganization

import (
	"errors"
	"fmt"
	"path/filepath"
)

type UndoResult struct {
	Restored               []MoveResult `json:"restored"`
	ForwardRecovered       []MoveResult `json:"forwardRecovered"`
	RecoveryFailures       []Operation  `json:"recoveryFailures"`
	LeftoverTemporaryPaths []string     `json:"leftoverTemporaryPaths"`
	RecoveryComplete       bool         `json:"recoveryComplete"`
	RemovedDirectories     []string     `json:"removedDirectories"`
	Success                bool         `json:"success"`
	Message                string       `json:"message"`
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
		return UndoResult{}, err
	}
	execution, executeErr := Execute(&reverse, fs)
	result := UndoResult{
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
		result.Success = false
		if result.RecoveryComplete {
			result.Message = "undo failed; original organized state was restored"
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
