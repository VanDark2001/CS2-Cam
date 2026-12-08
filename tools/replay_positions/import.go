package main

// The application importer shares the same native demo reader as replay export.
// All business rows are replaced in one SQLite transaction; parser failures leave
// the previously committed match intact. Statistical aggregation remains Java.
import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"

	demoinfocs "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/common"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/events"
	"github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/msg"
	_ "modernc.org/sqlite"
)

var weaponPrefix = regexp.MustCompile(`^5e[_-](?:2024pass\d*[_-])?`)
var weaponSuffix = regexp.MustCompile(`(?:_txz\d+|_vip)+$`)

func normalizeWeapon(s string) string {
	s = weaponSuffix.ReplaceAllString(weaponPrefix.ReplaceAllString(strings.ToLower(strings.TrimSpace(s)), ""), "")
	switch s {
	case "m4a1_silencer", "m4a1silencer", "m4a1slencer":
		return "m4a1s"
	case "fiveseven":
		return "fn57"
	}
	return s
}
func setStage(s string) {
	if f := os.Getenv("CS2_PARSE_STAGE_FILE"); f != "" {
		_ = os.WriteFile(f, []byte(s), 0600)
	}
}
func finite(n float64) any {
	if math.IsNaN(n) || math.IsInf(n, 0) {
		return nil
	}
	return n
}
func jsonText(v any) string {
	b, e := json.Marshal(v)
	if e != nil {
		panic(e)
	}
	return string(b)
}

type importPlayer struct {
	Name   string
	Team   int
	Damage any
	Clan   string
}
type trajectory struct {
	Entity  int          `json:"entity_id"`
	SteamID string       `json:"steamid"`
	Kind    string       `json:"grenade_type"`
	Points  [][4]float64 `json:"points"`
}
type importer struct {
	p                      demoinfocs.Parser
	conn                   *sql.Conn
	ctx                    context.Context
	mid                    int64
	start                  int
	announced              bool
	err                    error
	mapName, server, patch string
	roster                 map[string]*importPlayer
	winners                []string
	lastRoundEnd, lastTick int
	paths                  map[string]*trajectory
	statements             map[string]*sql.Stmt
	positionCount          int
	lastHUD                map[string]string
}

func (i *importer) exec(query string, args ...any) {
	if i.err != nil {
		return
	}
	s := i.statements[query]
	if s == nil {
		s, i.err = i.conn.PrepareContext(i.ctx, query)
		if i.err != nil {
			return
		}
		i.statements[query] = s
	}
	_, i.err = s.ExecContext(i.ctx, args...)
	if i.err != nil {
	}
}
func (i *importer) event(name string, tick int, data map[string]any) {
	i.exec("INSERT INTO events(match_id,event_name,tick,player_steamid,player_name,is_warmup,data_json) VALUES(?,?,?,?,?,0,?)", i.mid, name, tick, data["user_steamid"], data["user_name"], jsonText(data))
}
func (i *importer) player(id int) *common.Player {
	if id < 0 {
		return nil
	}
	if id <= 65535 {
		id &= 255
	}
	return i.p.GameState().Participants().AllByUserID()[id]
}
func (i *importer) enrich(row map[string]any, prefix string, p *common.Player) {
	if p == nil || p.SteamID64 == 0 {
		return
	}
	row[prefix+"_steamid"] = strconv.FormatUint(p.SteamID64, 10)
	row[prefix+"_name"] = playerName(p)
	row[prefix+"_team_num"] = int(p.Team)
	if p.PlayerPawnEntity() != nil {
		v := p.Position()
		row[prefix+"_X"] = finite(v.X)
		row[prefix+"_Y"] = finite(v.Y)
		row[prefix+"_Z"] = finite(v.Z)
		row[prefix+"_yaw"] = finite(float64(p.ViewDirectionX()))
	}
}

var importedEvents = map[string]bool{}

