"""Fill team labels for existing matches without reparsing statistics or replay."""
import argparse
from pathlib import Path
import sqlite3
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from demoparser2 import DemoParser
from team_names import extract_team_names, replace_team_names


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--database', type=Path, required=True)
    args = ap.parse_args()
    with sqlite3.connect(args.database.resolve(strict=True), timeout=60) as connection:
        matches = connection.execute('SELECT id,demo_file_path,COALESCE(official_start_tick,0) FROM matches').fetchall()
        for match_id, file, official_tick in matches:
            demo = Path(file)
            if not demo.is_file():
                print(f'Match {match_id}: original Demo missing; skipped')
                continue
            roster = [{'steamid': sid, 'team_number': team} for sid, team in
                      connection.execute('SELECT steamid,team_number FROM match_players WHERE match_id=?', (match_id,))]
            try:
                names = extract_team_names(DemoParser(str(demo)), roster, official_tick)
            except Exception as exc:
                print(f'Match {match_id}: team labels unavailable: {exc}')
                continue
            replace_team_names(connection, match_id, names)
            print(f'Match {match_id}: {names}')


if __name__ == '__main__':
    main()
