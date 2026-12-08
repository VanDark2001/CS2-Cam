package main

import (
	"database/sql"
	"fmt"
	"math"
	"os"
	"strings"

	dem "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/events"
	st "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/sendtables"
)

type blastSample struct {
	tick, serial   int
	radius, damage float64
}
type blastParameters struct{ samples map[int]blastSample }

func networkFloat(entity interface {
	PropertyValue(string) (st.PropertyValue, bool)
}, name string) (float64, bool) {
	value, ok := entity.PropertyValue(name)
	if !ok || value.Any == nil {
		return 0, false
	}
	var n float64
	switch v := value.Any.(type) {
	case float32:
		n = float64(v)
	case float64:
		n = v
	case int:
		n = float64(v)
	case int32:
		n = float64(v)
	case uint64:
		n = float64(v)
	default:
		return 0, false
	}
	return n, !math.IsNaN(n) && !math.IsInf(n, 0)
}
func readBlastSample(entity interface {
	PropertyValue(string) (st.PropertyValue, bool)
	SerialNum() int
}, tick int) (blastSample, bool) {
	radius, ok := networkFloat(entity, "m_DmgRadius")
	if !ok || radius <= 0 || radius > 65536 {
		return blastSample{}, false
	}
	damage, _ := networkFloat(entity, "m_flDamage")
	if damage < 0 || math.IsNaN(damage) || math.IsInf(damage, 0) {
		damage = 0
	}
	return blastSample{tick: tick, serial: entity.SerialNum(), radius: radius, damage: damage}, true
}
func (b *blastParameters) frame(p dem.Parser) {
	tick := p.GameState().IngameTick()
	for id, sample := range b.samples {
		if tick-sample.tick > 8 {
			delete(b.samples, id)
		}
	}
	for _, g := range p.GameState().GrenadeProjectiles() {
		entity := g.Entity
		if entity == nil || entity.ServerClass() == nil || !strings.Contains(strings.ToLower(entity.ServerClass().Name()), "hegrenadeprojectile") {
			continue
		}
		// Reused entity IDs must not retain another projectile's parameters.
		delete(b.samples, entity.ID())
		if sample, ok := readBlastSample(entity, tick); ok {
			b.samples[entity.ID()] = sample
		}
	}
}
func (b *blastParameters) at(id, tick int) map[string]any {
	sample, ok := b.samples[id]
	if !ok || tick < sample.tick || tick-sample.tick > 8 {
		return nil
	}
	row := map[string]any{"kind": "he", "entity_id": id, "serial": sample.serial, "damage_radius": sample.radius, "radius_source": "network:m_DmgRadius", "sample_tick": sample.tick}
	if sample.damage > 0 {
		row["base_damage"] = sample.damage
	}
	return row
}
func bindBlastParameters(p dem.Parser, emit func(int, map[string]any)) {
	b := &blastParameters{samples: map[int]blastSample{}}
	p.RegisterEventHandler(func(events.FrameDone) { b.frame(p) })
	p.RegisterEventHandler(func(event events.HeExplode) {
		b.frame(p) // Prefer the live entity, with a bounded pre-detonation fallback.
		tick := p.GameState().IngameTick()
		if row := b.at(event.GrenadeEntityID, tick); row != nil {
			emit(tick, row)
		}
	})
}

// Add replay metadata only; leave all existing events and statistics intact.
func refreshBlastParameters(mid int64, database string) (err error) {
	defer func() {
		if failure := recover(); failure != nil {
			err = fmt.Errorf("blast parameter refresh: %v", failure)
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
	if _, err = db.Exec("PRAGMA busy_timeout=60000"); err != nil {
		return err
	}
	var demo string
	var start int
	if err = db.QueryRow("SELECT demo_file_path,COALESCE(official_start_tick,warmup_end_tick,0) FROM matches WHERE id=?", mid).Scan(&demo, &start); err != nil {
		return err
	}
	file, err := os.Open(demo)
	if err != nil {
		return err
	}
	defer file.Close()
	p := newParser(file)
	defer p.Close()
	type observation struct {
		tick int
		data map[string]any
	}
	rows := []observation{}
	bindBlastParameters(p, func(tick int, data map[string]any) {
		if tick >= start {
			rows = append(rows, observation{tick, data})
		}
	})
	if err = p.ParseToEnd(); err != nil {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.Exec("DELETE FROM events WHERE match_id=? AND event_name='grenade_blast_params'", mid); err != nil {
		return err
	}
	count := int64(0)
	for _, row := range rows {
		result, e := tx.Exec("INSERT INTO events(match_id,event_name,tick,is_warmup,data_json) SELECT ?,'grenade_blast_params',?,0,? WHERE EXISTS(SELECT 1 FROM events WHERE match_id=? AND event_name='hegrenade_detonate' AND tick=? AND COALESCE(JSON_EXTRACT(data_json,'$.entityid'),JSON_EXTRACT(data_json,'$.entity_id'))=?)", mid, row.tick, jsonText(row.data), mid, row.tick, row.data["entity_id"])
		if e != nil {
			return e
		}
		n, _ := result.RowsAffected()
		count += n
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	fmt.Printf("OK blast params match_id %d; %d observed, %d stored; statistics preserved\n", mid, len(rows), count)
	return nil
}
