package main

import (
	"testing"

	"teinte/internal/color"
)

func TestValidateProfileName(t *testing.T) {
	full := map[string]color.Settings{"a": {}, "b": {}, "c": {}}
	cases := []struct {
		name     string
		existing map[string]color.Settings
		ok       bool
	}{
		{"mine", nil, true},
		{"", nil, false},
		{"Custom", nil, false},
		{"Vivid", nil, false},
		{"d", full, false},      // cap reached
		{"a", full, true},       // overwrite passes the cap
		{"Custom", full, false}, // reserved wins over cap
	}
	for _, c := range cases {
		if got := validateProfileName(c.name, c.existing) == ""; got != c.ok {
			t.Errorf("validateProfileName(%q, %d existing) ok=%v, want %v", c.name, len(c.existing), got, c.ok)
		}
	}
}
