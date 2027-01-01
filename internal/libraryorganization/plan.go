package libraryorganization

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"rensaku/internal/libraryscan"
)

type PlanCandidate struct {
	SourcePath string `json:"sourcePath"`
	TargetPath string `json:"targetPath"`
	Kind       string `json:"kind,omitempty"`
}

type PlanConflict struct {
	Code            string `json:"code"`
	SourcePath      string `json:"sourcePath"`
	TargetPath      string `json:"targetPath"`
	Message         string `json:"message"`
	SuggestedTarget string `json:"suggestedTarget,omitempty"`
}

type PlanInspection struct {
	Root      string         `json:"root"`
	Conflicts []PlanConflict `json:"conflicts"`
	Safe      bool           `json:"safe"`
}

func validConflictBehavior(value string) bool {
	switch value {
	case "stop", "skip", "suffix":
		return true
	default:
		return false
	}
}

func normalizedOrganizationPath(value string) string {
	absolute, err := filepath.Abs(filepath.Clean(strings.TrimSpace(value)))
	if err == nil {
		value = absolute
	}
	return strings.ToLower(filepath.ToSlash(filepath.Clean(value)))
}

func appendPlanConflict(result *PlanInspection, candidate PlanCandidate, code, message, suggestedTarget string) {
	result.Conflicts = append(result.Conflicts, PlanConflict{
		Code: code, SourcePath: candidate.SourcePath, TargetPath: candidate.TargetPath, Message: message, SuggestedTarget: suggestedTarget,
	})
}

var subtitleFlagSuffixPattern = regexp.MustCompile(`(?i)\.(forced|default|sdh)$`)
var subtitleLanguageSuffixPattern = regexp.MustCompile(`(?i)\.[a-z]{2,3}(?:-[a-z]{2})?$`)

func SplitSubtitleDestination(destination string) (string, string) {
	extension := filepath.Ext(destination)
	stem := strings.TrimSuffix(destination, extension)
	dir := filepath.Dir(destination)
	remaining := filepath.Base(stem)
	tail := ""
	for {
		loc := subtitleFlagSuffixPattern.FindStringIndex(remaining)
		if loc == nil {
			break
		}
		tail = remaining[loc[0]:] + tail
		remaining = remaining[:loc[0]]
	}
	if loc := subtitleLanguageSuffixPattern.FindStringIndex(remaining); loc != nil {
		tail = remaining[loc[0]:] + tail
		remaining = remaining[:loc[0]]
	}
	if strings.TrimSpace(remaining) == "" {
		return stem, extension
	}
	return filepath.Join(dir, remaining), tail + extension
}

func PreviewConflictDestination(destination string, reserved map[string]bool, kind ...string) (string, error) {
	extension := filepath.Ext(destination)
	base := strings.TrimSuffix(destination, extension)
	if len(kind) > 0 && strings.EqualFold(strings.TrimSpace(kind[0]), "subtitle") {
		base, extension = SplitSubtitleDestination(destination)
	}
	for index := 2; index < 10000; index++ {
		candidate := fmt.Sprintf("%s (%d)%s", base, index, extension)
		key := normalizedOrganizationPath(candidate)
		if reserved[key] {
			continue
		}
		if _, err := os.Lstat(candidate); os.IsNotExist(err) {
			return candidate, nil
		} else if err != nil {
			return "", err
		}
	}
	return "", errors.New("could not find an available numeric filename suffix")
}

