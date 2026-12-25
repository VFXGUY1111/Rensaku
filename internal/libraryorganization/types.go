package libraryorganization

import "os"

type createdDirectoryRecord struct {
	path string
	info os.FileInfo
}

type OperationState string

const (
	OperationPlanned            OperationState = "planned"
	OperationStaged             OperationState = "staged"
	OperationCompleted          OperationState = "completed"
	OperationRevalidationFailed OperationState = "revalidation-failed"
	OperationStageFailed        OperationState = "stage-failed"
	OperationFinalizeFailed     OperationState = "finalize-failed"
	OperationRolledBack         OperationState = "rolled-back"
	OperationRollbackFailed     OperationState = "rollback-failed"
)

type Candidate struct {
	SourcePath string `json:"sourcePath"`
	TargetPath string `json:"targetPath"`
	Kind       string `json:"kind"`
	Group      string `json:"group,omitempty"`
}

type Operation struct {
	SourcePath           string         `json:"sourcePath"`
	TemporaryPath        string         `json:"temporaryPath"`
	TargetPath           string         `json:"targetPath"`
	Kind                 string         `json:"kind"`
	Group                string         `json:"group,omitempty"`
	State                OperationState `json:"state"`
	Error                string         `json:"error,omitempty"`
	FailurePhase         string         `json:"failurePhase,omitempty"`
	FailureError         string         `json:"failureError,omitempty"`
	RecoveryFailurePhase string         `json:"recoveryFailurePhase,omitempty"`
	RecoveryFailureError string         `json:"recoveryFailureError,omitempty"`
}

type Transaction struct {
	ID                       string      `json:"id"`
	Root                     string      `json:"root"`
	Operations               []Operation `json:"operations"`
	CreatedDirectories       []string    `json:"createdDirectories"`
	RemovedSourceDirectories []string    `json:"removedSourceDirectories"`
	OwnedTemporaryPaths      []string    `json:"ownedTemporaryPaths"`
	Executed                 bool        `json:"executed"`

	createdDirectoryRecords []createdDirectoryRecord
}

type MoveResult struct {
	SourcePath string `json:"sourcePath"`
	TargetPath string `json:"targetPath"`
}

type Result struct {
	Completed                []MoveResult `json:"completed"`
	RolledBack               []string     `json:"rolledBack"`
	RollbackFailures         []Operation  `json:"rollbackFailures"`
	CreatedDirectories       []string     `json:"createdDirectories"`
	RemovedSourceDirectories []string     `json:"removedSourceDirectories"`
	SourceCleanupWarnings    []string     `json:"sourceCleanupWarnings,omitempty"`
	LeftoverTemporaryPaths   []string     `json:"leftoverTemporaryPaths"`
	RollbackComplete         bool         `json:"rollbackComplete"`
	Success                  bool         `json:"success"`
	Message                  string       `json:"message"`
}
