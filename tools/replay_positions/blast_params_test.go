package main

import (
	st "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/sendtables"
	"math"
	"testing"
)

type blastEntity struct {
	st.Entity
	values map[string]any
}

func (e blastEntity) PropertyValue(name string) (st.PropertyValue, bool) {
	v, ok := e.values[name]
	return st.PropertyValue{Any: v}, ok
}
func (e blastEntity) SerialNum() int { return 128 }

func TestBlastNetworkParameters(t *testing.T) {
	for _, value := range []any{nil, 0, -1, math.NaN(), math.Inf(1), 65537, "350"} {
		if _, ok := readBlastSample(blastEntity{values: map[string]any{"m_DmgRadius": value}}, 100); ok {
			t.Fatalf("accepted invalid radius %v", value)
		}
	}
	sample, ok := readBlastSample(blastEntity{values: map[string]any{"m_DmgRadius": float32(500), "m_flDamage": float32(99)}}, 100)
	if !ok || sample.radius != 500 || sample.damage != 99 || sample.serial != 128 {
		t.Fatalf("lost network parameters: %+v", sample)
	}
	b := blastParameters{samples: map[int]blastSample{7: sample}}
	if b.at(7, 99) != nil || b.at(8, 100) != nil || b.at(7, 109) != nil {
		t.Fatal("future, unrelated or expired sample leaked")
	}
	if row := b.at(7, 108); row == nil || row["damage_radius"] != float64(500) || row["radius_source"] != "network:m_DmgRadius" {
		t.Fatal(row)
	}
}
