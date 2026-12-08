"""Create a clean portable CS2 Cam release without copying any user data/tools."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import zipfile

ROOT=Path(__file__).resolve().parents[1]

def copy_file(source,target):
    target.parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(source,target)

def manifest(app,version):
    entries=[]
    for file in sorted(app.rglob('*')):
        if file.is_file() and file.name!='update-manifest.json':
            relative=file.relative_to(app).as_posix()
            if any(part.lower() in {'data','uploads','avatars','pov-output'} for part in file.relative_to(app).parts):raise RuntimeError('Personal data in release: '+relative)
            if file.name.lower() in {'hlae.exe','ffmpeg.exe','ffprobe.exe'} or file.suffix.lower() in {'.dem','.sqlite3','.log'}:raise RuntimeError('Test tool/data in release: '+relative)
            entries.append({'path':relative,'sha256':hashlib.file_digest(file.open('rb'),'sha256').hexdigest()})
    (app/'update-manifest.json').write_text(json.dumps({'product':'CS2 Cam','version':version,'files':entries},indent=2),encoding='utf-8')

def archive(app,target):
    with zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as output:
        for file in sorted(app.rglob('*')):
            if file.is_file():output.write(file,Path(app.name)/file.relative_to(app))
    with target.open('rb') as file:digest=hashlib.file_digest(file,'sha256').hexdigest()
    target.with_suffix(target.suffix+'.sha256').write_text(f'{digest}  {target.name}\n',encoding='ascii')

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base',type=Path,required=True,help='Validated portable runtime source; only runtime/java and runtime/python are copied')
    parser.add_argument('--output',type=Path,required=True)
    args=parser.parse_args()
    app=args.output.resolve()/'CS2 Cam'
    if app.exists():raise RuntimeError('Release destination already exists')
    app.mkdir(parents=True)
    electron=ROOT/'electron/node_modules/electron/dist'
    for source in electron.iterdir():
        if source.name=='resources':continue
        target=app/('CS2 Cam.exe' if source.name=='electron.exe' else source.name)
        if source.is_dir():shutil.copytree(source,target)
        else:copy_file(source,target)
    runtime=app/'resources/runtime'
    for name in ['java','python']:
        shutil.copytree(args.base/'resources/runtime'/name,runtime/name,ignore=shutil.ignore_patterns('__pycache__','*.pyc','tests'))
    from build_portable import APP_FILES,ROOT_SCRIPTS,POV_FILES
    for name in APP_FILES:copy_file(ROOT/'electron'/name,app/'resources/app'/name)
    project=app/'resources/project'
    for name in ROOT_SCRIPTS:copy_file(ROOT/name,project/name)
    for name in POV_FILES:copy_file(ROOT/'tools/pov'/name,project/'tools/pov'/name)
    for name in ['record_worker.py','portable_database.py']:copy_file(ROOT/'tools'/name,project/'tools'/name)
    copy_file(ROOT/'tools/replay_positions/replay_positions.exe',project/'tools/replay_positions/replay_positions.exe')
    copy_file(ROOT/'server/target/demo-show-0.0.1-SNAPSHOT.jar',project/'server/target/demo-show-0.0.1-SNAPSHOT.jar')
    shutil.copytree(ROOT/'web/dist',project/'web/dist')
    for name in ['STATISTICS_RULES.md','GAME_ASSETS.md','PORTABLE_THIRD_PARTY.md']:copy_file(ROOT/'docs'/name,project/'docs'/name)
    copy_file(ROOT/'docs/PORTABLE_THIRD_PARTY.md',app/'resources/licenses/THIRD-PARTY.md')
    copy_file(ROOT/'docs/CS2_CAM_QUICK_START.md',app/'使用说明.md')
    version=json.loads((ROOT/'electron/package.json').read_text(encoding='utf-8'))['version']
    (app/'resources/portable.json').write_text(json.dumps({'version':version,'platform':'win32-x64','database':'SQLite','dataDirectory':'data','recordingTools':False,'product':'CS2 Cam'},indent=2),encoding='utf-8')
    subprocess.run(['node',str(ROOT/'electron/app-icon.cjs'),str(app/'CS2 Cam.exe')],check=True)
    subprocess.run(['node',str(ROOT/'electron/app-version.cjs'),str(app/'CS2 Cam.exe')],check=True)
    manifest(app,version)
    archive(app,args.output/f'CS2-Cam-{version}-win-x64.zip')
    print('RELEASE='+str(app))

if __name__=='__main__':main()
