package libraryorganization

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

const temporaryPathAttempts = 1000

func createDirectories(transaction *Transaction, fs FileSystem) error {
	parents := map[string]string{}
	for _, operation := range transaction.Operations {
		if err := fs.ValidatePath(transaction.Root, operation.TargetPath); err != nil {
			return fmt.Errorf("unsafe target path: %w", err)
		}
		parent := filepath.Clean(filepath.Dir(operation.TargetPath))
		relative, err := filepath.Rel(transaction.Root, parent)
		if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(os.PathSeparator)) {
			return errors.New("target parent must stay inside the selected library root")
		}
		current := transaction.Root
		for _, part := range strings.Split(relative, string(os.PathSeparator)) {
			if part == "" || part == "." {
				continue
			}
			current = filepath.Join(current, part)
			parents[pathKey(current)] = current
		}
	}
	ordered := make([]string, 0, len(parents))
	for _, value := range parents {
		ordered = append(ordered, value)
	}
	sort.Slice(ordered, func(i, j int) bool {
		leftDepth := strings.Count(filepath.Clean(ordered[i]), string(os.PathSeparator))
		rightDepth := strings.Count(filepath.Clean(ordered[j]), string(os.PathSeparator))
		if leftDepth == rightDepth {
			return pathKey(ordered[i]) < pathKey(ordered[j])
		}
		return leftDepth < rightDepth
	})
	for _, directory := range ordered {
		if err := fs.ValidatePath(transaction.Root, directory); err != nil {
			return fmt.Errorf("unsafe destination directory: %w", err)
		}
		info, err := fs.Lstat(directory)
		if err == nil {
			if !info.IsDir() {
				return fmt.Errorf("destination path is not a directory: %s", filepath.Base(directory))
			}
			continue
		}
		if !os.IsNotExist(err) {
			return err
		}
		if err := fs.Mkdir(directory, 0755); err != nil {
			return err
		}
		transaction.CreatedDirectories = append(transaction.CreatedDirectories, directory)
	}
	return nil
}

func cleanupDirectories(created []string, fs FileSystem) {
	for index := len(created) - 1; index >= 0; index-- {
		_ = fs.Remove(created[index])
	}
}

func remainingDirectories(paths []string, fs FileSystem) []string {
	remaining := []string{}
	for _, path := range paths {
		if _, err := fs.Lstat(path); err == nil || !os.IsNotExist(err) {
			remaining = append(remaining, path)
		}
	}
	return remaining
}

func directoryDepth(path string) int {
	return strings.Count(filepath.Clean(path), string(os.PathSeparator))
}
func sourceDirectoryCleanupCandidates(transaction *Transaction) []string {
	candidates := map[string]string{}
	protected := map[string]bool{pathKey(transaction.Root): true}
	for _, op := range transaction.Operations {
		for current := filepath.Clean(filepath.Dir(op.TargetPath)); ; current = filepath.Dir(current) {
			protected[pathKey(current)] = true
			if pathKey(current) == pathKey(transaction.Root) || filepath.Dir(current) == current {
				break
			}
		}
	}
	for _, op := range transaction.Operations {
		for current := filepath.Clean(filepath.Dir(op.SourcePath)); ; current = filepath.Dir(current) {
			if pathKey(current) == pathKey(transaction.Root) || filepath.Dir(current) == current {
				break
			}
			if !protected[pathKey(current)] {
				candidates[pathKey(current)] = current
			}
		}
	}
	ordered := make([]string, 0, len(candidates))
	for _, d := range candidates {
		ordered = append(ordered, d)
	}
	sort.Slice(ordered, func(i, j int) bool {
		if directoryDepth(ordered[i]) == directoryDepth(ordered[j]) {
			return pathKey(ordered[i]) < pathKey(ordered[j])
		}
		return directoryDepth(ordered[i]) > directoryDepth(ordered[j])
	})
	return ordered
}
func cleanupEmptySourceDirectories(transaction *Transaction, fs FileSystem) []string {
	warnings := []string{}
	for _, directory := range sourceDirectoryCleanupCandidates(transaction) {
		if err := fs.ValidatePath(transaction.Root, directory); err != nil {
			warnings = append(warnings, fmt.Sprintf("skip unsafe source directory %s: %v", filepath.Base(directory), err))
			continue
		}
		entries, err := fs.ReadDir(directory)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			warnings = append(warnings, fmt.Sprintf("inspect source directory %s: %v", filepath.Base(directory), err))
			continue
		}
		if len(entries) != 0 {
			continue
		}
		if err := fs.Remove(directory); err != nil {
			warnings = append(warnings, fmt.Sprintf("remove empty source directory %s: %v", filepath.Base(directory), err))
			continue
		}
		transaction.RemovedSourceDirectories = append(transaction.RemovedSourceDirectories, directory)
	}
	return warnings
}

