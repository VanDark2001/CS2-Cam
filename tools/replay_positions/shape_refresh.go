package main

import (
	"context"
	"database/sql"
	"fmt"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/events"
	"os"
)

// Existing matches can receive spatial observations without replacing their
// match IDs, statistics, positions, favorites or POVs. Failure rolls back.
func refreshShapes(mid int64, database string) (err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("shape refresh: %v", r)
		}
	}()
	if database == "" {
		database = os.Getenv("CS2_DATABASE")
	}
	if database == "" {
		return fmt.Errorf("database is required")
	}
	db, err := sql.Open("sqlite", database)
	if err != nil {
		return err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	ctx := context.Background()
	conn, err := db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	if _, err = conn.ExecContext(ctx, "PRAGMA busy_timeout=60000"); err != nil {
		return err
	}
	var demo string
	var start int
	if err = conn.QueryRowContext(ctx, "SELECT demo_file_path,COALESCE(official_start_tick,warmup_end_tick,0) FROM matches WHERE id=?", mid).Scan(&demo, &start); err != nil {
		return err
	}
	f, err := os.Open(demo)
	if err != nil {
		return err
	}
	defer f.Close()
	p := newParser(f)
	defer p.Close()
	if _, err = conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return err
	}
	defer conn.ExecContext(ctx, "ROLLBACK")
	i := &importer{p: p, conn: conn, ctx: ctx, mid: mid, statements: map[string]*sql.Stmt{}}
	defer func() {
		for _, stmt := range i.statements {
			stmt.Close()
		}
	}()
	i.exec("DELETE FROM events WHERE match_id=? AND event_name IN ('utility_shape','utility_shape_end','utility_shapes_ready')", mid)
	sink := &shapeSink{i: i, smoke: map[string]*smokeGrid{}, last: map[string]string{}}
	exporter := newUtilityExporter(sink)
	var extractionErr error
	last := -1
	p.RegisterEventHandler(func(events.FrameDone) {
		tick := p.GameState().IngameTick()
		if tick < start || tick == last || extractionErr != nil {
			return
		}
		last = tick
		extractionErr = exporter.frame(p.GameState(), tick)
		if extractionErr != nil {
		}
	})
	if err = p.ParseToEnd(); err != nil {
		return err
	}
	if extractionErr != nil {
		return extractionErr
	}
	if i.err != nil {
		return i.err
	}
	i.event("utility_shapes_ready", start, map[string]any{"version": 2, "engine": "demoinfocs-v5.2.0"})
	if i.err != nil {
		return i.err
	}
	if _, err = conn.ExecContext(ctx, "COMMIT"); err != nil {
		return err
	}
	fmt.Printf("OK utility geometry match_id %d; statistics preserved\n", mid)
	return nil
}
