package main

import (
	"encoding/binary"
	"sort"
)

// Smoke journals are network occupancy/terrain observations, not the game's
// optical density texture. Unsupported records stay unknown. Never replace
// missing observations with a random outline or look ahead to a future frame.
type smokeGrid struct {
	seeds  [][3]int
	blocks map[int]uint64
	seen   map[int]string
	ready  bool
}

// Four-step, six-neighbour seed growth uses the game's 20-unit cells.
// Mixing that reconstruction with a 12-unit rendering pitch shrinks every
// dimension to 60%, even though its cell indices and terrain tests are valid.
const smokeCellUnits = 20.0

func morton(n, bits int) (x, y, z int) {
	for b := 0; b < bits; b++ {
		x |= ((n >> (3 * b)) & 1) << b
		y |= ((n >> (3*b + 1)) & 1) << b
		z |= ((n >> (3*b + 2)) & 1) << b
	}
	return
}
func mortonKey(x, y, z, bits int) int {
	n := 0
	for b := 0; b < bits; b++ {
		n |= ((x >> b) & 1) << (3 * b)
		n |= ((y >> b) & 1) << (3*b + 1)
		n |= ((z >> b) & 1) << (3*b + 2)
	}
	return n
}
func (g *smokeGrid) apply(blob []byte) bool {
	// Validate the entire journal before changing previously observed state.
	type record struct {
		seq int
		p   []byte
	}
	records := []record{}
	for offset := 0; offset < len(blob); {
		if offset+4 > len(blob) {
			return false
		}
		seq, n := int(binary.LittleEndian.Uint16(blob[offset:])), int(binary.LittleEndian.Uint16(blob[offset+2:]))
		offset += 4
		if n < 3 || offset+n > len(blob) {
			return false
		}
		p := blob[offset : offset+n]
		offset += n
		switch p[1] {
		case 0:
			if n != 3 {
				return false
			}
		case 2:
			if n < 5 || n != 5+int(binary.LittleEndian.Uint16(p[2:]))*10 {
				return false
			}
		case 3:
			seeds := int(p[2])
			o := 3 + seeds*8
			if o+3 > n || n != o+3+int(binary.LittleEndian.Uint16(p[o:]))*10 {
				return false
			}
		default:
			return false
		}
		if p[1] == 3 {
			for j := 0; j < int(p[2]); j++ {
				o := 3 + j*8
				if p[o] >= 32 || p[o+1] >= 32 || p[o+2] >= 32 {
					return false
				}
			}
		}
		if p[1] == 2 || p[1] == 3 {
			o := 2
			if p[1] == 3 {
				o = 3 + int(p[2])*8
			}
			count := int(binary.LittleEndian.Uint16(p[o:]))
			o += 2
			for j := 0; j < count; j++ {
				if binary.LittleEndian.Uint16(p[o+j*10:]) >= 512 {
					return false
				}
			}
		}
		records = append(records, record{seq, p})
	}
	for _, r := range records {
		if g.seen != nil && g.seen[r.seq] == string(r.p) {
			continue
		}
		p := r.p
		if p[1] == 0 {
			continue
		}
		if p[1] == 3 {
			g.seeds = nil
			g.blocks = map[int]uint64{}
			g.seen = map[int]string{}
			g.ready = true
			for j := 0; j < int(p[2]); j++ {
				o := 3 + j*8
				if p[o] >= 32 || p[o+1] >= 32 || p[o+2] >= 32 {
					g.ready = false
					return false
				}
				g.seeds = append(g.seeds, [3]int{int(p[o]), int(p[o+1]), int(p[o+2])})
			}
		}
		if !g.ready {
			return false
		}
		o := 2
		if p[1] == 3 {
			o = 3 + int(p[2])*8
		}
		n := int(binary.LittleEndian.Uint16(p[o:]))
		o += 2
		for j := 0; j < n; j++ {
			key := int(binary.LittleEndian.Uint16(p[o:]))
			if key >= 512 {
				g.ready = false
				return false
			}
			g.blocks[key] = binary.LittleEndian.Uint64(p[o+2:])
			o += 10
		}
		g.seen[r.seq] = string(p)
	}
	return g.ready
}
func voxelIndex(x, y, z int) int { return x + 32*y + 1024*z }
func (g *smokeGrid) volume() map[int]bool {
	free := func(x, y, z int) bool {
		if x < 0 || y < 0 || z < 0 || x >= 32 || y >= 32 || z >= 32 {
			return false
		}
		mask, known := g.blocks[mortonKey(x/4, y/4, z/4, 3)]
		return known && mask&(uint64(1)<<mortonKey(x%4, y%4, z%4, 2)) == 0
	}
	volume := map[int]bool{}
	front := [][3]int{}
	for _, s := range g.seeds {
		if free(s[0], s[1], s[2]) {
			volume[voxelIndex(s[0], s[1], s[2])] = true
			front = append(front, s)
		}
	}
	for step := 0; step < 4; step++ {
		next := [][3]int{}
		for _, v := range front {
			for _, d := range [][3]int{{1, 0, 0}, {-1, 0, 0}, {0, 1, 0}, {0, -1, 0}, {0, 0, 1}, {0, 0, -1}} {
				x, y, z := v[0]+d[0], v[1]+d[1], v[2]+d[2]
				idx := voxelIndex(x, y, z)
				if !volume[idx] && free(x, y, z) {
					volume[idx] = true
					next = append(next, [3]int{x, y, z})
				}
			}
		}
		front = next
	}
	return volume
}