func InspectPlan(root string, candidates []PlanCandidate, behavior ...string) (PlanInspection, error) {
	validatedRoot, err := libraryscan.ValidateRoot(root)
	if err != nil {
		return PlanInspection{}, err
	}
	result := PlanInspection{Root: validatedRoot, Conflicts: []PlanConflict{}}
	conflictBehavior := "stop"
	if len(behavior) > 0 && validConflictBehavior(behavior[0]) {
		conflictBehavior = behavior[0]
	}
	sources := make(map[string]PlanCandidate, len(candidates))
	targets := make(map[string][]PlanCandidate, len(candidates))
	reservedOrganizationTargets := make(map[string]bool, len(candidates))
	selectedSourceKeys := make(map[string]bool, len(candidates))
	for _, candidate := range candidates {
		if absolute, absoluteErr := filepath.Abs(filepath.Clean(strings.TrimSpace(candidate.SourcePath))); absoluteErr == nil {
			selectedSourceKeys[normalizedOrganizationPath(absolute)] = true
		}
	}
	for _, candidate := range candidates {
		if strings.TrimSpace(candidate.TargetPath) == "" {
			continue
		}
		if absolute, absoluteErr := filepath.Abs(filepath.Clean(strings.TrimSpace(candidate.TargetPath))); absoluteErr == nil {
			reservedOrganizationTargets[normalizedOrganizationPath(absolute)] = true
		}
	}

	for _, candidate := range candidates {
		candidate.SourcePath = filepath.Clean(strings.TrimSpace(candidate.SourcePath))
		candidate.TargetPath = filepath.Clean(strings.TrimSpace(candidate.TargetPath))
		if candidate.SourcePath == "." || candidate.TargetPath == "." {
			return PlanInspection{}, errors.New("organization plan source and target paths are required")
		}
		rawTargetCleaned := candidate.TargetPath
		sourceAbsolute, sourceErr := filepath.Abs(candidate.SourcePath)
		if sourceErr != nil {
			return PlanInspection{}, errors.New("organization plan contains an invalid path")
		}
		candidate.SourcePath = sourceAbsolute
		if filepath.IsAbs(rawTargetCleaned) && libraryscan.PathInsideRoot(validatedRoot, rawTargetCleaned) {
			if err := libraryscan.ValidateTargetPathName(validatedRoot, rawTargetCleaned); err != nil {
				candidate.TargetPath = rawTargetCleaned
				appendPlanConflict(&result, candidate, "unsafe-target-path", err.Error(), "")
				continue
			}
		}
		targetAbsolute, targetErr := filepath.Abs(rawTargetCleaned)
		if targetErr != nil {
			return PlanInspection{}, errors.New("organization plan contains an invalid path")
		}
		candidate.TargetPath = targetAbsolute
		if !libraryscan.PathInsideRoot(validatedRoot, sourceAbsolute) {
			appendPlanConflict(&result, candidate, "source-outside-root", "Source path is outside the selected library root.", "")
			continue
		}
		if !libraryscan.PathInsideRoot(validatedRoot, targetAbsolute) {
			appendPlanConflict(&result, candidate, "target-outside-root", "Target path is outside the selected library root.", "")
			continue
		}
		if err := libraryscan.ValidateExistingPathComponents(validatedRoot, sourceAbsolute); err != nil {
			appendPlanConflict(&result, candidate, "unsafe-source-path", err.Error(), "")
			continue
		}
		if err := libraryscan.ValidateTargetPathComponents(validatedRoot, targetAbsolute); err != nil {
			appendPlanConflict(&result, candidate, "unsafe-target-path", err.Error(), "")
			continue
		}
		info, statErr := os.Lstat(sourceAbsolute)
		if statErr != nil {
			appendPlanConflict(&result, candidate, "source-unavailable", "Source file is unavailable.", "")
			continue
		}
		if !info.Mode().IsRegular() {
			appendPlanConflict(&result, candidate, "source-not-file", "Source path is not a regular file.", "")
			continue
		}
		sourceKey := normalizedOrganizationPath(sourceAbsolute)
		targetKey := normalizedOrganizationPath(targetAbsolute)
		sources[sourceKey] = candidate
		targets[targetKey] = append(targets[targetKey], candidate)
		if sourceKey != targetKey && !selectedSourceKeys[targetKey] {
			if _, targetErr := os.Lstat(targetAbsolute); targetErr == nil {
				suggested := ""
				code := "target-exists"
				message := "A file already exists at the proposed target path."
				if conflictBehavior == "skip" {
					code, message = "skipped-target", "A file already exists at the proposed target path; this file will be skipped."
				}
				if conflictBehavior == "suffix" {
					var suffixErr error
					suggested, suffixErr = PreviewConflictDestination(targetAbsolute, reservedOrganizationTargets, candidate.Kind)
					if suffixErr != nil {
						return PlanInspection{}, suffixErr
					}
					reservedOrganizationTargets[normalizedOrganizationPath(suggested)] = true
					code, message = "suffix-target", "A numeric suffix will avoid the existing target."
				}
				appendPlanConflict(&result, candidate, code, message, suggested)
			} else if !os.IsNotExist(targetErr) {
				appendPlanConflict(&result, candidate, "target-unavailable", targetErr.Error(), "")
			}
		}
	}

	targetKeys := make([]string, 0, len(targets))
	for key := range targets {
		targetKeys = append(targetKeys, key)
	}
	sort.Strings(targetKeys)
	for _, key := range targetKeys {
		entries := targets[key]
		if len(entries) > 1 {
			for _, candidate := range entries {
				appendPlanConflict(&result, candidate, "duplicate-target", "Multiple selected files resolve to the same complete target path.", "")
			}
		}
	}
	sort.SliceStable(result.Conflicts, func(i, j int) bool {
		left := normalizedOrganizationPath(result.Conflicts[i].TargetPath) + ":" + result.Conflicts[i].Code
		right := normalizedOrganizationPath(result.Conflicts[j].TargetPath) + ":" + result.Conflicts[j].Code
		return left < right
	})
	result.Safe = true
	for _, conflict := range result.Conflicts {
		if conflict.Code != "suffix-target" && conflict.Code != "skipped-target" {
			result.Safe = false
			break
		}
	}
	return result, nil
}
