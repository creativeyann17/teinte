package config

import (
	"os"
	"path/filepath"
	"testing"

	"teinte/internal/color"
)

func TestSaveLoadRoundtrip(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", dir) // Linux
	t.Setenv("AppData", dir)         // Windows, never touch the real config

	in := File{
		Selected:     "eDP-1",
		Displays:     map[string]color.Settings{"eDP-1": color.Defaults(0)},
		UserProfiles: map[string]color.Settings{"Mine": color.Defaults(0)},
	}
	if err := Save(in); err != nil {
		t.Fatal(err)
	}
	out, found, err := Load()
	if err != nil || !found {
		t.Fatalf("Load: found=%v err=%v", found, err)
	}
	if out.Selected != in.Selected || len(out.Displays) != 1 || len(out.UserProfiles) != 1 {
		t.Fatalf("roundtrip mismatch: %+v", out)
	}
	if _, err := os.Stat(filepath.Join(dir, "teinte", "settings.json.tmp")); !os.IsNotExist(err) {
		t.Fatalf("temp file left behind: %v", err)
	}
}
