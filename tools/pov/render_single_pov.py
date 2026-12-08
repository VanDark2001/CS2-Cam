#!/usr/bin/env python3
"""Create and validate a single-player, single-round POV render job.
The actual capture is delegated to HLAE/CS2 on a Windows render machine.
"""
import argparse, json, os, shutil, sys, subprocess, time
from pathlib import Path

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--task',required=True,help='JSON exported from the replay favorites panel')
    ap.add_argument('--output',default='pov-output')
    ap.add_argument('--validate-only',action='store_true')
    ap.add_argument('--run',action='store_true',help='Run configured HLAE launcher after validation')
    args=ap.parse_args()
    task=json.loads(Path(args.task).read_text(encoding='utf-8'))
    required=('matchId','round','startTick','endTick','players')
    missing=[x for x in required if x not in task]
    if missing: raise SystemExit('Missing task fields: '+', '.join(missing))
    players=task['players']
    if len(players)!=1: raise SystemExit('Step 1 accepts exactly one player')
    if int(task['endTick'])<=int(task['startTick']): raise SystemExit('endTick must be greater than startTick')
    demo=os.environ.get('CS2_DEMO')
    cs2=os.environ.get('CS2_PATH') or r'D:\SteamLibrary\steamapps\common\Counter-Strike Global Offensive\game\bin\win64\cs2.exe'
    hlae=os.environ.get('HLAE_PATH')
    ffmpeg=shutil.which('ffmpeg') or os.environ.get('FFMPEG_PATH')
    report={'status':'ready','task':task,'demo':demo,'cs2Path':cs2,'hlaePath':hlae,'ffmpeg':ffmpeg}
    if not demo: report['status']='missing_demo'
    elif not Path(demo).is_file(): report['status']='demo_not_found'
    elif not cs2: report['status']='missing_cs2_path'
    elif not hlae: report['status']='missing_hlae_path'
    elif not ffmpeg: report['status']='missing_ffmpeg'
    out=Path(args.output);out.mkdir(parents=True,exist_ok=True)
    (out/'render-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    if args.validate_only or report['status']!='ready':
        print(json.dumps(report,ensure_ascii=False)); return 0 if report['status']=='ready' else 2
    launcher=os.environ.get('HLAE_LAUNCHER')
    if not launcher: raise SystemExit('Environment validated, but HLAE_LAUNCHER is not configured')
    if not args.run: print('Environment validated. Re-run with --run to launch HLAE.'); return 0
    command=[launcher, '--demo', demo, '--steamid', str(players[0].get('steamid','')), '--start-tick', str(task['startTick']), '--end-tick', str(task['endTick']), '--output', str(out / 'pov.mp4')]
    print('Launching:', ' '.join(command))
    return subprocess.call(command)
if __name__=='__main__': main()
