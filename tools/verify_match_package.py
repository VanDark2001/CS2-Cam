"""Round-trip a real match into a disposable SQLite file, never the source DB."""
import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path
import subprocess
import time
import urllib.request
import uuid
import zipfile

import sqlite3
from db_schema import ensure_schema, connect
from init_mysql import load_local_env


def api(port, route, data=None):
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}/api{route}",
        data=None if data is None else json.dumps(data).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.load(response)


def wait_job(port, job):
    previous = None
    for _ in range(1200):
        result = api(port, f"/match-packages/jobs/{job['jobId']}")
        if result.get("message") != previous:
            previous = result.get("message")
            print(previous, flush=True)
        if result["status"] == "failed":
            raise RuntimeError(result["message"])
        if result["status"] == "completed":
            return result
        time.sleep(1)
    raise TimeoutError("Match package task timed out")


def upload(port, archive):
    boundary = "csdemo-" + uuid.uuid4().hex
    prefix = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="match.csdemo"\r\nContent-Type: application/octet-stream\r\n\r\n').encode()
    suffix = f"\r\n--{boundary}--\r\n".encode()
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=120)
    try:
        connection.putrequest("POST", "/api/match-packages/import")
        connection.putheader("Content-Type", f"multipart/form-data; boundary={boundary}")
        connection.putheader("Content-Length", str(len(prefix) + archive.stat().st_size + len(suffix)))
        connection.endheaders()
        connection.send(prefix)
        with archive.open("rb") as file:
            while block := file.read(1024 * 1024):
                connection.send(block)
        connection.send(suffix)
        response = connection.getresponse()
        result = json.load(response)
        if response.status != 200:
            raise RuntimeError(result)
        return result
    finally:
        connection.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--match", type=int, default=22)
    parser.add_argument("--source-port", type=int, default=8092)
    parser.add_argument("--receiver-port", type=int, default=8093)
    parser.add_argument("--scope", choices=("match", "favorites"), default="match")
    parser.add_argument("--wait-for-ui", action="store_true")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    load_local_env()
    database = "csdemo_package_test_" + uuid.uuid4().hex[:12]
    work = root / ".cache" / database
    work.mkdir(parents=True)
    server_root = work / "server"
    server_root.mkdir()
    process = None
    log = (work / "receiver.log").open("wb")
    try:
        database_file = work / 'csdemo.sqlite3'
        test_db = connect(database=str(database_file))
        try:
            ensure_schema(test_db)
        finally:
            test_db.close()
        env = os.environ.copy()
        env['CS2_DATABASE'] = str(database_file)
        marker = json.loads((root / 'server/.cache/electron-backend.json').read_text(encoding='utf-8'))
        jar = root / 'server' / marker['jar']
        process = subprocess.Popen(["java", "-jar", str(jar), f"--server.port={args.receiver_port}"], cwd=server_root, env=env, stdout=log, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        for _ in range(90):
            try:
                api(args.receiver_port, "/health/db")
                break
            except OSError:
                time.sleep(1)
        else:
            raise RuntimeError("Receiver did not start; inspect receiver.log")
        match = api(args.source_port, f"/matches/{args.match}")
        recordings = api(args.source_port, f"/pov/exports?matchId={args.match}")
        identities = recordings[0]["players"][:1] if args.scope == "favorites" and recordings else match["players"][:2]
        selected_round = recordings[0]["round"] if args.scope == "favorites" and recordings else 1
        favorite = {"matchId": args.match, "round": selected_round, "title": "portable named favorite", "note": "portable round-trip verification", "players": [{"steamid": player["steamid"], "name": player["name"]} for player in identities]}
        result = wait_job(args.source_port, api(args.source_port, f"/matches/{args.match}/package", {"favorites": [favorite], "scope": args.scope}))
        archive = work / "match.csdemo"
        with urllib.request.urlopen(f"http://127.0.0.1:{args.source_port}{result['downloadUrl']}", timeout=120) as response, archive.open("wb") as output:
            while block := response.read(1024 * 1024):
                output.write(block)
        with zipfile.ZipFile(archive) as zip_file:
            manifest = json.loads(zip_file.read("manifest.json"))
            assert ("demo/source.dem" in zip_file.namelist()) == (args.scope == "match")
            assert manifest["scope"] == args.scope
            if args.scope == "favorites":
                assert result["viewCount"] == 1 and result["missingViews"] == 0
                for pov in manifest["povs"]:
                    assert pov["round"] == selected_round
                    assert {player["steamid"] for player in pov["players"]} <= {player["steamid"] for player in favorite["players"]}
            for entry in manifest["files"]:
                digest = hashlib.sha256()
                with zip_file.open(entry["path"]) as file:
                    while block := file.read(1024 * 1024):
                        digest.update(block)
                assert digest.hexdigest() == entry["sha256"], entry["path"]
        imported = wait_job(args.receiver_port, upload(args.receiver_port, archive))
        imported_id = imported["matchId"]
        assert imported_id != args.match
        assert imported["favorites"][0]["note"] == favorite["note"]
        assert imported["favorites"][0]["title"] == favorite["title"]
        test_db = connect(database=str(database_file))
        try:
            with test_db.cursor() as cursor:
                for table, expected in manifest["rows"].items():
                    cursor.execute(f"SELECT COUNT(*) FROM `{table}`")
                    assert cursor.fetchone()[0] == expected, table
                cursor.execute("SELECT COUNT(DISTINCT steamid) FROM player_positions WHERE x IS NOT NULL AND y IS NOT NULL")
                assert cursor.fetchone()[0] == len(match["players"])
                cursor.execute("SELECT COUNT(*) FROM events e LEFT JOIN rounds r ON r.id=e.round_id WHERE e.round_id IS NOT NULL AND (r.id IS NULL OR r.match_id<>e.match_id)")
                assert cursor.fetchone()[0] == 0
        finally:
            test_db.close()
        povs = api(args.receiver_port, f"/pov/exports?matchId={imported_id}")
        restored_match = api(args.receiver_port, f"/matches/{imported_id}")
        assert restored_match["map"] == match["map"]
        assert restored_match["date"] == match["date"]
        restored_players = {player["steamid"]: player for player in restored_match["players"]}
        for player in match["players"]:
            for field in ("teamNumber", "name", "kills", "assists", "deaths", "adr", "rating", "we"):
                assert restored_players[player["steamid"]][field] == player[field], (player["steamid"], field)
        assert len(povs) == len(manifest["povs"])
        for pov in povs:
            for video in pov["files"]:
                request = urllib.request.Request(f"http://127.0.0.1:{args.receiver_port}{video['url']}", headers={"Range": "bytes=0-31"})
                with urllib.request.urlopen(request) as response:
                    assert response.status == 206
                    assert len(response.read()) == 32
        repeated = wait_job(args.receiver_port, upload(args.receiver_port, archive))
        assert repeated["duplicate"] and repeated["matchId"] == imported_id
        assert len(api(args.receiver_port, f"/pov/exports?matchId={imported_id}")) == len(povs)
        if args.scope == "match" and recordings:
            subset = {**favorite, "round": recordings[0]["round"], "players": recordings[0]["players"][:1]}
            scoped = wait_job(args.source_port, api(args.source_port, f"/matches/{args.match}/package", {"favorites": [subset], "scope": "favorites"}))
            scoped_archive = work / "favorites.csdemo"
            with urllib.request.urlopen(f"http://127.0.0.1:{args.source_port}{scoped['downloadUrl']}", timeout=120) as response, scoped_archive.open("wb") as output:
                while block := response.read(1024 * 1024):
                    output.write(block)
            merged = wait_job(args.receiver_port, upload(args.receiver_port, scoped_archive))
            assert merged["duplicate"] and merged["matchId"] == imported_id
            assert len(api(args.receiver_port, f"/pov/exports?matchId={imported_id}")) == len(povs), "subset must not duplicate a player already in a full recording"
        print(json.dumps({"match": args.match, "importedId": imported_id, "counts": manifest["rows"], "povGroups": len(povs), "duplicateImport": "passed", "archive": str(archive)}, ensure_ascii=False), flush=True)
        if args.wait_for_ui:
            marker = work / "finish-ui-check"
            print(f"Receiver ready for UI checks. Finish by creating: {marker}", flush=True)
            while not marker.exists():
                time.sleep(1)
    finally:
        if process:
            process.terminate()
            try:
                process.wait(timeout=30)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        log.close()
        # Retain the isolated SQLite file and diagnostic evidence under .cache.



if __name__ == "__main__":
    main()