func uniqueTemporaryPath(transaction *Transaction, index int, fs FileSystem) (string, error) {
	for attempt := 0; attempt < temporaryPathAttempts; attempt++ {
		path := filepath.Join(transaction.Root, fmt.Sprintf(".aniloom-transaction-%s-%d-%d.tmp", transaction.ID, index, attempt))
		if _, err := fs.Lstat(path); os.IsNotExist(err) {
			transaction.OwnedTemporaryPaths = append(transaction.OwnedTemporaryPaths, path)
			return path, nil
		} else if err != nil {
			return "", err
		}
	}
	return "", errors.New("could not allocate a temporary transaction path")
}

func leftoverTemporaryPaths(transaction *Transaction, fs FileSystem) []string {
	leftovers := []string{}
	for _, path := range transaction.OwnedTemporaryPaths {
		if _, err := fs.Lstat(path); err == nil {
			leftovers = append(leftovers, path)
		}
	}
	return leftovers
}

func validateFreshTransaction(transaction *Transaction, fs FileSystem) error {
	if transaction == nil {
		return errors.New("organization transaction is required")
	}
	if transaction.Executed {
		return errors.New("organization transaction has already been executed")
	}
	if strings.TrimSpace(transaction.ID) == "" {
		return errors.New("organization transaction has no identity")
	}
	if len(transaction.Operations) == 0 {
		return errors.New("organization transaction has no operations")
	}
	if len(transaction.CreatedDirectories) != 0 || len(transaction.RemovedSourceDirectories) != 0 || len(transaction.OwnedTemporaryPaths) != 0 {
		return errors.New("organization transaction has already started")
	}
	validatedRoot, err := fs.ValidateRoot(transaction.Root)
	if err != nil {
		return fmt.Errorf("revalidate library root: %w", err)
	}
	if pathKey(validatedRoot) != pathKey(transaction.Root) {
		return errors.New("library root changed after preparation")
	}
	for index := range transaction.Operations {
		operation := &transaction.Operations[index]
		if operation.State != OperationPlanned || operation.TemporaryPath != "" {
			return fmt.Errorf("organization operation has already started: %s", filepath.Base(operation.SourcePath))
		}
		if err := fs.ValidatePath(transaction.Root, operation.SourcePath); err != nil {
			operation.State = OperationRevalidationFailed
			operation.FailurePhase = "revalidation"
			operation.FailureError = err.Error()
			operation.Error = err.Error()
			return fmt.Errorf("unsafe source path: %w", err)
		}
		if err := fs.ValidatePath(transaction.Root, operation.TargetPath); err != nil {
			operation.State = OperationRevalidationFailed
			operation.FailurePhase = "revalidation"
			operation.FailureError = err.Error()
			operation.Error = err.Error()
			return fmt.Errorf("unsafe target path: %w", err)
		}
		info, err := fs.Lstat(operation.SourcePath)
		if err != nil {
			operation.State = OperationRevalidationFailed
			operation.FailurePhase = "revalidation"
			operation.FailureError = err.Error()
			operation.Error = err.Error()
			return fmt.Errorf("source is unavailable: %s: %w", filepath.Base(operation.SourcePath), err)
		}
		if !info.Mode().IsRegular() {
			operation.State = OperationRevalidationFailed
			operation.FailurePhase = "revalidation"
			operation.FailureError = "source is not a regular file"
			operation.Error = operation.FailureError
			return fmt.Errorf("source is not a regular file: %s", filepath.Base(operation.SourcePath))
		}
	}
	return nil
}

