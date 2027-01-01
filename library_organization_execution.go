package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"rensaku/internal/libraryorganization"
	"rensaku/internal/libraryscan"
)

type OrganizationPlanCandidate struct {
	SourcePath string `json:"sourcePath"`
	TargetPath string `json:"targetPath"`
	Kind       string `json:"kind,omitempty"`
}

type OrganizationPlanConflict struct {
	Code            string `json:"code"`
	SourcePath      string `json:"sourcePath"`
	TargetPath      string `json:"targetPath"`
	Message         string `json:"message"`
	SuggestedTarget string `json:"suggestedTarget,omitempty"`
}

type OrganizationPlanInspection struct {
	Root      string                     `json:"root"`
	Conflicts []OrganizationPlanConflict `json:"conflicts"`
	Safe      bool                       `json:"safe"`
}

type ExecuteLibraryOrganizationRequest struct {
	Root       string                      `json:"root"`
	Candidates []OrganizationPlanCandidate `json:"candidates"`
}

type ExecuteLibraryOrganizationResponse struct {
	Result         libraryorganization.Result `json:"result"`
	CanUndo        bool                       `json:"canUndo"`
	Root           string                     `json:"root,omitempty"`
	WatcherWarning string                     `json:"watcherWarning,omitempty"`
}

type UndoLibraryOrganizationResponse struct {
	Result         libraryorganization.UndoResult `json:"result"`
	CanUndo        bool                           `json:"canUndo"`
	Root           string                         `json:"root,omitempty"`
	WatcherWarning string                         `json:"watcherWarning,omitempty"`
}
type LibraryOrganizationUndoState struct {
	Available          bool   `json:"available"`
	RecoveryUnresolved bool   `json:"recoveryUnresolved"`
	TransactionID      string `json:"transactionId,omitempty"`
	Root               string `json:"root,omitempty"`
}

type organizationWatcherState struct {
	operationalRoot   string
	operationalActive bool
	libraryRoot       string
	libraryActive     bool
}

func pathWithinRoot(root, candidate string) bool {
	trimmedRoot := strings.TrimSpace(root)
	trimmedCandidate := strings.TrimSpace(candidate)
	if trimmedRoot == "" || trimmedCandidate == "" {
		return false
	}
	absRoot, rootErr := filepath.Abs(filepath.Clean(trimmedRoot))
	absCandidate, candErr := filepath.Abs(filepath.Clean(trimmedCandidate))
	if rootErr != nil || candErr != nil {
		return false
	}
	return libraryscan.PathInsideRoot(absRoot, absCandidate)
}

func (a *App) captureOrganizationWatcherState() organizationWatcherState {
	return a.captureOrganizationWatcherStateForRoot("")
}

func (a *App) captureOrganizationWatcherStateForRoot(root string) organizationWatcherState {
	state := organizationWatcherState{}
	a.watcherMu.Lock()
	operational := a.watcher
	library := a.libraryWatcher
	a.watcherMu.Unlock()
	if operational != nil {
		folder := strings.TrimSpace(operational.Folder())
		if folder != "" && pathWithinRoot(root, folder) {
			state.operationalRoot = folder
			state.operationalActive = true
			operational.Suppress(2 * time.Second)
			operational.Stop()
		}
	}
	if library != nil {
		libraryFolder := strings.TrimSpace(library.Folder())
		if libraryFolder != "" && (pathWithinRoot(root, libraryFolder) || pathWithinRoot(libraryFolder, root)) {
			state.libraryRoot = libraryFolder
			state.libraryActive = true
			library.Suppress(2 * time.Second)
			library.Stop()
		}
	}
	return state
}

func (a *App) restoreOrganizationWatchers(state organizationWatcherState, root string) string {
	return a.restoreOrganizationWatchersWithLstat(state, root, os.Lstat)
}

