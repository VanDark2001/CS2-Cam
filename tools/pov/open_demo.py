"""Open a local Demo at a verified tick without starting a recording."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import uuid

from recording_profile import prepare_profile, launch_arguments, launch_environment, hook_dll_path
from capture_monitor import CaptureMonitor


def short_path(value):
    import ctypes
    buffer = ctypes.create_unicode_buffer(32768)
    result = ctypes.windll.kernel32.GetShortPathNameW(str(value), buffer, len(buffer))
    return buffer.value if result else str(value)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--demo', required=True)
    parser.add_argument('--tick', required=True, type=int)
    parser.add_argument('--steamid', default='')
    args = parser.parse_args()
    if not 0 <= args.tick <= 2147483647 or (args.steamid and not args.steamid.isdecimal()):
        raise RuntimeError('无效的 Demo 定位参数')
    demo = Path(args.demo).resolve()
    if not demo.is_file() or any(c in str(demo) for c in '\r\n";'):
        raise RuntimeError('找不到 Demo 文件或文件名不支持游戏命令')
    hlae = Path(os.environ.get('HLAE_EXE', ''))
    cs2 = Path(os.environ.get('CS2_EXE', r'D:\SteamLibrary\steamapps\common\Counter-Strike Global Offensive\game\bin\win64\cs2.exe'))
    if not hlae.is_file() or not cs2.is_file():
        raise RuntimeError('请先在设置中配置 HLAE 和 CS2 路径')
    tasks = subprocess.run(['tasklist', '/FI', 'IMAGENAME eq cs2.exe', '/NH'], capture_output=True, text=True, errors='replace', creationflags=0x08000000)
    if 'cs2.exe' in tasks.stdout.lower():
        raise RuntimeError('CS2 正在运行，请先退出当前游戏再打开，避免中断游戏或录制')
    data = Path(os.environ['CS2_NATIVE_DATA'] if os.environ.get('CS2_NATIVE_DATA') else os.environ['CS2_DATA_ROOT'])
    token = uuid.uuid4().hex
    profile = prepare_profile(data / '.game-open-profile')
    output = data / '.cache' / 'game-open' / token
    output.mkdir(parents=True, exist_ok=True)
    script = output / 'open_demo.js'
    with CaptureMonitor(output) as monitor:
        return launch_demo(args,demo,hlae,cs2,profile,output,script,token,monitor)


def launch_demo(args,demo,hlae,cs2,profile,output,script,token,monitor):
    config = dict(demo_path=str(demo).replace('\\', '/'), tick=args.tick, steamid=args.steamid, monitor_url=monitor.url)
    script.write_text(Path(__file__).with_suffix('.js').read_text(encoding='utf-8').replace('__CONFIG__', json.dumps(config, ensure_ascii=False)), encoding='utf-8')
    log = output / 'capture-events.jsonl'
    cfg = f'csdemo_open_{token}.cfg'
    (profile / 'cfg' / cfg).write_text(f'cl_demo_predict 0\ndemo_timescale 1\nmirv_script_load "{script.as_posix()}"\n', encoding='utf-8')
    command = launch_arguments(short_path(hlae), short_path(cs2), hook_dll_path(hlae, short_path), cfg, profile)
    with (output / 'launcher.log').open('w', encoding='utf-8') as launcher_log:
        process = subprocess.Popen(command, env=launch_environment(), stdout=launcher_log, stderr=subprocess.STDOUT, creationflags=0x08000000)
    deadline = time.monotonic() + 110
    while time.monotonic() < deadline:
        with monitor.lock:
            events = list(monitor.events)
        result = next((event for event in events if event.get('type')=='ready'),None)
        if result:
            if abs(result['tick'] - args.tick) > 1:
                raise RuntimeError('游戏定位时刻未通过校验')
            print(json.dumps(dict(status='ready', **result)))
            return
        if any(event.get('type')=='error' for event in events):
            raise RuntimeError(f'Demo 定位失败，日志：{log}')
        time.sleep(.25)
    raise RuntimeError(f'游戏未确认定位完成，日志：{log}；游戏保持打开，可手动检查')


if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
        sys.stderr.reconfigure(encoding='utf-8', errors='replace')
    try:
        main()
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
