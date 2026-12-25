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
		record, captureErr := captureCreatedDirectoryRecord(transaction.Root, directory, fs)
		transaction.CreatedDirectories = append(transaction.CreatedDirectories, directory)
		transaction.createdDirectoryRecords = append(transaction.createdDirectoryRecords, record)
		if captureErr != nil {
			return captureErr
		}
	}
	return nil
}

func resolveFileSystem(fs FileSystem) FileSystem {
	defaults := DefaultFileSystem()
	if fs.Rename == nil {
		fs.Rename = defaults.Rename
	}
	if fs.Lstat == nil {
		fs.Lstat = defaults.Lstat
	}
	if fs.Mkdir == nil {
		fs.Mkdir = defaults.Mkdir
	}
	if fs.Remove == nil {
		fs.Remove = defaults.Remove
	}
	if fs.ReadDir == nil {
		fs.ReadDir = defaults.ReadDir
	}
	if fs.ValidateRoot == nil {
		fs.ValidateRoot = defaults.ValidateRoot
	}
	if fs.ValidatePath == nil {
		fs.ValidatePath = defaults.ValidatePath
	}
	return fs
}

func captureCreatedDirectoryRecord(root, directory string, fs FileSystem) (createdDirectoryRecord, error) {
	fs = resolveFileSystem(fs)
	info, err := fs.Lstat(directory)
	if err != nil {
		// Preserve the path without recorded ownership so cleanup fails closed.
		return createdDirectoryRecord{path: directory}, fmt.Errorf("capture created directory identity for %s: %w", filepath.Base(directory), err)
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return createdDirectoryRecord{path: directory}, fmt.Errorf("created directory became unsafe: %s", filepath.Base(directory))
	}
	if err := fs.ValidatePath(root, directory); err != nil {
		return createdDirectoryRecord{path: directory}, fmt.Errorf("verify created directory %s: %w", filepath.Base(directory), err)
	}
	if !info.IsDir() {
		return createdDirectoryRecord{path: directory}, fmt.Errorf("created path is not a folder: %s", filepath.Base(directory))
	}
	// Eagerly populate cached file identity on Windows before any external replacement.
	_ = os.SameFile(info, info)
	return createdDirectoryRecord{path: directory, info: info}, nil
}

func recordPaths(records []createdDirectoryRecord) []string {
	if len(records) == 0 {
		return nil
	}
	paths := make([]string, len(records))
	for i, record := range records {
		paths[i] = record.path
	}
	return paths
}

func filterRecordsByPaths(records []createdDirectoryRecord, keepPaths []string) []createdDirectoryRecord {
	if len(keepPaths) == 0 {
		return nil
	}
	keep := make(map[string]bool, len(keepPaths))
	for _, p := range keepPaths {
		keep[pathKey(p)] = true
	}
	filtered := make([]createdDirectoryRecord, 0, len(keepPaths))
	for _, rec := range records {
		if keep[pathKey(rec.path)] {
			filtered = append(filtered, rec)
		}
	}
	return filtered
}

func formatDirectoryCleanupWarnings(warnings []string) string {
	if len(warnings) == 0 {
		return ""
	}
	return "directory cleanup warnings: " + strings.Join(warnings, "; ")
}

func transactionDirectoryRecords(transaction *Transaction) []createdDirectoryRecord {
	if len(transaction.createdDirectoryRecords) > 0 {
		records := make([]createdDirectoryRecord, len(transaction.createdDirectoryRecords))
		copy(records, transaction.createdDirectoryRecords)
		return records
	}
	if len(transaction.CreatedDirectories) == 0 {
		return nil
	}
	records := make([]createdDirectoryRecord, len(transaction.CreatedDirectories))
	for i, path := range transaction.CreatedDirectories {
		records[i] = createdDirectoryRecord{path: path}
	}
	return records
}

func validateDirectoryAncestors(validatedRoot, absTarget string, fs FileSystem) (bool, bool, string) {
	relative, relErr := filepath.Rel(validatedRoot, absTarget)
	if relErr != nil || relative == "." || relative == ".." || strings.HasPrefix(relative, ".."+string(os.PathSeparator)) {
		return false, false, fmt.Sprintf("skip directory outside selected library root: %s", absTarget)
	}
	current := validatedRoot
	parts := strings.Split(relative, string(os.PathSeparator))
	for _, part := range parts[:len(parts)-1] {
		if part == "" || part == "." {
			continue
		}
		current = filepath.Join(current, part)
		info, err := fs.Lstat(current)
		if os.IsNotExist(err) {
			return true, false, ""
		}
		if err != nil {
			return false, true, fmt.Sprintf("inspect parent directory %s: %v", current, err)
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return false, false, fmt.Sprintf("skip cleanup under unsafe path %s: path cannot traverse a symbolic link, junction, or reparse point", absTarget)
		}
		if err := fs.ValidatePath(validatedRoot, current); err != nil {
			return false, false, fmt.Sprintf("skip cleanup under unsafe path %s: %v", absTarget, err)
		}
		if !info.IsDir() {
			return false, false, fmt.Sprintf("skip cleanup under non-folder parent %s", current)
		}
	}
	return false, false, ""
}