func Rollback(transaction *Transaction, fs FileSystem) Result {
	result := Result{RolledBack: []string{}, RollbackFailures: []Operation{}, CreatedDirectories: append([]string(nil), transaction.CreatedDirectories...)}
	completedTargets := make(map[string]bool)
	for index := range transaction.Operations {
		if transaction.Operations[index].State == OperationCompleted {
			completedTargets[pathKey(transaction.Operations[index].TargetPath)] = true
		}
	}

	// Completed targets must be vacated before any source is restored. This two-phase
	// recovery is required for swaps and longer source/target cycles.
	for index := len(transaction.Operations) - 1; index >= 0; index-- {
		operation := &transaction.Operations[index]
		if operation.State != OperationCompleted {
			continue
		}
		// Do not vacate a completed target when its original source has been
		// recreated by an external actor. Preserving both files is safer than
		// moving the completed target into a recovery artifact that cannot be
		// restored.
		if _, err := fs.Lstat(operation.SourcePath); err == nil {
			if !completedTargets[pathKey(operation.SourcePath)] {
				operation.State = OperationRollbackFailed
				operation.RecoveryFailurePhase = "rollback-restore"
				operation.RecoveryFailureError = "rollback destination is occupied"
				operation.Error = operation.RecoveryFailureError
				result.RollbackFailures = append(result.RollbackFailures, *operation)
				continue
			}
		} else if !os.IsNotExist(err) {
			operation.State = OperationRollbackFailed
			operation.RecoveryFailurePhase = "rollback-restore"
			operation.RecoveryFailureError = err.Error()
			operation.Error = err.Error()
			result.RollbackFailures = append(result.RollbackFailures, *operation)
			continue
		}
		recoveryPath, err := uniqueTemporaryPath(transaction, len(transaction.Operations)+index, fs)
		if err != nil {
			operation.State = OperationRollbackFailed
			operation.RecoveryFailurePhase = "rollback-restage"
			operation.RecoveryFailureError = err.Error()
			operation.Error = err.Error()
			result.RollbackFailures = append(result.RollbackFailures, *operation)
			continue
		}
		if err := fs.Rename(operation.TargetPath, recoveryPath); err != nil {
			operation.State = OperationRollbackFailed
			operation.RecoveryFailurePhase = "rollback-restage"
			operation.RecoveryFailureError = err.Error()
			operation.Error = err.Error()
			result.RollbackFailures = append(result.RollbackFailures, *operation)
			continue
		}
		operation.TemporaryPath = recoveryPath
		operation.State = OperationStaged
	}

	for index := len(transaction.Operations) - 1; index >= 0; index-- {
		operation := &transaction.Operations[index]
		if operation.State != OperationStaged && operation.State != OperationFinalizeFailed {
			continue
		}
		if _, err := fs.Lstat(operation.SourcePath); err == nil {
			operation.State = OperationRollbackFailed
			operation.RecoveryFailurePhase = "rollback-restore"
			operation.RecoveryFailureError = "rollback destination is occupied"
			operation.Error = operation.RecoveryFailureError
			result.RollbackFailures = append(result.RollbackFailures, *operation)
			continue
		} else if !os.IsNotExist(err) {
			operation.State = OperationRollbackFailed
			operation.RecoveryFailurePhase = "rollback-restore"
			operation.RecoveryFailureError = err.Error()
			operation.Error = err.Error()
			result.RollbackFailures = append(result.RollbackFailures, *operation)
			continue
		}
		if err := fs.Rename(operation.TemporaryPath, operation.SourcePath); err != nil {
			operation.State = OperationRollbackFailed
			operation.RecoveryFailurePhase = "rollback-restore"
			operation.RecoveryFailureError = err.Error()
			operation.Error = err.Error()
			result.RollbackFailures = append(result.RollbackFailures, *operation)
			continue
		}
		operation.State = OperationRolledBack
		operation.Error = ""
		result.RolledBack = append(result.RolledBack, operation.SourcePath)
	}
	cleanupDirectories(transaction.CreatedDirectories, fs)
	result.LeftoverTemporaryPaths = leftoverTemporaryPaths(transaction, fs)
	result.RollbackComplete = len(result.RollbackFailures) == 0 && len(result.LeftoverTemporaryPaths) == 0
	result.Success = result.RollbackComplete
	if result.RollbackComplete {
		result.Message = "organization transaction was rolled back"
	} else {
		result.Message = "organization transaction rollback was incomplete"
	}
	return result
}

func failedExecution(transaction *Transaction, fs FileSystem, err error) (Result, error) {
	rollback := Rollback(transaction, fs)
	rollback.Success = false
	if rollback.RollbackComplete {
		rollback.Message = "organization transaction failed; rollback completed"
	} else {
		rollback.Message = "organization transaction failed; rollback was incomplete"
	}
	return rollback, err
}

