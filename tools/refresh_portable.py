"""Refresh application files in an existing portable folder, preserving runtimes/data."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import uuid
import zipfile

from build_portable import APP_FILES, POV_FILES, ROOT, ROOT_SCRIPTS, copy_file, copy_tree, copy_go_licenses, find, run


def require_closed(app):
    # Inspect executable paths, including bundled Java/MySQL, without terminating anything.
    powershell = Path(os.environ['SystemRoot']) / 'System32/WindowsPowerShell/v1.0/powershell.exe'
    environment = dict(os.environ, CS2_REFRESH_APP=str(app) + os.sep)
    result = subprocess.run([
        str(powershell), '-NoProfile', '-NonInteractive', '-Command',
        "$ErrorActionPreference = 'Stop'; "
        "$running = @(Get-CimInstance Win32_Process | Where-Object { "
        "$_.ExecutablePath -and $_.ExecutablePath.StartsWith($env:CS2_REFRESH_APP, "
        "[System.StringComparison]::OrdinalIgnoreCase) }); "
        "Write-Output $running.Count"
    ], env=environment, capture_output=True, text=True, check=True)
    if int(result.stdout.strip()):
        raise RuntimeError('Close this portable application and its recording tasks before refreshing')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--app', type=Path, default=ROOT / 'dist/CS2 Demo Show')
    parser.add_argument('--skip-build', action='store_true', help='Reuse already built frontend/backend')
    parser.add_argument('--jar', type=Path, help='Explicit validated Spring Boot JAR')
    args = parser.parse_args()
    app = args.app.resolve(strict=True)
    manifest = app / 'resources/portable.json'
    info = json.loads(manifest.read_text(encoding='utf-8'))
    if info.get('platform') != 'win32-x64' or not any((app / name).is_file() for name in ('CS2 Cam.exe','CS2 Demo Show.exe')):
        raise RuntimeError('Target is not a Windows x64 portable application')
    require_closed(app)
    if not args.skip_build:
        run([str(find('node')), str(ROOT / 'electron/backend-build.cjs')], ROOT)
        run([os.environ.get('ComSpec', 'cmd.exe'), '/d', '/c', 'npm run build'], ROOT / 'web')
    if args.jar:
        jar = args.jar.resolve(strict=True)
    else:
        marker = ROOT / 'server/.cache/electron-backend.json'
        if marker.is_file():
            backend = json.loads(marker.read_text(encoding='utf-8'))
            jar = (ROOT / 'server' / backend['jar']).resolve(strict=True)
            jar.relative_to((ROOT / 'server/.cache/electron-builds').resolve())
        else:
            # A checkout may have a valid Maven artifact but no ignored
            # Electron marker (for example after copying the project).
            jar = (ROOT / 'server/target/demo-show-0.0.1-SNAPSHOT.jar').resolve(strict=True)
    with zipfile.ZipFile(jar) as archive:
        if not any(name.startswith('BOOT-INF/classes/') for name in archive.namelist()):
            raise RuntimeError('Backend artifact is not a repackaged Spring Boot JAR')
    project = app / 'resources/project'
    sources = [(ROOT / 'electron' / name, app / 'resources/app' / name) for name in APP_FILES]
    sources += [(ROOT / name, project / name) for name in ROOT_SCRIPTS]
    sources += [(ROOT / 'tools/pov' / name, project / 'tools/pov' / name) for name in POV_FILES]
    sources += [(ROOT / 'tools' / name, project / 'tools' / name)
                for name in ['record_worker.py', 'portable_database.py']]
    sources += [(ROOT / 'docs' / name, project / 'docs' / name)
                for name in ['GAME_ASSETS.md', 'STATISTICS_RULES.md', 'PORTABLE_THIRD_PARTY.md']]
    sources += [
        (jar, project / 'server/target/demo-show-0.0.1-SNAPSHOT.jar'),
        (ROOT / 'tools/replay_positions/replay_positions.exe', project / 'tools/replay_positions/replay_positions.exe'),
        (ROOT / 'docs/PORTABLE_QUICK_START.md', app / '使用说明.md'),
        (ROOT / 'docs/PORTABLE_THIRD_PARTY.md', app / 'resources/licenses/THIRD-PARTY.md'),
    ]
    for source, _ in sources:
        if not source.is_file():
            raise RuntimeError(f'Missing application source/artifact: {source}')
    if not (ROOT / 'web/dist/index.html').is_file():
        raise RuntimeError('Missing frontend build')
    # Complete dependency/license preparation before replacing installed files.
    license_stage = ROOT / '.cache/portable-licenses' / str(uuid.uuid4())
    copy_go_licenses(license_stage)
    require_closed(app)
    # Only the application whitelist is refreshed. No writes/deletes under data or runtime.
    run([str(find('node')), str(ROOT / 'electron/app-icon.cjs'), str(next(app / name for name in ('CS2 Cam.exe','CS2 Demo Show.exe') if (app / name).is_file()))], ROOT)
    for source, destination in sources:
        copy_file(source, destination)
    license_target = app / 'resources/licenses/go'
    for file in license_target.rglob('*'):
        if file.is_file():
            file.chmod(0o644)
    copy_tree(license_stage, license_target)
    copy_tree(ROOT / 'web/dist', project / 'web/dist')
    # Hashed Vite assets change on each build. Copying alone leaves old chunks
    # behind forever; prune only files absent from the current frontend build.
    frontend = (project / 'web/dist').resolve()
    for destination in frontend.rglob('*'):
        if destination.is_file() and not (ROOT / 'web/dist' / destination.relative_to(frontend)).is_file():
            destination.resolve().relative_to(frontend)
            destination.unlink()
    info['database'] = 'SQLite'
    info.setdefault('recordingTools', True)
    info.setdefault('sources', {})['ffmpeg'] = 'https://github.com/BtbN/FFmpeg-Builds/releases'
    info['build'] = str(uuid.uuid4())
    manifest.write_text(json.dumps(info, indent=2), encoding='utf-8')
    (ROOT / '.cache/portable-build-latest.json').write_text(
        json.dumps({'build': info['build'], 'directory': str(app)}), encoding='utf-8')
    print(f'PORTABLE_FOLDER={app}', flush=True)
    print('Application refreshed; existing data and bundled runtimes preserved.', flush=True)


if __name__ == '__main__':
    main()