// cleanupOwnedDirectories mitigates TOCTOU races with path-based validation and os.SameFile
// ownership checks; it does not provide kernel-atomic directory-handle containment.
func cleanupOwnedDirectories(root string, records []createdDirectoryRecord, fs FileSystem, requireOwnership bool) (removed []string, failed []string, warnings []string) {
	if len(records) == 0 {
		return nil, nil, nil
	}
	fs = resolveFileSystem(fs)
	removed = []string{}
	failed = []string{}
	warnings = []string{}

	for index := len(records) - 1; index >= 0; index-- {
		rec := records[index]
		cleanPath := filepath.Clean(rec.path)
		if strings.TrimSpace(cleanPath) == "" || cleanPath == "." {
			continue
		}
		validatedRoot, rootErr := fs.ValidateRoot(strings.TrimSpace(root))
		if rootErr != nil {
			warnings = append(warnings, fmt.Sprintf("skip unsafe cleanup root for %s: %v", cleanPath, rootErr))
			continue
		}
		absTarget, absErr := filepath.Abs(cleanPath)
		if absErr != nil {
			failed = append(failed, cleanPath)
			warnings = append(warnings, fmt.Sprintf("inspect created directory %s: %v", cleanPath, absErr))
			continue
		}
		missingParent, ancFailed, ancWarning := validateDirectoryAncestors(validatedRoot, absTarget, fs)
		if missingParent {
			continue
		}
		if ancWarning != "" {
			if ancFailed {
				failed = append(failed, cleanPath)
			}
			warnings = append(warnings, ancWarning)
			continue
		}

		curInfo, statErr := fs.Lstat(absTarget)
		if os.IsNotExist(statErr) {
			continue
		}
		if statErr != nil {
			failed = append(failed, cleanPath)
			warnings = append(warnings, fmt.Sprintf("inspect created directory %s: %v", cleanPath, statErr))
			continue
		}
		if curInfo.Mode()&os.ModeSymlink != 0 {
			warnings = append(warnings, fmt.Sprintf("skip unowned or unsafe path %s: path cannot traverse a symbolic link, junction, or reparse point", cleanPath))
			continue
		}
		if valErr := fs.ValidatePath(validatedRoot, absTarget); valErr != nil {
			warnings = append(warnings, fmt.Sprintf("skip unowned or unsafe path %s: %v", cleanPath, valErr))
			continue
		}
		if !curInfo.IsDir() {
			warnings = append(warnings, fmt.Sprintf("skip non-folder path at %s", cleanPath))
			continue
		}
		if requireOwnership {
			if rec.info == nil {
				failed = append(failed, cleanPath)
				warnings = append(warnings, fmt.Sprintf("skip directory without recorded ownership %s", cleanPath))
				continue
			}
			if !os.SameFile(rec.info, curInfo) {
				warnings = append(warnings, fmt.Sprintf("skip replaced directory %s", cleanPath))
				continue
			}
		}

		entries, readErr := fs.ReadDir(absTarget)
		if os.IsNotExist(readErr) {
			continue
		}
		if readErr != nil {
			failed = append(failed, cleanPath)
			warnings = append(warnings, fmt.Sprintf("inspect created directory %s: %v", cleanPath, readErr))
			continue
		}
		if len(entries) != 0 {
			continue
		}
		if rmErr := fs.Remove(absTarget); rmErr != nil {
			if os.IsNotExist(rmErr) {
				continue
			}
			if postEntries, postErr := fs.ReadDir(absTarget); postErr == nil && len(postEntries) != 0 {
				continue
			}
			failed = append(failed, cleanPath)
			warnings = append(warnings, fmt.Sprintf("remove empty directory %s: %v", cleanPath, rmErr))
			continue
		}
		removed = append(removed, cleanPath)
	}
	return removed, failed, warnings
}