func init() {
	for _, n := range strings.Fields("player_death player_hurt bomb_planted bomb_defused bomb_exploded bomb_beginplant bomb_begindefuse round_prestart round_freeze_end round_end round_officially_ended round_announce_match_start cs_win_panel_match player_connect_full player_disconnect player_spawn smokegrenade_detonate smokegrenade_expired inferno_startburn inferno_expire flashbang_detonate weapon_fire grenade_thrown hegrenade_detonate decoy_started decoy_detonate") {
		importedEvents[n] = true
	}
}
func keyValue(v *msg.CMsgSource1LegacyGameEventKeyT) any {
	switch v.GetType() {
	case 1:
		return v.GetValString()
	case 2:
		return finite(float64(v.GetValFloat()))
	case 3, 8:
		return int(v.GetValLong())
	case 4, 9:
		return int(v.GetValShort())
	case 5:
		return int(v.GetValByte())
	case 6:
		return v.GetValBool()
	case 7:
		return strconv.FormatUint(v.GetValUint64(), 10)
	}
	return nil
}
func intValue(v any) int {
	switch n := v.(type) {
	case int:
		return n
	case int32:
		return int(n)
	case float64:
		return int(n)
	}
	return 0
}
func (i *importer) gameEvent(e events.GenericGameEvent) {
	if e.Name == "round_end" || e.Name == "round_prestart" || e.Name == "round_officially_ended" {
		return
	}
	if !importedEvents[e.Name] || i.err != nil {
		return
	}
	tick := i.p.GameState().IngameTick()
	row := map[string]any{"tick": tick, "round": i.p.GameState().TotalRoundsPlayed() + 1}
	for k, v := range e.Data {
		row[k] = keyValue(v)
	}
	for _, pair := range [][2]string{{"userid", "user"}, {"attacker", "attacker"}, {"assister", "assister"}} {
		if v, ok := row[pair[0]]; ok {
			p := i.player(intValue(v))
			if p == nil {
				if handle := e.Data[pair[0]+"_pawn"]; handle != nil {
					p = i.p.GameState().Participants().FindByPawnHandle(uint64(handle.GetValLong()))
				}
			}
			i.enrich(row, pair[1], p)
			// The public event payload uses names/SteamIDs. Raw Source2 player
			// indices such as assister=65535 must not become a visible nickname.
			delete(row, pair[0])
		}
	}
	if e.Name == "round_announce_match_start" && !i.announced {
		i.start = tick
		i.announced = true
		i.winners = nil
	}
	if e.Name == "round_end" {
		side := intValue(row["winner"])
		if side == 2 {
			row["winner"] = "T"
		} else if side == 3 {
			row["winner"] = "CT"
		}
		if (side == 2 || side == 3) && (!i.announced || tick >= i.start) {
			i.winners = append(i.winners, fmt.Sprint(row["winner"]))
			i.lastRoundEnd = tick
		}
	}
	i.event(e.Name, tick, row)
	raw := jsonText(row)
	if e.Name == "player_disconnect" {
		if sid, ok := row["user_steamid"].(string); ok && sid != "" {
			i.exec("INSERT INTO player_positions(match_id,tick,steamid) VALUES(?,?,?)", i.mid, tick, sid)
		}
	}
	switch e.Name {
	case "player_death":
		i.exec("INSERT INTO kills(match_id,tick,attacker_steamid,attacker_name,victim_steamid,victim_name,weapon,headshot,data_json) VALUES(?,?,?,?,?,?,?,?,?)", i.mid, tick, row["attacker_steamid"], row["attacker_name"], row["user_steamid"], row["user_name"], normalizeWeapon(fmt.Sprint(row["weapon"])), row["headshot"], raw)
	case "player_hurt":
		i.exec("INSERT INTO damages(match_id,tick,attacker_steamid,attacker_name,victim_steamid,victim_name,health_damage,armor_damage,data_json) VALUES(?,?,?,?,?,?,?,?,?)", i.mid, tick, row["attacker_steamid"], row["attacker_name"], row["user_steamid"], row["user_name"], row["dmg_health"], row["dmg_armor"], raw)
	case "round_prestart", "round_freeze_end", "round_officially_ended":
		i.exec("INSERT INTO rounds(match_id,tick,start_type,round_number,data_json) VALUES(?,?,?,?,?)", i.mid, tick, e.Name, row["round"], raw)
	}
	if strings.HasPrefix(e.Name, "bomb_") {
		i.exec("INSERT INTO bomb_events(match_id,tick,event_name,player_steamid,player_name,site,data_json) VALUES(?,?,?,?,?,?,?)", i.mid, tick, e.Name, row["user_steamid"], row["user_name"], row["site"], raw)
	}
}
func (i *importer) frame() {
	gs := i.p.GameState()
	tick := gs.IngameTick()
	if i.err != nil || tick == i.lastTick {
		return
	}
	i.lastTick = tick
	for _, p := range gs.Participants().Playing() {
		pawn := p.PlayerPawnEntity()
		if p.SteamID64 == 0 || pawn == nil {
			continue
		}
		sid := strconv.FormatUint(p.SteamID64, 10)
		if !gs.IsWarmupPeriod() && (p.Team == 2 || p.Team == 3) {
			r := i.roster[sid]
			if r == nil {
				r = &importPlayer{}
				i.roster[sid] = r
			}
			r.Name = playerName(p)
			r.Team = int(p.Team)
			if tick == i.lastRoundEnd {
				r.Damage = optionalInt(p.Entity, "m_pActionTrackingServices.m_iDamage")
				if p.TeamState != nil {
					r.Clan = p.TeamState.ClanName()
				}
			}
		}
		if i.announced && tick < i.start {
			continue
		}
		pos := p.Position()
		if finite(pos.X) == nil || finite(pos.Y) == nil || finite(pos.Z) == nil {
			continue
		}
		valid := true
		for _, k := range []string{"m_cellX", "m_cellY", "m_cellZ", "m_vecX", "m_vecY", "m_vecZ"} {
			v, ok := pawn.PropertyValue("CBodyComponent." + k)
			if !ok || v.Any == nil {
				valid = false
				break
			}
		}
		if !valid {
			continue
		}
		inventory := []string{}
		for _, w := range p.Weapons() {
			if w != nil && w.Entity != nil {
				inventory = append(inventory, normalizeWeapon(weaponName(w)))
			}
		}
		if p.HasDefuseKit() {
			inventory = append(inventory, "defuser")
		}
		if p.HasHelmet() {
			inventory = append(inventory, "helmet")
		}
		sort.Strings(inventory)
		var weapon, yaw, alive any
		if w := p.ActiveWeapon(); w != nil && w.Entity != nil {
			weapon = normalizeWeapon(weaponName(w))
		}
		if v, ok := pawn.PropertyValue("m_angEyeAngles"); ok && v.Any != nil {
			yaw = finite(v.R3Vec().Y)
		}
		if v, ok := pawn.PropertyValue("m_lifeState"); ok && v.Any != nil {
			alive = v.UInt64() == 0
		}
		hp, armor, team, money := optionalInt(pawn, "m_iHealth"), optionalInt(pawn, "m_ArmorValue"), optionalInt(pawn, "m_iTeamNum"), optionalInt(p.Entity, "m_pInGameMoneyServices.m_iAccount")
		hud := jsonText([]any{hp, armor, alive, team, money, weapon, inventory})
		if tick%4 != 0 && i.lastHUD[sid] == hud {
			continue
		}
		i.lastHUD[sid] = hud
		i.exec("INSERT INTO player_positions(match_id,tick,steamid,x,y,z,yaw,health,armor,alive,team_number,money,weapon,inventory) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", i.mid, tick, sid, pos.X, pos.Y, pos.Z, yaw, hp, armor, alive, team, money, weapon, jsonText(inventory))
		i.positionCount++
	}
	if tick%4 == 0 {
		for _, g := range gs.GrenadeProjectiles() {
			if g.Entity == nil {
				continue
			}
			v := g.Position()
			if finite(v.X) == nil || finite(v.Y) == nil || finite(v.Z) == nil {
				continue
			}
			key := fmt.Sprintf("%d:%d", g.Entity.ID(), g.Entity.SerialNum())
			path := i.paths[key]
			if path == nil {
				sid := ""
				if g.Thrower != nil {
					sid = strconv.FormatUint(g.Thrower.SteamID64, 10)
				}
				kind := projectileName(g)
				if kind == "" {
					continue
				}
				path = &trajectory{Entity: g.Entity.ID(), SteamID: sid, Kind: kind}
				i.paths[key] = path
			}
			point := [4]float64{float64(tick), v.X, v.Y, v.Z}
			// Retain the observed time while a grenade rests before detonation.
			// The UI ends flight at the real detonation event, not its last move.
			path.Points = append(path.Points, point)
		}
	}
}
func schemaRoot() string {
	if p := os.Getenv("CS2_PROJECT_ROOT"); p != "" {
		return p
	}
	exe, _ := os.Executable()
	for _, r := range []string{filepath.Join(filepath.Dir(exe), "..", ".."), ".", "..", "../.."} {
		if _, e := os.Stat(filepath.Join(r, "sqlite_schema.sql")); e == nil {
			p, _ := filepath.Abs(r)
			return p
		}
	}
	return "."
}
func importDemo(demo, database string) (err error) {
	defer func() {
		if p := recover(); p != nil {
			err = fmt.Errorf("demo import: %v", p)
		}
	}()
	if demo == "" {
		return fmt.Errorf("demo is required")
	}
	demo, err = filepath.Abs(demo)
	if err != nil {
		return err
	}
	info, err := os.Stat(demo)
	if err != nil {
		return err
	}
	if database == "" {
		database = os.Getenv("CS2_DATABASE")
	}
	if database == "" {
		root := os.Getenv("CS2_DATA_ROOT")
		if root == "" {
			root = filepath.Join(schemaRoot(), "data")
		}
		database = filepath.Join(root, "csdemo.sqlite3")
	}
	database, err = filepath.Abs(database)
	if err != nil {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(database), 0755); err != nil {
		return err
	}
	setStage("database")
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
	for _, q := range []string{"PRAGMA busy_timeout=60000", "PRAGMA foreign_keys=ON", "PRAGMA journal_mode=WAL", "PRAGMA synchronous=FULL"} {
		if _, err = conn.ExecContext(ctx, q); err != nil {
			return err
		}
	}
	var version int
	if err = conn.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version > 2 {
		return fmt.Errorf("SQLite schema %d is newer than this importer", version)
	}
	if version < 2 {
		file := "sqlite_schema.sql"
		if version == 1 {
			file = "sqlite_schema_v2.sql"
		}
		schema, e := os.ReadFile(filepath.Join(schemaRoot(), file))
		if e != nil {
			return e
		}
		if _, err = conn.ExecContext(ctx, "BEGIN IMMEDIATE;\n"+string(schema)+"\nCOMMIT;"); err != nil {
			conn.ExecContext(ctx, "ROLLBACK")
			return err
		}
	}
	if _, err = conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return err
	}
	defer conn.ExecContext(ctx, "ROLLBACK")
	f, err := os.Open(demo)
	if err != nil {
		return err
	}
	defer f.Close()
	p := newParser(f)
	defer p.Close()
	i := &importer{p: p, conn: conn, ctx: ctx, roster: map[string]*importPlayer{}, paths: map[string]*trajectory{}, statements: map[string]*sql.Stmt{}, lastTick: -1, lastHUD: map[string]string{}}
	defer func() {
		for _, s := range i.statements {
			s.Close()
		}
	}()
	err = conn.QueryRowContext(ctx, "SELECT id FROM matches WHERE demo_file_path=?", demo).Scan(&i.mid)
	if err != nil && err != sql.ErrNoRows {
		return err
	}
	if i.mid != 0 {
		for _, t := range []string{"player_positions", "kills", "damages", "bomb_events", "events", "rounds", "match_players"} {
			if _, err = conn.ExecContext(ctx, "DELETE FROM "+t+" WHERE match_id=?", i.mid); err != nil {
				return err
			}
		}
	} else {
		r, e := conn.ExecContext(ctx, "INSERT INTO matches(demo_file_path) VALUES(?)", demo)
		if e != nil {
			return e
		}
		i.mid, e = r.LastInsertId()
		if e != nil {
			return e
		}
	}
	p.RegisterNetMessageHandler(func(h *msg.CDemoFileHeader) {
		i.mapName = h.GetMapName()
		i.patch = strconv.Itoa(int(h.GetPatchVersion()))
		i.server = h.GetServerName()
	})
	p.RegisterEventHandler(i.gameEvent)
	bindBlastParameters(p, func(tick int, data map[string]any) { i.event("grenade_blast_params", tick, data) })
	bindPauseTiming(p, func(tick int, data map[string]any) { i.event("replay_pause_skip", tick, data) })
	p.RegisterEventHandler(func(e events.RoundEnd) {
		tick := p.GameState().IngameTick()
		winner := ""
		if e.Winner == common.TeamTerrorists {
			winner = "T"
		}
		if e.Winner == common.TeamCounterTerrorists {
			winner = "CT"
		}
		row := map[string]any{"tick": tick, "round": len(i.winners) + 1, "winner": winner, "reason": int(e.Reason), "message": e.Message}
		if winner != "" && e.Reason != events.RoundEndReasonGameStart && (!i.announced || tick >= i.start) {
			i.winners = append(i.winners, winner)
			i.lastRoundEnd = tick
		}
		i.event("round_end", tick, row)
	})
	for _, name := range []string{"round_prestart", "round_officially_ended"} {
		name := name
		emit := func() {
			tick := p.GameState().IngameTick()
			row := map[string]any{"tick": tick, "round": len(i.winners) + 1}
			i.event(name, tick, row)
			i.exec("INSERT INTO rounds(match_id,tick,start_type,round_number,data_json) VALUES(?,?,?,?,?)", i.mid, tick, name, row["round"], jsonText(row))
		}
		if name == "round_prestart" {
			p.RegisterEventHandler(func(events.RoundStart) { emit() })
		} else {
			p.RegisterEventHandler(func(events.RoundEndOfficial) { emit() })
		}
	}
	p.RegisterEventHandler(func(e events.PlayerFlashed) {
		if e.Player == nil || e.Attacker == nil || e.Player.SteamID64 == 0 || e.Attacker.SteamID64 == 0 || e.Player.FlashDuration <= 0 {
			return
		}
		tick := p.GameState().IngameTick()
		row := map[string]any{"tick": tick, "blind_duration": e.Player.FlashDuration, "source": "demoinfocs-player-flashed"}
		i.enrich(row, "user", e.Player)
		i.enrich(row, "attacker", e.Attacker)
		i.event("player_blind", tick, row)
	})
	shapes := &shapeSink{i: i, smoke: map[string]*smokeGrid{}, last: map[string]string{}}
	utilities := newUtilityExporter(shapes)
	shapeFailed := false
	p.RegisterEventHandler(func(events.FrameDone) {
		i.frame()
		if !shapeFailed && i.err == nil {
			if e := utilities.frame(p.GameState(), p.GameState().IngameTick()); e != nil {
				shapeFailed = true
				fmt.Fprintln(os.Stderr, "[utility-shapes]", e)
			}
		}
	})
	setStage("demo stream")
	if err = p.ParseToEnd(); err != nil {
		if i.err != nil {
			return i.err
		}
		return err
	}
	if i.err != nil {
		return i.err
	}
	if i.mapName == "" || len(i.roster) == 0 || len(i.winners) == 0 {
		return fmt.Errorf("incomplete demo: map=%q roster=%d rounds=%d", i.mapName, len(i.roster), len(i.winners))
	}
	setStage("statistics")
	scores := scoreWinners(i.winners)
	i.exec("UPDATE matches SET map_name=?,patch_version=?,server_name=?,official_start_tick=?,warmup_end_tick=?,recorded_at=?,recording_time_source='file_last_modified',demo_sha256=?,final_score_t=?,final_score_ct=? WHERE id=?", i.mapName, i.patch, i.server, i.start, i.start, info.ModTime().Local().Format("2006-01-02 15:04:05"), os.Getenv("DEMO_SHA256"), scores[2], scores[3], i.mid)
	sids := []string{}
	for sid := range i.roster {
		sids = append(sids, sid)
	}
	sort.Strings(sids)
	names := map[int]map[string]bool{}
	for _, sid := range sids {
		r := i.roster[sid]
		i.exec("INSERT INTO players(steamid,name) VALUES(?,?) ON CONFLICT(steamid) DO UPDATE SET name=COALESCE(players.name,excluded.name)", sid, r.Name)
		i.exec("INSERT INTO match_players(match_id,steamid,team_number,display_name,total_damage) VALUES(?,?,?,?,?)", i.mid, sid, r.Team, r.Name, r.Damage)
		if r.Clan != "" {
			if names[r.Team] == nil {
				names[r.Team] = map[string]bool{}
			}
			names[r.Team][r.Clan] = true
		}
	}
	teamNames := map[string]string{}
	for team, candidates := range names {
		if len(candidates) == 1 {
			for name := range candidates {
				teamNames[strconv.Itoa(team)] = name
			}
		}
	}
	data := map[string]any{}
	for k, v := range teamNames {
		data[k] = v
	}
	i.event("match_team_names", 0, data)
	for _, path := range i.paths {
		points := [][4]float64{}
		for _, pt := range path.Points {
			if int(pt[0]) >= i.start {
				points = append(points, pt)
			}
		}
		if len(points) >= 2 {
			path.Points = points
			var data map[string]any
			_ = json.Unmarshal([]byte(jsonText(path)), &data)
			i.event("grenade_trajectory", int(points[0][0]), data)
		}
	}
	i.exec("UPDATE events SET is_warmup=(tick<?) WHERE match_id=? AND event_name<>'match_team_names'", i.start, i.mid)
	i.exec("DELETE FROM player_positions WHERE match_id=? AND tick<?", i.mid, i.start)
	i.exec("DELETE FROM events WHERE match_id=? AND event_name='round_prestart' AND tick<?", i.mid, i.start)
	i.exec("DELETE FROM rounds WHERE match_id=? AND start_type='round_prestart' AND tick<?", i.mid, i.start)
	i.event("flash_blinds_ready", i.start, map[string]any{"version": 1, "engine": "demoinfocs-v5.2.0"})
	i.event("replay_effects_ready", i.start, map[string]any{"version": 3, "features": strings.Fields("weapon_fire grenade_thrown hegrenade_detonate decoy_started decoy_detonate grenade_trajectory smoke_shapes inferno_shapes"), "shapes_complete": !shapeFailed})
	if i.err != nil {
		return i.err
	}
	setStage("commit")
	if _, err = conn.ExecContext(ctx, "COMMIT"); err != nil {
		return err
	}
	fmt.Printf("OK SQLite match_id %d map %s players %d rounds %d positions %d engine demoinfocs-v5.2.0\n", i.mid, i.mapName, len(i.roster), len(i.winners), i.positionCount)
	setStage("complete")
	return nil
}
func scoreWinners(winners []string) map[int]int {
	scores := map[int]int{2: 0, 3: 0}
	for idx, w := range winners {
		side := 3
		if w == "T" {
			side = 2
		}
		n := idx + 1
		swaps := 0
		if n <= 12 && len(winners) > 12 {
			swaps++
		}
		for b := 27; b < len(winners); b += 3 {
			if n <= b {
				swaps++
			}
		}
		if swaps%2 == 1 {
			side = 5 - side
		}
		scores[side]++
	}
	return scores
}