type shapeSink struct {
	i     *importer
	smoke map[string]*smokeGrid
	last  map[string]string
}

func runs(cells map[[2]int]bool) [][3]int {
	points := make([][2]int, 0, len(cells))
	for p := range cells {
		points = append(points, p)
	}
	sort.Slice(points, func(a, b int) bool {
		if points[a][1] != points[b][1] {
			return points[a][1] < points[b][1]
		}
		return points[a][0] < points[b][0]
	})
	out := [][3]int{}
	for _, p := range points {
		n := len(out)
		if n > 0 && out[n-1][0] == p[1] && out[n-1][2] == p[0] {
			out[n-1][2]++
		} else {
			out = append(out, [3]int{p[1], p[0], p[0] + 1})
		}
	}
	return out
}
func (s *shapeSink) Encode(value any) error {
	row := value.(map[string]any)
	life := row["lifecycle"].(string)
	tick := row["tick"].(int)
	kind := row["kind"].(string)
	if row["event_name"] == "utility_shape_end" {
		delete(s.smoke, life)
		delete(s.last, life)
		s.i.event("utility_shape_end", tick, row)
		return s.i.err
	}
	data := map[string]any{"kind": kind, "lifecycle": life, "entity_id": row["entity_id"], "x": row["x"], "y": row["y"], "z": row["z"], "user_steamid": row["steamid"], "source": "network", "state": "known"}
	if kind == "smoke" {
		grid := s.smoke[life]
		if grid == nil {
			grid = &smokeGrid{}
			s.smoke[life] = grid
		}
		blob := row["data"].([]byte)
		if !grid.apply(blob) {
			data["state"] = "unknown"
		} else {
			x, y, z := row["x"].(float64), row["y"].(float64), row["z"].(float64)
			layers := map[string]map[[2]int]bool{"all": {}, "upper": {}, "lower": {}}
			for idx := range grid.volume() {
				vx, vy, vz := idx%32, (idx/32)%32, idx/1024
				p := [2]int{vx, vy}
				layers["all"][p] = true
				floor := "upper"
				if z+(float64(vz)-15.5)*smokeCellUnits < -495 {
					floor = "lower"
				}
				layers[floor][p] = true
			}
			projected := map[string][][3]int{}
			for floor, cells := range layers {
				projected[floor] = runs(cells)
			}
			data["origin"] = []float64{x - 16*smokeCellUnits, y - 16*smokeCellUnits}
			data["step"] = smokeCellUnits
			data["geometry_version"] = 2
			data["layers"] = projected
			data["source"] = "network-voxel-reconstruction"
		}
	} else {
		data["cells"] = row["cells"]
		data["radius"] = 30
		data["source"] = "network-active-fire-cells"
	}
	stamp := jsonText(data)
	if s.last[life] == stamp {
		return nil
	}
	s.last[life] = stamp
	s.i.event("utility_shape", tick, data)
	return s.i.err
}
