"""清空 CS2 Demo Show 的 SQLite 业务数据，保留表结构。

默认要求显式确认：
    .venv312\\Scripts\\python.exe clear_database.py --yes
"""

import argparse
import os
from pathlib import Path

from db_schema import connect, settings


TABLES = (
    "player_positions",
    "bomb_events",
    "damages",
    "kills",
    "events",
    "rounds",
    "match_players",
    "matches",
    "players",
)


def load_local_env() -> None:
    env_file = Path(__file__).with_name(".env")
    if not env_file.is_file():
        return
    for raw_line in env_file.read_text(encoding="utf-8-sig").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


def clear_database() -> None:
    config = settings()
    connection = connect(config["user"], config["password"], config["database"])
    try:
        with connection.cursor() as cursor:
            cursor.execute("BEGIN IMMEDIATE")
            for table in TABLES:
                cursor.execute(f'DELETE FROM "{table}"')
            cursor.execute('DELETE FROM sqlite_sequence')
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()
    print(f"已清空数据库业务数据，保留表结构：{config['database']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="清空 CS2 Demo Show SQLite 数据")
    parser.add_argument("--yes", action="store_true", help="确认删除所有业务数据")
    args = parser.parse_args()
    load_local_env()
    if not args.yes:
        raise SystemExit("此操作会清空全部比赛、玩家和解析数据；请使用 --yes 确认。")
    clear_database()

