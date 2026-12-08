"""Create a smaller replay database; never modify or replace the source."""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from replay_positions import compact_position_values


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--source', type=Path, required=True)
    ap.add_argument('--output', type=Path, required=True)
    args = ap.parse_args()
    source, output = args.source.resolve(strict=True), args.output.resolve()
    if output.exists() or source == output:
        raise ValueError('Output must be a new file')
    output.parent.mkdir(parents=True, exist_ok=True)
    src = sqlite3.connect(source.as_uri() + '?mode=ro', uri=True)
    dst = sqlite3.connect(output)
    src.execute('BEGIN')  # Consistent read snapshot even if the app is open.
    schema = src.execute("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").fetchall()
    tables = [name for kind, name, sql in schema if kind == 'table']
    for kind, name, sql in schema:
        if kind == 'table':
            dst.execute(sql)
    report = {}
    for table in tables:
        if table == 'player_positions':
            continue
        columns = len(src.execute('PRAGMA table_info("' + table + '")').fetchall())
        sql = 'INSERT INTO "' + table + '" VALUES(' + ','.join('?' for _ in range(columns)) + ')'
        digest = hashlib.sha256()
        count = 0
        for row in src.execute('SELECT * FROM "' + table + '" ORDER BY rowid'):
            dst.execute(sql, row)
            digest.update(repr(row).encode('utf-8'))
            count += 1
        verify = hashlib.sha256()
        for row in dst.execute('SELECT * FROM "' + table + '" ORDER BY rowid'):
            verify.update(repr(row).encode('utf-8'))
        if verify.digest() != digest.digest():
            raise RuntimeError('Non-position data changed: ' + table)
        report[table] = count
    cols = 'match_id,tick,steamid,x,y,z,yaw,health,armor,alive,team_number,money,weapon,inventory,id'
    insert = 'INSERT INTO player_positions(' + cols + ') VALUES(' + ','.join('?' for _ in range(15)) + ')'
    before = src.execute('SELECT COUNT(*) FROM player_positions').fetchone()[0]
    kept = 0
    for (match_id,) in src.execute('SELECT DISTINCT match_id FROM player_positions'):
        rows = src.execute('SELECT ' + cols + ' FROM player_positions WHERE match_id=? ORDER BY tick,id', (match_id,))
        batch = []
        for value in compact_position_values(rows):
            batch.append(value)
            kept += 1
            if len(batch) >= 5000:
                dst.executemany(insert, batch)
                batch.clear()
        if batch:
            dst.executemany(insert, batch)
        print('Copied match', match_id, 'positions kept so far', kept, flush=True)
    for kind, name, sql in schema:
        if kind != 'table' and name not in ('idx_positions_player_tick_xy', 'idx_positions_player_xy_tick'):
            dst.execute(sql)
    # Preserve allocation counters even for deleted rows.
    dst.execute('DELETE FROM sqlite_sequence')
    dst.executemany('INSERT INTO sqlite_sequence VALUES(?,?)', src.execute('SELECT * FROM sqlite_sequence'))
    version = src.execute('PRAGMA user_version').fetchone()[0]
    dst.execute('PRAGMA user_version=' + str(version))
    dst.commit()
    integrity = dst.execute('PRAGMA integrity_check').fetchone()[0]
    if integrity != 'ok' or dst.execute('PRAGMA foreign_key_check').fetchone():
        raise RuntimeError('Database integrity validation failed')
    report.update(source_bytes=source.stat().st_size, output_bytes=output.stat().st_size,
                  positions_before=before, positions_after=kept, integrity=integrity,
                  non_position_data='SHA-256 verified, unchanged', source=str(source), output=str(output))
    output.with_suffix('.report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False), flush=True)
    src.close()
    dst.close()


if __name__ == '__main__':
    main()