func (a *App) restoreOrganizationWatchersWithLstat(state organizationWatcherState, root string, lstat func(string) (os.FileInfo, error)) string {
	if lstat == nil {
		lstat = os.Lstat
	}
	warnings := []string{}
	if state.operationalActive && strings.TrimSpace(state.operationalRoot) != "" {
		validatedRoot, rootErr := libraryscan.ValidateRoot(root)
		if rootErr != nil {
			if a.watcherActiveFor(state.operationalRoot) {
				a.stopFolderWatcher()
			}
			warnings = append(warnings, "operational watcher: "+rootErr.Error())
		} else if valErr := libraryscan.ValidateExistingPathComponents(validatedRoot, state.operationalRoot); valErr != nil {
			if a.watcherActiveFor(state.operationalRoot) {
				a.stopFolderWatcher()
			}
			warnings = append(warnings, "operational watcher: "+valErr.Error())
		} else if info, err := lstat(state.operationalRoot); err == nil {
			if !info.IsDir() {
				if a.watcherActiveFor(state.operationalRoot) {
					a.stopFolderWatcher()
				}
				warnings = append(warnings, fmt.Sprintf("operational watcher: watched path is no longer a folder: %s", filepath.Base(state.operationalRoot)))
			} else if err := a.startFolderWatcher(state.operationalRoot); err != nil {
				if a.watcherActiveFor(state.operationalRoot) {
					a.stopFolderWatcher()
				}
				warnings = append(warnings, "operational watcher: "+err.Error())
			}
		} else if os.IsNotExist(err) {
			if a.watcherActiveFor(state.operationalRoot) {
				a.stopFolderWatcher()
			}
		} else {
			if a.watcherActiveFor(state.operationalRoot) {
				a.stopFolderWatcher()
			}
			warnings = append(warnings, "operational watcher: "+err.Error())
		}
	}
	if state.libraryActive {
		targetLibraryRoot := strings.TrimSpace(state.libraryRoot)
		if targetLibraryRoot == "" {
			targetLibraryRoot = strings.TrimSpace(root)
		}
		scanned, err := libraryscan.Scan(targetLibraryRoot, libraryscan.Options{Recursive: true})
		if err != nil {
			warnings = append(warnings, "library watcher rescan: "+err.Error())
		} else {
			a.watcherMu.Lock()
			watcher := a.libraryWatcher
			a.watcherMu.Unlock()
			if watcher == nil {
				warnings = append(warnings, "library preview watcher is unavailable")
			} else if err := startLibraryPreviewWatcher(watcher, scanned.Root, scanned.Directories); err != nil {
				warnings = append(warnings, "library watcher: "+err.Error())
			}
		}
	}
	return strings.Join(warnings, "; ")
}

func executableOrganizationCandidates(candidates []OrganizationPlanCandidate) []libraryorganization.Candidate {
	result := make([]libraryorganization.Candidate, 0, len(candidates))
	for _, candidate := range candidates {
		if strings.TrimSpace(candidate.SourcePath) == "" || strings.TrimSpace(candidate.TargetPath) == "" {
			continue
		}
		if sameCleanPath(candidate.SourcePath, candidate.TargetPath) {
			continue
		}
		result = append(result, libraryorganization.Candidate{SourcePath: candidate.SourcePath, TargetPath: candidate.TargetPath, Kind: candidate.Kind})
	}
	return result
}

func (a *App) ExecuteLibraryOrganization(request ExecuteLibraryOrganizationRequest) (ExecuteLibraryOrganizationResponse, error) {
	a.organizationMu.Lock()
	defer a.organizationMu.Unlock()
	response := ExecuteLibraryOrganizationResponse{}
	if a.organizationTransaction != nil {
		if a.organizationRecoveryUnresolved {
			return response, errors.New("the previous organization transaction has unresolved recovery artifacts")
		}
		return response, errors.New("undo or clear the previous organization transaction before starting another")
	}
	root := filepath.Clean(strings.TrimSpace(request.Root))
	candidates := executableOrganizationCandidates(request.Candidates)
	if len(candidates) == 0 {
		return response, errors.New("organization plan has no executable files")
	}
	transaction, err := libraryorganization.Prepare(root, candidates)
	if err != nil {
		return response, err
	}
	state := a.captureOrganizationWatcherStateForRoot(transaction.Root)
	result, executeErr := libraryorganization.Execute(&transaction, libraryorganization.DefaultFileSystem())
	if executeErr != nil && strings.TrimSpace(result.Message) == "" {
		result.Message = executeErr.Error()
	}
	response.Result = result
	response.Root = transaction.Root
	response.WatcherWarning = a.restoreOrganizationWatchers(state, transaction.Root)
	if executeErr != nil {
		if !result.RollbackComplete {
			a.organizationTransaction = &transaction
			a.organizationWatchState = state
			a.organizationRecoveryUnresolved = true
		}
		return response, nil
	}
	a.organizationTransaction = &transaction
	a.organizationWatchState = state
	a.organizationRecoveryUnresolved = false
	response.CanUndo = true
	return response, nil
}

