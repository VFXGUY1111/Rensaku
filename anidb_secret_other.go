//go:build !windows

package main

import "errors"

func saveAniDBSecret(string) error {
	return errors.New(
		"secure AniDB password storage is available only on Windows",
	)
}

func loadAniDBSecret() (string, bool, error) {
	return "", false, nil
}

func deleteAniDBSecret() error {
	return nil
}
