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

func recreateRemovedSourceDirectories(completed Transaction, fs FileSystem) ([]createdDirectoryRecord, error) {
	fs = resolveFileSystem(fs)
	directories, err := validateRemovedSourceDirectories(completed, fs)
	if err != nil {
		return nil, err
	}
	recreated := []createdDirectoryRecord{}
	for _, directory := range directories {
		if err := fs.ValidatePath(completed.Root, directory); err != nil {
			return recreated, fmt.Errorf("validate removed source directory: %w", err)
		}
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
		record, captureErr := captureCreatedDirectoryRecord(completed.Root, directory, fs)
		recreated = append(recreated, record)
		if captureErr != nil {
			return recreated, captureErr
		}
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
		reason := trimTrailingSentenceDot(sanitizeOrganizationError(err))
		if reason == "" {
			reason = "undo could not be prepared"
		}
		return UndoResult{
			Restored:               []MoveResult{},
			ForwardRecovered:       []MoveResult{},
			RecoveryFailures:       []Operation{},
			LeftoverTemporaryPaths: []string{},
			RecoveryComplete:       true,
			Success:                false,
			Message:                fmt.Sprintf("Could not undo file changes (%s). Your organized files remain unchanged.", reason),
		}, err
	}
	recreatedRecords, err := recreateRemovedSourceDirectories(completed, fs)
	if err != nil {
		_, failedRecreated, cleanupWarnings := cleanupOwnedDirectories(completed.Root, recreatedRecords, fs, true)
		result := UndoResult{
			Restored:               []MoveResult{},
			ForwardRecovered:       []MoveResult{},
			RecoveryFailures:       []Operation{},
			LeftoverTemporaryPaths: []string{},
			RecreatedDirectories:   failedRecreated,
			RecoveryComplete:       len(failedRecreated) == 0,
			Success:                false,
		}
		reason := trimTrailingSentenceDot(sanitizeOrganizationError(err))
		if reason == "" {
			reason = "source folders could not be recreated"
		}
		if result.RecoveryComplete {
			result.Message = fmt.Sprintf("Could not undo file changes (%s). No files were moved.", reason)
		} else {
			result.Message = fmt.Sprintf("Could not undo file changes (%s); recreated directory cleanup was incomplete.", reason)
		}
		if len(cleanupWarnings) > 0 {
			result.Message = fmt.Sprintf("%s (%s)", result.Message, sanitizeDirectoryCleanupWarnings(cleanupWarnings))
		}
		return result, err
	}
	execution, executeErr := executeTransaction(&reverse, fs, false)
	result := UndoResult{
		RecreatedDirectories:   recordPaths(recreatedRecords),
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
		cleanupWarnings := []string{}
		leftoverRecreated := []string{}
		if result.RecoveryComplete {
			_, leftoverRecreated, cleanupWarnings = cleanupOwnedDirectories(completed.Root, recreatedRecords, fs, true)
			result.RecreatedDirectories = leftoverRecreated
			if len(leftoverRecreated) > 0 {
				result.RecoveryComplete = false
			}
		}
		result.Success = false
		reason := trimTrailingSentenceDot(sanitizeOrganizationError(executeErr))
		if reason == "" {
			reason = "file changes could not be undone"
		}
		if result.RecoveryComplete {
			if len(result.ForwardRecovered) > 0 || len(execution.CreatedDirectories) > 0 {
				result.Message = fmt.Sprintf("Could not undo file changes (%s). Your organized files were restored.", reason)
			} else {
				result.Message = fmt.Sprintf("Could not undo file changes (%s). Your organized files remain unchanged.", reason)
			}
		} else if len(leftoverRecreated) > 0 && len(result.RecoveryFailures) == 0 && len(result.LeftoverTemporaryPaths) == 0 {
			result.Message = fmt.Sprintf("Could not undo file changes (%s); recreated directory cleanup was incomplete.", reason)
		} else {
			detail := formatIncompleteRecoveryDetail(result.RecoveryFailures, result.LeftoverTemporaryPaths)
			result.Message = fmt.Sprintf("Could not undo file changes (%s), and recovery was incomplete%s.", reason, detail)
		}
		if len(cleanupWarnings) > 0 {
			result.Message = fmt.Sprintf("%s (%s)", result.Message, sanitizeDirectoryCleanupWarnings(cleanupWarnings))
		}
		return result, executeErr
	}

	removed, _, cleanupWarnings := cleanupOwnedDirectories(completed.Root, transactionDirectoryRecords(&completed), fs, true)
	result.RemovedDirectories = removed
	result.Success = true
	result.RecoveryComplete = true
	result.Message = "Organization was undone successfully."
	if len(cleanupWarnings) > 0 {
		result.Message = fmt.Sprintf("%s (%s)", result.Message, sanitizeDirectoryCleanupWarnings(cleanupWarnings))
	}
	return result, nil
}