func (a *App) UndoLibraryOrganization() (UndoLibraryOrganizationResponse, error) {
	a.organizationMu.Lock()
	defer a.organizationMu.Unlock()
	response := UndoLibraryOrganizationResponse{}
	if a.organizationTransaction == nil {
		return response, errors.New("there is no library organization transaction to undo")
	}
	if a.organizationRecoveryUnresolved {
		return response, errors.New("the previous organization transaction has unresolved recovery artifacts")
	}
	completed := *a.organizationTransaction
	state := a.captureOrganizationWatcherStateForRoot(completed.Root)
	result, undoErr := libraryorganization.Undo(completed, libraryorganization.DefaultFileSystem())
	response.Result = result
	response.Root = completed.Root
	response.WatcherWarning = a.restoreOrganizationWatchers(state, completed.Root)
	if undoErr != nil {
		if strings.TrimSpace(response.Result.Message) == "" {
			response.Result.Message = undoErr.Error()
		}
		a.organizationRecoveryUnresolved = !result.RecoveryComplete
		response.CanUndo = result.RecoveryComplete
		return response, nil
	}
	a.organizationTransaction = nil
	a.organizationWatchState = organizationWatcherState{}
	a.organizationRecoveryUnresolved = false
	response.CanUndo = false
	return response, nil
}

func (a *App) GetLibraryOrganizationUndoState() LibraryOrganizationUndoState {
	a.organizationMu.Lock()
	defer a.organizationMu.Unlock()
	state := LibraryOrganizationUndoState{
		Available:          a.organizationTransaction != nil && !a.organizationRecoveryUnresolved,
		RecoveryUnresolved: a.organizationRecoveryUnresolved,
	}
	if a.organizationTransaction != nil {
		state.TransactionID = a.organizationTransaction.ID
		state.Root = a.organizationTransaction.Root
	}
	return state
}
func (a *App) ClearLibraryOrganizationUndo() {
	a.organizationMu.Lock()
	defer a.organizationMu.Unlock()
	if a.organizationRecoveryUnresolved {
		return
	}
	a.organizationTransaction = nil
	a.organizationWatchState = organizationWatcherState{}
}

func (a *App) InspectLibraryOrganizationPlan(root string, candidates []OrganizationPlanCandidate, behavior string) (OrganizationPlanInspection, error) {
	planCandidates := make([]libraryorganization.PlanCandidate, len(candidates))
	for i, candidate := range candidates {
		planCandidates[i] = libraryorganization.PlanCandidate{
			SourcePath: candidate.SourcePath,
			TargetPath: candidate.TargetPath,
			Kind:       candidate.Kind,
		}
	}
	inspected, err := libraryorganization.InspectPlan(root, planCandidates, behavior)
	if err != nil {
		return OrganizationPlanInspection{}, err
	}
	conflicts := make([]OrganizationPlanConflict, len(inspected.Conflicts))
	for i, conflict := range inspected.Conflicts {
		conflicts[i] = OrganizationPlanConflict{
			Code:            conflict.Code,
			SourcePath:      conflict.SourcePath,
			TargetPath:      conflict.TargetPath,
			Message:         conflict.Message,
			SuggestedTarget: conflict.SuggestedTarget,
		}
	}
	return OrganizationPlanInspection{
		Root:      inspected.Root,
		Conflicts: conflicts,
		Safe:      inspected.Safe,
	}, nil
}

func validateOrganizationExecutionRoot(root string) error {
	_, err := libraryscan.ValidateRoot(root)
	if err != nil {
		return fmt.Errorf("validate organization root: %w", err)
	}
	return nil
}
