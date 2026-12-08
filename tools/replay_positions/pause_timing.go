package main

import (
	"database/sql"
	"fmt"
	dem "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/events"
	st "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/sendtables"
	"os"
)

func bindPauseTiming(p dem.Parser, emit func(int, map[string]any)) {
	var rules st.Entity
	start, normal := -1, 0
	paused := false
	p.RegisterEventHandler(func(events.DataTablesParsed) {
		if class := p.ServerClasses().FindByName("CCSGameRulesProxy"); class != nil {
			class.OnEntityCreated(func(entity st.Entity) { rules = entity; start = -1; paused = false })
		}
	})
	p.RegisterEventHandler(func(events.FrameDone) {
		if rules == nil {
			return
		}
		flag := func(name string) bool {
			v, ok := rules.PropertyValue("m_pGameRules." + name)
			return ok && v.Any == true
		}
		tick := p.GameState().IngameTick()
		if flag("m_bFreezePeriod") {
			if start < 0 {
				start = tick
				paused = false
				normal = 0
			}
			if n, ok := networkFloat(rules, "m_pGameRules.m_iFreezeTime"); ok && n > 0 && n <= 60 {
				normal = int(n)
			}
			paused = paused || flag("m_bTerroristTimeOutActive") || flag("m_bCTTimeOutActive") || flag("m_bTechnicalTimeOut") || flag("m_bMatchWaitingForResume") || flag("m_bGamePaused")
		} else if start >= 0 {
			resume := tick - normal*64
			if paused && normal > 0 && resume > start {
				emit(start, map[string]any{"start_tick": start, "end_tick": resume, "freeze_end_tick": tick, "normal_freeze_seconds": normal, "source": "network:CCSGameRules", "reason": "timeout"})
			}
			start = -1
			paused = false
		}
	})
}

func refreshPauseTiming(mid int64, database string) (err error) {
	defer func() {
		if failure := recover(); failure != nil {
			err = fmt.Errorf("pause timing refresh: %v", failure)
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
	var official int
	if err = db.QueryRow("SELECT demo_file_path,COALESCE(official_start_tick,warmup_end_tick,0) FROM matches WHERE id=?", mid).Scan(&demo, &official); err != nil {
		return err
	}
	f, err := os.Open(demo)
	if err != nil {
		return err
	}
	defer f.Close()
	p := newParser(f)
	defer p.Close()
	type observation struct {
		tick int
		data map[string]any
	}
	rows := []observation{}
	bindPauseTiming(p, func(tick int, data map[string]any) {
		if tick >= official {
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
	if _, err = tx.Exec("DELETE FROM events WHERE match_id=? AND event_name='replay_pause_skip'", mid); err != nil {
		return err
	}
	for _, row := range rows {
		if _, err = tx.Exec("INSERT INTO events(match_id,event_name,tick,is_warmup,data_json) VALUES(?,'replay_pause_skip',?,0,?)", mid, row.tick, jsonText(row.data)); err != nil {
			return err
		}
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	fmt.Printf("OK pause timing match_id %d; %d verified spans; statistics preserved\n", mid, len(rows))
	return nil
}
