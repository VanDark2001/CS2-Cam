package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/events"
	"os"
	"strconv"
	"strings"
)

func renamedPayload(raw string, names map[string]string) (string, bool, error) {
	if strings.TrimSpace(raw) == "" {
		return raw, false, nil
	}
	var data map[string]any
	decoder := json.NewDecoder(strings.NewReader(raw))
	decoder.UseNumber() // Keep 64-bit identities and spatial samples exact.
	if err := decoder.Decode(&data); err != nil {
		return raw, false, err
	}
	changed := false
	for _, prefix := range []string{"user", "attacker", "victim", "assister"} {
		for _, suffix := range []string{"_steamid", "_steamid64", "_xuid"} {
			sid := fmt.Sprint(data[prefix+suffix])
			if name, ok := names[sid]; ok {
				if data[prefix+"_name"] != name {
					data[prefix+"_name"] = name
					changed = true
				}
				break
			}
		}
	}
	if !changed {
		return raw, false, nil
	}
	encoded, err := json.Marshal(data)
	return string(encoded), true, err
}

// Re-read names only. No re-import, match-ID replacement, statistical update,
// position rewrite, or changes to saved POVs/favorites are involved.
func refreshNames(mid int64, database string) (err error) {
	defer func() {
		if value := recover(); value != nil {
			err = fmt.Errorf("name refresh: %v", value)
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
	if err = db.QueryRow("SELECT demo_file_path FROM matches WHERE id=?", mid).Scan(&demo); err != nil {
		return err
	}
	file, err := os.Open(demo)
	if err != nil {
		return err
	}
	defer file.Close()
	parser := newParser(file)
	defer parser.Close()
	names := map[string]string{}
	parser.RegisterEventHandler(func(events.FrameDone) {
		state := parser.GameState()
		if state.IsWarmupPeriod() {
			return
		}
		for _, player := range state.Participants().Playing() {
			if player.SteamID64 != 0 && (player.Team == 2 || player.Team == 3) {
				if name := playerName(player); strings.TrimSpace(name) != "" {
					names[strconv.FormatUint(player.SteamID64, 10)] = name
				}
			}
		}
	})
	if err = parser.ParseToEnd(); err != nil {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	rows, err := tx.Query("SELECT steamid FROM match_players WHERE match_id=?", mid)
	if err != nil {
		return err
	}
	var roster []string
	for rows.Next() {
		var sid string
		if err = rows.Scan(&sid); err != nil {
			rows.Close()
			return err
		}
		roster = append(roster, sid)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	if len(roster) == 0 {
		return fmt.Errorf("match has no roster")
	}
	for _, sid := range roster {
		name, ok := names[sid]
		if !ok {
			return fmt.Errorf("Demo name missing for roster identity %s", sid)
		}
		if _, err = tx.Exec("UPDATE match_players SET display_name=? WHERE match_id=? AND steamid=?", name, mid, sid); err != nil {
			return err
		}
		for _, table := range []string{"events", "bomb_events"} {
			if _, err = tx.Exec("UPDATE "+table+" SET player_name=? WHERE match_id=? AND player_steamid=?", name, mid, sid); err != nil {
				return err
			}
		}
		for _, table := range []string{"kills", "damages"} {
			for _, prefix := range []string{"attacker", "victim"} {
				if _, err = tx.Exec("UPDATE "+table+" SET "+prefix+"_name=? WHERE match_id=? AND "+prefix+"_steamid=?", name, mid, sid); err != nil {
					return err
				}
			}
		}
	}
	for _, table := range []string{"events", "bomb_events", "kills", "damages"} {
		rows, err := tx.Query("SELECT id,data_json FROM "+table+" WHERE match_id=? AND data_json IS NOT NULL", mid)
		if err != nil {
			return err
		}
		type update struct {
			id   int64
			data string
		}
		var updates []update
		for rows.Next() {
			var id int64
			var raw string
			if err = rows.Scan(&id, &raw); err != nil {
				rows.Close()
				return err
			}
			data, changed, e := renamedPayload(raw, names)
			if e != nil {
				rows.Close()
				return e
			}
			if changed {
				updates = append(updates, update{id, data})
			}
		}
		if err = rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()
		for _, row := range updates {
			if _, err = tx.Exec("UPDATE "+table+" SET data_json=? WHERE id=?", row.data, row.id); err != nil {
				return err
			}
		}
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	fmt.Printf("OK Demo names refreshed match_id %d players %d; statistics and identities preserved\n", mid, len(roster))
	return nil
}
