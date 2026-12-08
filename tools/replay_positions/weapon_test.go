package main

import (
	"testing"

	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/common"
)

func TestWeaponNameWithoutEntity(t *testing.T) {
	for _, tc := range []struct {
		name   string
		weapon *common.Equipment
		want   string
	}{
		{"nil", nil, ""},
		{"unknown grenade model", &common.Equipment{Type: common.EqUnknown}, ""},
		{"known grenade without owner", &common.Equipment{Type: common.EqSmoke}, "smokegrenade"},
		{"knife without entity", &common.Equipment{Type: common.EqKnife}, "knife"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := weaponName(tc.weapon); got != tc.want {
				t.Fatalf("got %q, want %q", got, tc.want)
			}
		})
	}
}
