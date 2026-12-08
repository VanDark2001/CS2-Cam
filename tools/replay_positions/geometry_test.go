package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"testing"
)

func TestSmokeWorldScaleAndFloorUseTheSame20UnitCells(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx := context.Background()
	conn, err := db.Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_, err = conn.ExecContext(ctx, "CREATE TABLE events(match_id,event_name,tick,player_steamid,player_name,is_warmup,data_json)")
	if err != nil {
		t.Fatal(err)
	}
	i := &importer{conn: conn, ctx: ctx, mid: 1, statements: map[string]*sql.Stmt{}}
	defer func() {
		for _, stmt := range i.statements {
			stmt.Close()
		}
	}()
	sink := &shapeSink{i: i, smoke: map[string]*smokeGrid{}, last: map[string]string{}}
	// A single free cell at index 16 is centred 10 units above the detonation.
	// At -502 this is upper floor; the old 12-unit projection wrongly put it below.
	blob := journal(0, seedFrame(map[int]uint64{mortonKey(4, 4, 4, 3): ^uint64(1)}))
	if err = sink.Encode(map[string]any{"kind": "smoke", "event_name": "smoke_voxel_frame", "lifecycle": "smoke:1:1", "tick": 100, "entity_id": 1, "x": 0.0, "y": 0.0, "z": -502.0, "data": blob}); err != nil {
		t.Fatal(err)
	}
	var raw string
	if err = conn.QueryRowContext(ctx, "SELECT data_json FROM events").Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var frame struct {
		Step            float64
		Origin          []float64
		Layers          map[string][][3]int
		GeometryVersion int `json:"geometry_version"`
	}
	if err = json.Unmarshal([]byte(raw), &frame); err != nil {
		t.Fatal(err)
	}
	if frame.Step != 20 || len(frame.Origin) != 2 || frame.Origin[0] != -320 || frame.Origin[1] != -320 || frame.GeometryVersion != 2 {
		t.Fatalf("wrong world projection: %s", raw)
	}
	if len(frame.Layers["upper"]) != 1 || len(frame.Layers["lower"]) != 0 {
		t.Fatalf("wrong Nuke floor: %s", raw)
	}
}
