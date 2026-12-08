package main

import (
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"

	demoinfocs "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs"
	st "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/sendtables"
)

type utilityExporter struct {
	encoder  interface{ Encode(any) error }
	previous map[string]string
	live     map[string]map[string]any
}

func newUtilityExporter(encoder interface{ Encode(any) error }) *utilityExporter {
	return &utilityExporter{encoder, map[string]string{}, map[string]map[string]any{}}
}

func propertyNumber(entity st.Entity, name string) (int, bool) {
	v, ok := entity.PropertyValue(name)
	if !ok {
		return 0, false
	}
	switch n := v.Any.(type) {
	case uint64:
		return int(n), true
	case int32:
		return int(n), true
	case uint32:
		return int(n), true
	case int64:
		return int(n), true
	case int:
		return n, true
	}
	return 0, false
}

func utilityIdentity(entity st.Entity, kind string) (string, map[string]any) {
	key := fmt.Sprintf("%s:%d:%d", kind, entity.ID(), entity.SerialNum())
	return key, map[string]any{"kind": kind, "entity_id": entity.ID(), "serial": entity.SerialNum(), "lifecycle": key}
}

func (u *utilityExporter) frame(gs demoinfocs.GameState, tick int) (err error) {
	defer func() {
		if failure := recover(); failure != nil {
			err = fmt.Errorf("utility network schema: %v", failure)
		}
	}()
	present := map[string]bool{}
	for _, grenade := range gs.GrenadeProjectiles() {
		entity := grenade.Entity
		if entity == nil || !strings.Contains(strings.ToLower(entity.ServerClass().Name()), "smoke") {
			continue
		}
		size, ok := propertyNumber(entity, "m_nVoxelFrameDataSize")
		if !ok || size < 6 || size > 8192 {
			continue
		}
		key, identity := utilityIdentity(entity, "smoke")
		present[key] = true
		u.live[key] = identity
		update, _ := propertyNumber(entity, "m_nVoxelUpdate")
		stamp := fmt.Sprintf("%d:%d", update, size)
		if u.previous[key] == stamp {
			continue
		}
		blob := make([]byte, size)
		valid := true
		for i := range blob {
			value, found := propertyNumber(entity, fmt.Sprintf("m_VoxelFrameData.%04d", i))
			if !found || value < 0 || value > 255 {
				valid = false
				break
			}
			blob[i] = byte(value)
		}
		if !valid {
			continue
		}
		position := entity.Position()
		if value, found := entity.PropertyValue("m_vSmokeDetonationPos"); found && value.Any != nil {
			position = value.R3Vec()
		}
		if math.IsNaN(position.X) || math.IsNaN(position.Y) || math.IsNaN(position.Z) {
			continue
		}
		row := map[string]any{"event_name": "smoke_voxel_frame", "tick": tick, "data": blob, "update": update, "x": position.X, "y": position.Y, "z": position.Z}
		for name, value := range identity {
			row[name] = value
		}
		if grenade.Thrower != nil {
			row["steamid"] = strconv.FormatUint(grenade.Thrower.SteamID64, 10)
		}
		if err := u.encoder.Encode(row); err != nil {
			return err
		}
		u.previous[key] = stamp
	}
	for _, inferno := range gs.Infernos() {
		entity := inferno.Entity
		if entity == nil {
			continue
		}
		key, identity := utilityIdentity(entity, "fire")
		present[key] = true
		u.live[key] = identity
		cells := [][3]float64{}
		for _, fire := range inferno.Fires().Active().List() {
			if math.IsNaN(fire.X) || math.IsNaN(fire.Y) || math.IsNaN(fire.Z) {
				continue
			}
			cells = append(cells, [3]float64{math.Round(fire.X*100) / 100, math.Round(fire.Y*100) / 100, math.Round(fire.Z*100) / 100})
		}
		encoded, _ := json.Marshal(cells)
		stamp := string(encoded)
		if u.previous[key] == stamp {
			continue
		}
		position := entity.Position()
		row := map[string]any{"event_name": "inferno_cells", "tick": tick, "cells": cells, "x": position.X, "y": position.Y, "z": position.Z}
		for name, value := range identity {
			row[name] = value
		}
		if thrower := inferno.Thrower(); thrower != nil {
			row["steamid"] = strconv.FormatUint(thrower.SteamID64, 10)
		}
		if err := u.encoder.Encode(row); err != nil {
			return err
		}
		u.previous[key] = stamp
	}
	for key, identity := range u.live {
		if present[key] {
			continue
		}
		row := map[string]any{"event_name": "utility_shape_end", "tick": tick}
		for name, value := range identity {
			row[name] = value
		}
		if err := u.encoder.Encode(row); err != nil {
			return err
		}
		delete(u.live, key)
		delete(u.previous, key)
	}
	return nil
}
