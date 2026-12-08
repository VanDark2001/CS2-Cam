package main

import (
	"database/sql"
	"encoding/binary"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/msg"
	"os"
	"path/filepath"
	"testing"
)

func TestImportAndShapeRefreshRollback(t *testing.T) {
	root := t.TempDir()
	demo := filepath.Join(root, "broken.dem")
	database := filepath.Join(root, "test.sqlite3")
	if e := os.WriteFile(demo, []byte("invalid demo"), 0600); e != nil {
		t.Fatal(e)
	}
	schema, e := os.ReadFile(filepath.Join(schemaRoot(), "sqlite_schema.sql"))
	if e != nil {
		t.Fatal(e)
	}
	db, e := sql.Open("sqlite", database)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if _, e = db.Exec(string(schema)); e != nil {
		t.Fatal(e)
	}
	if _, e = db.Exec("INSERT INTO matches(id,demo_file_path,map_name,official_start_tick) VALUES(1,?,'preserved',0)", demo); e != nil {
		t.Fatal(e)
	}
	if _, e = db.Exec("INSERT INTO events(match_id,event_name,tick,data_json) VALUES(1,'utility_shape',1,'{}')"); e != nil {
		t.Fatal(e)
	}
	if e = importDemo(demo, database); e == nil {
		t.Fatal("corrupt import succeeded")
	}
	if e = refreshShapes(1, database); e == nil {
		t.Fatal("corrupt geometry refresh succeeded")
	}
	if _, e = db.Exec("INSERT INTO events(match_id,event_name,tick,data_json) VALUES(1,'grenade_blast_params',2,'{\"damage_radius\":500}')"); e != nil {
		t.Fatal(e)
	}
	if e = refreshBlastParameters(1, database); e == nil {
		t.Fatal("corrupt blast refresh succeeded")
	}
	if e = refreshPauseTiming(1, database); e == nil {
		t.Fatal("corrupt pause refresh succeeded")
	}
	var name string
	var count int
	if e = db.QueryRow("SELECT map_name FROM matches WHERE id=1").Scan(&name); e != nil {
		t.Fatal(e)
	}
	db.QueryRow("SELECT COUNT(*) FROM events").Scan(&count)
	if name != "preserved" || count != 2 {
		t.Fatalf("failed transaction changed existing rows: %s, %d", name, count)
	}
}

func TestSource2HandleAndUserIDTypes(t *testing.T) {
	typ9, typ8, value := int32(9), int32(8), int32(6)
	if keyValue(&msg.CMsgSource1LegacyGameEventKeyT{Type: &typ9, ValShort: &value}) != 6 {
		t.Fatal("Source2 player index lost")
	}
	if keyValue(&msg.CMsgSource1LegacyGameEventKeyT{Type: &typ8, ValLong: &value}) != 6 {
		t.Fatal("Source2 pawn handle lost")
	}
}

func TestScoreOvertime(t *testing.T) {
	for _, n := range []int{12, 24, 27, 28, 30, 34, 42} {
		w := make([]string, n)
		for j := range w {
			w[j] = "T"
		}
		s := scoreWinners(w)
		expected := 0
		for r := 1; r <= n; r++ {
			swaps := 0
			if r <= 12 && n > 12 {
				swaps++
			}
			for b := 27; b < n; b += 3 {
				if r <= b {
					swaps++
				}
			}
			if swaps%2 == 0 {
				expected++
			}
		}
		if s[2] != expected || s[2]+s[3] != n {
			t.Fatalf("rounds %d: %v", n, s)
		}
	}
}
func journal(seq int, p []byte) []byte {
	out := make([]byte, 4)
	binary.LittleEndian.PutUint16(out, uint16(seq))
	binary.LittleEndian.PutUint16(out[2:], uint16(len(p)))
	return append(out, p...)
}
func seedFrame(blocks map[int]uint64) []byte {
	p := []byte{0, 3, 1, 16, 16, 16, 255, 0, 0, 0, 0}
	p = append(p, byte(len(blocks)), byte(len(blocks)>>8))
	for key, mask := range blocks {
		part := make([]byte, 10)
		binary.LittleEndian.PutUint16(part, uint16(key))
		binary.LittleEndian.PutUint64(part[2:], mask)
		p = append(p, part...)
	}
	return append(p, 0)
}
func TestSmokeKnownDomainAndObstacle(t *testing.T) {
	blocks := map[int]uint64{}
	for x := 3; x <= 5; x++ {
		for y := 3; y <= 5; y++ {
			for z := 3; z <= 5; z++ {
				blocks[mortonKey(x, y, z, 3)] = 0
			}
		}
	}
	key := mortonKey(4, 4, 4, 3)
	blocks[key] = uint64(1) << mortonKey(1, 0, 0, 2)
	g := &smokeGrid{}
	if !g.apply(journal(1, seedFrame(blocks))) {
		t.Fatal("valid keyframe rejected")
	}
	v := g.volume()
	if !v[voxelIndex(16, 16, 16)] || v[voxelIndex(17, 16, 16)] || v[voxelIndex(22, 16, 16)] {
		t.Fatal("growth crossed blocked cell or exceeded four steps")
	}
	before := len(v)
	if !g.apply(journal(2, []byte{0, 0, 0})) || len(g.volume()) != before {
		t.Fatal("heartbeat altered volume")
	}
	if g.apply([]byte{1, 0, 100, 0, 1}) {
		t.Fatal("truncated journal accepted")
	}
	if len(g.volume()) != before {
		t.Fatal("invalid journal altered previous observations")
	}
}
func TestSmokeDeltaCanClearBlockedCells(t *testing.T) {
	key := mortonKey(4, 4, 4, 3)
	g := &smokeGrid{}
	if !g.apply(journal(1, seedFrame(map[int]uint64{key: ^uint64(0)}))) {
		t.Fatal("keyframe")
	}
	if len(g.volume()) != 0 {
		t.Fatal("blocked seed was visible")
	}
	p := []byte{0, 2, 1, 0}
	part := make([]byte, 10)
	binary.LittleEndian.PutUint16(part, uint16(key))
	p = append(p, part...)
	p = append(p, 0)
	if !g.apply(journal(2, p)) || len(g.volume()) == 0 {
		t.Fatal("delta did not replace block")
	}
}
func TestMortonRoundTrip(t *testing.T) {
	for n := 0; n < 512; n++ {
		x, y, z := morton(n, 3)
		if mortonKey(x, y, z, 3) != n {
			t.Fatal(n)
		}
	}
}
func TestWeaponNormalization(t *testing.T) {
	for in, want := range map[string]string{"5E_2024PASS5_USP_SILENCER": "usp_silencer", "AK47_txz12_vip": "ak47", "m4a1_silencer": "m4a1s", "knife_skeleton": "knife_skeleton"} {
		if got := normalizeWeapon(in); got != want {
			t.Fatalf("%s => %s, want %s", in, got, want)
		}
	}
}
