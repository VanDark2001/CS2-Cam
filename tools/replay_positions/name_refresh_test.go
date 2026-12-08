package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestDemoNamesTakePriority(t *testing.T) {
	for _, row := range []struct{ controller, account, want string }{
		{"nin9", "Takahashi", "nin9"}, {"910", "Ame", "910"}, {"ZywOo", "Herbus doubledoor", "ZywOo"}, {"", "fallback", "fallback"}, {"  ", "fallback", "fallback"}, {"中文选手", "other", "中文选手"},
	} {
		if got := preferredPlayerName(row.controller, row.account); got != row.want {
			t.Fatalf("%q: got %q want %q", row.controller, got, row.want)
		}
	}
	if playerName(nil) != "" {
		t.Fatal("nil player should remain unknown")
	}
}

func TestNameRefreshPreservesNumericMetadata(t *testing.T) {
	raw := `{"attacker_steamid":76561198113666193,"attacker_name":"Herbus doubledoor","user_steamid":"76561199203563345","user_name":"Ame","headshot":true,"tick":3021,"cells":[[12.34567,3,-500]]}`
	got, changed, err := renamedPayload(raw, map[string]string{"76561198113666193": "ZywOo", "76561199203563345": "910"})
	if err != nil || !changed {
		t.Fatalf("refresh failed: %v", err)
	}
	if !strings.Contains(got, `"attacker_steamid":76561198113666193`) || !strings.Contains(got, `"attacker_name":"ZywOo"`) || !strings.Contains(got, `"user_name":"910"`) {
		t.Fatal(got)
	}
	var decoded map[string]any
	if json.Unmarshal([]byte(got), &decoded) != nil || decoded["headshot"] != true || decoded["tick"] != float64(3021) {
		t.Fatal(got)
	}
	if unchanged, changed, err := renamedPayload(raw, map[string]string{}); err != nil || changed || unchanged != raw {
		t.Fatal("unrelated payload changed")
	}
}
