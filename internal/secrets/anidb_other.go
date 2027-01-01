//go:build !windows

package secrets

import "errors"

const AniDBSecretFilename = "anidb-password.dpapi"

func SaveAniDB(string, string) error {
	return errors.New(
		"secure AniDB password storage is available only on Windows",
	)
}

func LoadAniDB(string) (string, bool, error) {
	return "", false, nil
}

func DeleteAniDB(string) error {
	return nil
}