func cleanupDirectories(created []string, fs FileSystem) {
	for index := len(created) - 1; index >= 0; index-- {
		cleanPath := filepath.Clean(created[index])
		if strings.TrimSpace(cleanPath) == "" || cleanPath == "." {
			continue
		}
		parentRoot := filepath.Dir(cleanPath)
		_, _, _ = cleanupOwnedDirectories(parentRoot, []createdDirectoryRecord{{path: cleanPath}}, fs, false)
	}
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
	fs = resolveFileSystem(fs)
	warnings := []string{}
	for _, directory := range sourceDirectoryCleanupCandidates(transaction) {
		validatedRoot, rootErr := fs.ValidateRoot(transaction.Root)
		if rootErr != nil {
			warnings = append(warnings, fmt.Sprintf("skip unsafe source cleanup root for %s: %v", filepath.Base(directory), rootErr))
			continue
		}
		absTarget, absErr := filepath.Abs(filepath.Clean(directory))
		if absErr != nil {
			warnings = append(warnings, fmt.Sprintf("inspect source directory %s: %v", filepath.Base(directory), absErr))
			continue
		}
		missingParent, _, ancWarning := validateDirectoryAncestors(validatedRoot, absTarget, fs)
		if missingParent {
			continue
		}
		if ancWarning != "" {
			warnings = append(warnings, ancWarning)
			continue
		}
		info, statErr := fs.Lstat(absTarget)
		if os.IsNotExist(statErr) {
			continue
		}
		if statErr != nil {
			warnings = append(warnings, fmt.Sprintf("inspect source directory %s: %v", filepath.Base(directory), statErr))
			continue
		}
		if info.Mode()&os.ModeSymlink != 0 {
			warnings = append(warnings, fmt.Sprintf("skip unsafe source directory %s: path cannot traverse a symbolic link, junction, or reparse point", filepath.Base(directory)))
			continue
		}
		if err := fs.ValidatePath(validatedRoot, absTarget); err != nil {
			warnings = append(warnings, fmt.Sprintf("skip unsafe source directory %s: %v", filepath.Base(directory), err))
			continue
		}
		if !info.IsDir() {
			warnings = append(warnings, fmt.Sprintf("skip non-folder source path %s", filepath.Base(directory)))
			continue
		}
		entries, err := fs.ReadDir(absTarget)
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
		if err := fs.Remove(absTarget); err != nil {
			if os.IsNotExist(err) {
				continue
			}
			if postEntries, postErr := fs.ReadDir(absTarget); postErr == nil && len(postEntries) != 0 {
				continue
			}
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
	fs = resolveFileSystem(fs)
	leftovers := []string{}
	for _, path := range transaction.OwnedTemporaryPaths {
		if _, err := fs.Lstat(path); err == nil || !os.IsNotExist(err) {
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
	fs = resolveFileSystem(fs)
	result := Result{RolledBack: []string{}, RollbackFailures: []Operation{}, CreatedDirectories: append([]string(nil), transaction.CreatedDirectories...)}
	validatedRoot, rootErr := fs.ValidateRoot(transaction.Root)
	if rootErr != nil {
		for index := len(transaction.Operations) - 1; index >= 0; index-- {
			operation := &transaction.Operations[index]
			if operation.State != OperationCompleted && operation.State != OperationStaged && operation.State != OperationFinalizeFailed {
				continue
			}
			operation.State = OperationRollbackFailed
			operation.RecoveryFailurePhase = "rollback-revalidation"
			operation.RecoveryFailureError = fmt.Sprintf("revalidate library root: %v", rootErr)
			operation.Error = operation.RecoveryFailureError
			result.RollbackFailures = append(result.RollbackFailures, *operation)
		}
	} else {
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
			if err := fs.ValidatePath(validatedRoot, operation.TargetPath); err != nil {
				operation.State = OperationRollbackFailed
				operation.RecoveryFailurePhase = "rollback-restage"
				operation.RecoveryFailureError = fmt.Sprintf("unsafe rollback target path: %v", err)
				operation.Error = operation.RecoveryFailureError
				result.RollbackFailures = append(result.RollbackFailures, *operation)
				continue
			}
			if err := fs.ValidatePath(validatedRoot, operation.SourcePath); err != nil {
				operation.State = OperationRollbackFailed
				operation.RecoveryFailurePhase = "rollback-restore"
				operation.RecoveryFailureError = fmt.Sprintf("unsafe rollback source path: %v", err)
				operation.Error = operation.RecoveryFailureError
				result.RollbackFailures = append(result.RollbackFailures, *operation)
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
			if err := fs.ValidatePath(validatedRoot, recoveryPath); err != nil {
				operation.State = OperationRollbackFailed
				operation.RecoveryFailurePhase = "rollback-restage"
				operation.RecoveryFailureError = fmt.Sprintf("unsafe rollback temporary path: %v", err)
				operation.Error = operation.RecoveryFailureError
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
			if err := fs.ValidatePath(validatedRoot, operation.TemporaryPath); err != nil {
				operation.State = OperationRollbackFailed
				operation.RecoveryFailurePhase = "rollback-restore"
				operation.RecoveryFailureError = fmt.Sprintf("unsafe rollback temporary path: %v", err)
				operation.Error = operation.RecoveryFailureError
				result.RollbackFailures = append(result.RollbackFailures, *operation)
				continue
			}
			if err := fs.ValidatePath(validatedRoot, operation.SourcePath); err != nil {
				operation.State = OperationRollbackFailed
				operation.RecoveryFailurePhase = "rollback-restore"
				operation.RecoveryFailureError = fmt.Sprintf("unsafe rollback source path: %v", err)
				operation.Error = operation.RecoveryFailureError
				result.RollbackFailures = append(result.RollbackFailures, *operation)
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
	}
	records := transactionDirectoryRecords(transaction)
	_, failedDirs, cleanupWarnings := cleanupOwnedDirectories(transaction.Root, records, fs, true)
	transaction.CreatedDirectories = failedDirs
	transaction.createdDirectoryRecords = filterRecordsByPaths(records, failedDirs)
	result.CreatedDirectories = append([]string(nil), failedDirs...)
	result.LeftoverTemporaryPaths = leftoverTemporaryPaths(transaction, fs)
	result.RollbackComplete = len(result.RollbackFailures) == 0 && len(result.LeftoverTemporaryPaths) == 0
	result.Success = result.RollbackComplete
	if result.RollbackComplete {
		result.Message = "organization transaction was rolled back"
	} else {
		result.Message = "organization transaction rollback was incomplete"
	}
	if len(cleanupWarnings) > 0 {
		result.Message = fmt.Sprintf("%s (%s)", result.Message, formatDirectoryCleanupWarnings(cleanupWarnings))
	}
	return result
}

func failedExecution(transaction *Transaction, fs FileSystem, err error) (Result, error) {
	rollback := Rollback(transaction, fs)
	rollback.Success = false
	warningSuffix := ""
	if idx := strings.Index(rollback.Message, " (directory cleanup warnings: "); idx >= 0 {
		warningSuffix = rollback.Message[idx:]
	}
	if rollback.RollbackComplete {
		rollback.Message = "organization transaction failed; rollback completed"
	} else {
		rollback.Message = "organization transaction failed; rollback was incomplete"
	}
	rollback.Message += warningSuffix
	return rollback, err
}

func Execute(transaction *Transaction, fs FileSystem) (Result, error) {
	return executeTransaction(transaction, fs, true)
}

func executeTransaction(transaction *Transaction, fs FileSystem, cleanEmptySources bool) (Result, error) {
	fs = resolveFileSystem(fs)
	result := Result{Completed: []MoveResult{}, RolledBack: []string{}, RollbackFailures: []Operation{}}
	if err := validateFreshTransaction(transaction, fs); err != nil {
		result.Success = false
		result.RollbackComplete = true
		result.Message = err.Error()
		return result, err
	}
	transaction.Executed = true
	if err := createDirectories(transaction, fs); err != nil {
		records := transactionDirectoryRecords(transaction)
		_, failedDirs, cleanupWarnings := cleanupOwnedDirectories(transaction.Root, records, fs, true)
		transaction.CreatedDirectories = failedDirs
		transaction.createdDirectoryRecords = filterRecordsByPaths(records, failedDirs)
		result.CreatedDirectories = append([]string(nil), failedDirs...)
		result.Success = false
		if len(failedDirs) == 0 {
			result.RollbackComplete = true
			result.Message = err.Error()
		} else {
			result.RollbackComplete = false
			result.Message = fmt.Sprintf("%s; created directory cleanup was incomplete", err.Error())
		}
		if len(cleanupWarnings) > 0 {
			result.Message = fmt.Sprintf("%s (%s)", result.Message, formatDirectoryCleanupWarnings(cleanupWarnings))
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
	if cleanEmptySources {
		result.SourceCleanupWarnings = cleanupEmptySourceDirectories(transaction, fs)
		result.RemovedSourceDirectories = append([]string(nil), transaction.RemovedSourceDirectories...)
	} else {
		result.RemovedSourceDirectories = []string{}
	}
	result.Success = true
	result.RollbackComplete = false
	result.Message = "Organization completed successfully."
	return result, nil
}
