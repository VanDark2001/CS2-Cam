"""Copy a consistent MySQL snapshot into a NEW SQLite file; never alter the source.

Uses MYSQL_* only for this explicit legacy migration. The application uses
CS2_DATABASE. IDs, nulls, JSON, names, dates and statistics are preserved.
"""
import argparse
from datetime import date, datetime
from decimal import Decimal
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import uuid

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from db_schema import connect, ensure_schema

TABLES = ('matches', 'players', 'match_players', 'rounds', 'events', 'kills',
          'damages', 'bomb_events', 'player_positions')


def normalize(value):
    if isinstance(value, (datetime, date)):
        return value.isoformat(sep=' ') if isinstance(value, datetime) else value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    return value


def update_digest(digest, row):
    digest.update(json.dumps(row, ensure_ascii=False, separators=(',', ':'),
                             allow_nan=False).encode('utf-8') + b'\n')


def copy_snapshot(source, destination):
    """The caller owns a read-only, repeatable-read MySQL snapshot."""
    ensure_schema(destination)
    report = {}
    destination.execute('BEGIN IMMEDIATE')
    try:
        for table in TABLES:
            with source.cursor() as cursor:
                cursor.execute(f'SELECT * FROM `{table}` WHERE 1=0')
                fields = [column[0] for column in cursor.description]
            available = {row[1] for row in destination.execute(f'PRAGMA table_info({table})')}
            if not set(fields) <= available:
                raise ValueError(f'Unrecognized source columns in {table}: {set(fields) - available}')
            if not all(re.fullmatch(r'[a-z_][a-z0-9_]*', field) for field in fields):
                raise ValueError('Invalid source column')
            order = 'id' if 'id' in fields else 'match_id,steamid' if table == 'match_players' else 'steamid'
            names = ','.join(f'"{field}"' for field in fields)
            digest = hashlib.sha256()
            count = 0
            # Stream large position tables without loading them into memory.
            import pymysql
            with source.cursor(pymysql.cursors.SSCursor) as cursor:
                cursor.execute(f'SELECT {names.replace(chr(34), "`")} FROM `{table}` ORDER BY {order}')
                while rows := cursor.fetchmany(5000):
                    rows = [tuple(normalize(value) for value in row) for row in rows]
                    destination.executemany(f'INSERT INTO {table}({names}) VALUES ({",".join("?" for _ in fields)})', rows)
                    for row in rows:
                        update_digest(digest, row)
                    count += len(rows)
                    if count % 500000 == 0:
                        print(f'{table}: {count} rows copied', flush=True)
            check = hashlib.sha256()
            copied = 0
            for row in destination.execute(f'SELECT {names} FROM {table} ORDER BY {order}'):
                update_digest(check, row)
                copied += 1
            if count != copied or digest.hexdigest() != check.hexdigest():
                raise RuntimeError(f'Row verification failed for {table}')
            report[table] = {'rows': count, 'sha256': digest.hexdigest()}
            print(f'{table}: {count} rows verified', flush=True)
        if destination.execute('PRAGMA foreign_key_check').fetchone():
            raise RuntimeError('Source has broken foreign key references; migration aborted')
        if destination.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise RuntimeError('SQLite integrity check failed')
        destination.commit()
        return report
    except BaseException:
        destination.rollback()
        raise


def migrate(destination, env_file=None):
    import pymysql
    if env_file:
        for raw in Path(env_file).read_text(encoding='utf-8-sig').splitlines():
            if '=' in raw and not raw.lstrip().startswith('#'):
                key, value = raw.split('=', 1)
                os.environ.setdefault(key.strip(), value.strip().strip('\"\''))
    destination = Path(destination).resolve()
    if destination.exists():
        raise FileExistsError('Destination already exists; it will not be overwritten')
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_name(destination.name + f'.migration-{uuid.uuid4().hex}.tmp')
    source = pymysql.connect(host=os.getenv('MYSQL_HOST', '127.0.0.1'),
                             port=int(os.getenv('MYSQL_PORT', '3306')),
                             user=os.getenv('MYSQL_USER', 'csdemo'),
                             password=os.getenv('MYSQL_PASSWORD', ''),
                             database=os.getenv('MYSQL_DATABASE', 'csdemo'), charset='utf8mb4')
    target = None
    try:
        with source.cursor() as cursor:
            cursor.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
            cursor.execute('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY')
        target = connect(database=str(temporary))
        report = copy_snapshot(source, target)
        target.execute('PRAGMA wal_checkpoint(TRUNCATE)')
        target.execute('PRAGMA journal_mode=DELETE')
        target.close()
        target = None
        # Windows rename fails if the destination exists; never overwrite a late creator.
        if destination.exists():
            raise FileExistsError('Destination appeared during migration; preserved')
        temporary.rename(destination)
        # Normal startup enables WAL again after a safely published migration.
        target = connect(database=str(destination))
        target.execute('PRAGMA journal_mode=WAL')
        target.close()
        target = None
        evidence = destination.with_suffix('.migration.json')
        evidence.write_text(json.dumps({'status': 'passed', 'source': 'MySQL',
                                       'destination': str(destination), 'tables': report},
                                      ensure_ascii=False, indent=2), encoding='utf-8')
        print(f'SQLITE_DATABASE={destination}', flush=True)
        return report
    finally:
        if target is not None:
            target.close()
        source.rollback()
        source.close()
        # Remove only files uniquely created by this migration, never a user database.
        for suffix in ('', '-wal', '-shm'):
            Path(str(temporary) + suffix).unlink(missing_ok=True)


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--output', type=Path, required=True)
    cli.add_argument('--env-file', type=Path)
    args = cli.parse_args()
    migrate(args.output, args.env_file)