func Execute(transaction *Transaction, fs FileSystem) (Result, error) {
	result := Result{Completed: []MoveResult{}, RolledBack: []string{}, RollbackFailures: []Operation{}}
	if err := validateFreshTransaction(transaction, fs); err != nil {
		result.Success = false
		result.RollbackComplete = true
		result.Message = err.Error()
		return result, err
	}
	transaction.Executed = true
	if err := createDirectories(transaction, fs); err != nil {
		created := append([]string(nil), transaction.CreatedDirectories...)
		cleanupDirectories(created, fs)
		leftoverDirs := remainingDirectories(created, fs)
		transaction.CreatedDirectories = leftoverDirs
		result.CreatedDirectories = leftoverDirs
		result.Success = false
		if len(leftoverDirs) == 0 {
			result.RollbackComplete = true
			result.Message = err.Error()
		} else {
			result.RollbackComplete = false
			result.Message = fmt.Sprintf("%s; created directory cleanup was incomplete", err.Error())
		}
		return result, err
	}
	result.CreatedDirectories = append([]string(nil), transaction.CreatedDirectories...)

	for index := range transaction.Operations {
		operation := &transaction.Operations[index]
		if err := fs.ValidatePath(transaction.Root, operation.SourcePath); err != nil {
			operation.State = OperationRevalidationFailed
			operation.FailurePhase = "revalidation"
			operation.FailureError = err.Error()
			operation.Error = err.Error()
			return failedExecution(transaction, fs, fmt.Errorf("revalidate source %s: %w", filepath.Base(operation.SourcePath), err))
		}
		info, err := fs.Lstat(operation.SourcePath)
		if err != nil || !info.Mode().IsRegular() {
			operation.State = OperationRevalidationFailed
			if err != nil {
				operation.Error = err.Error()
			} else {
				operation.FailurePhase = "revalidation"
				operation.FailureError = "source is not a regular file"
				operation.Error = operation.FailureError
			}
			return failedExecution(transaction, fs, fmt.Errorf("source changed before staging: %s", filepath.Base(operation.SourcePath)))
		}
		temporaryPath, err := uniqueTemporaryPath(transaction, index, fs)
		if err != nil {
			operation.State = OperationStageFailed
			operation.FailurePhase = "staging"
			operation.FailureError = err.Error()
			operation.Error = err.Error()
			return failedExecution(transaction, fs, err)
		}
		operation.TemporaryPath = temporaryPath
		if err := fs.Rename(operation.SourcePath, operation.TemporaryPath); err != nil {
			operation.State = OperationStageFailed
			operation.FailurePhase = "staging"
			operation.FailureError = err.Error()
			operation.Error = err.Error()
			return failedExecution(transaction, fs, fmt.Errorf("stage %s: %w", filepath.Base(operation.SourcePath), err))
		}
		operation.State = OperationStaged
	}

	for index := range transaction.Operations {
		operation := &transaction.Operations[index]
		if err := fs.ValidatePath(transaction.Root, operation.TargetPath); err != nil {
			operation.State = OperationFinalizeFailed
			operation.FailurePhase = "finalization"
			operation.FailureError = err.Error()
			operation.Error = err.Error()
			return failedExecution(transaction, fs, fmt.Errorf("revalidate target %s: %w", filepath.Base(operation.TargetPath), err))
		}
		if _, err := fs.Lstat(operation.TargetPath); err == nil {
			operation.State = OperationFinalizeFailed
			operation.FailurePhase = "finalization"
			operation.FailureError = "final target became occupied"
			operation.Error = operation.FailureError
			return failedExecution(transaction, fs, errors.New(operation.Error))
		} else if !os.IsNotExist(err) {
			operation.State = OperationFinalizeFailed
			operation.FailurePhase = "finalization"
			operation.FailureError = err.Error()
			operation.Error = err.Error()
			return failedExecution(transaction, fs, err)
		}
		if err := fs.Rename(operation.TemporaryPath, operation.TargetPath); err != nil {
			operation.State = OperationFinalizeFailed
			operation.FailurePhase = "finalization"
			operation.FailureError = err.Error()
			operation.Error = err.Error()
			return failedExecution(transaction, fs, fmt.Errorf("finalize %s: %w", filepath.Base(operation.TargetPath), err))
		}
		operation.State = OperationCompleted
		operation.Error = ""
		result.Completed = append(result.Completed, MoveResult{SourcePath: operation.SourcePath, TargetPath: operation.TargetPath})
	}
	result.SourceCleanupWarnings = cleanupEmptySourceDirectories(transaction, fs)
	result.RemovedSourceDirectories = append([]string(nil), transaction.RemovedSourceDirectories...)
	result.Success = true
	result.RollbackComplete = false
	result.Message = "Organization completed successfully."
	return result, nil
}
