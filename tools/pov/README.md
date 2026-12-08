# HLAE POV 导出

正式流程为后端 → `export_single_pov.ps1` → `tools/record_worker.py` → `hlae_wrapper.ps1` → `hlae_wrapper.py` → `batch_capture.js`，最后由 FFmpeg 合并音视频。机器需要已安装 CS2、HLAE、FFmpeg 和 FFprobe，Steam 必须运行；相关路径使用 `CS2_EXE`、`HLAE_EXE`、`FFMPEG_EXE`、`FFPROBE_EXE`。FFprobe 默认优先使用 FFmpeg 同目录，再从 PATH 查找；HLAE 自带目录可能只有 FFmpeg。

## 独立录制配置

- 默认目录为项目根目录 `.pov-profile/cfg/`，已加入 Git 忽略规则。首次启动由 CS2 自动生成独立的 `cs2_video.txt`、机器设置、按键等配置，不复制 Steam userdata 中的个人配置。
- HLAE Custom Loader 使用 `-addEnv USRLOCALCSGO=<项目>/.pov-profile` 重定向本地设置，同时保留 `-afxDisableSteamStorage` 关闭该录制实例的云配置读写。仅关闭云同步并不能隔离本地视频设置。
- 录制启动默认使用 1920×1080 窗口模式，分辨率仅写入独立配置。画质可以在录制实例内调整，保存在此目录，不回写日常游戏设置。
- 录制启动/停止 CFG 也放在独立目录，保留每任务唯一文件名。独立 `autoexec.cfg` 避免继承游戏安装目录的个人 autoexec，已有录制专用设置不会被覆盖。
- 使用 `-noConfig` 避免自动启动覆盖 HLAE 本身的已保存设置。按照官方 CS2 启动器设置 `SteamPath`、`SteamClientLaunch=1` 和 CS2 的三个 App/Game ID 环境变量；缺少这些环境会出现本地 Steam IPC 连接错误。
- CS2 仍只允许一个运行实例。普通游戏或上一次录制仍在运行时，本次任务报错提示手动关闭，不会再按进程名强杀所有 CS2。

对应实现：`recording_profile.py`。依据 HLAE v2.192.5 官方源码：[独立配置与 Steam 启动环境](https://github.com/advancedfx/advancedfx/blob/v2.192.5/hlae/LaunchCs2.cs)、[USRLOCAL 路径重定向](https://github.com/advancedfx/advancedfx/blob/v2.192.5/AfxHookSource2/main.cpp)。

## POV 身份与视角验证

正式批量录制不再加载旧的 `spec_lock.js`，避免两个事件回调争抢观战目标。`batch_capture.js` 按真实 SteamID 找到 controller，再使用数字实体索引 `spec_player <index>` 和明确的 `spec_mode 2`（CS2 第一人称），不按昵称猜测，不循环切换模式。

每名玩家都会重新加载/锁定，在起点之前稳定观战，再回到指定 start tick 验证身份与模式后开录。存活时若变为第三人称或其他玩家，立即结束并使任务失败。所有人录制同一区间，死亡不截断：用 `cViewRenderSetupView` 保存最后经过本人身份验证的镜头，确认死亡后固定在本人死亡地点继续录到 end tick。切到不跟随玩家的 observer mode 4 去掉他人的武器/HUD，渲染镜头始终由脚本固定，不允许自动观战队友。这是固定死亡地点视角，不是跟随击杀者的原生击杀镜头。每位玩家重新清空死亡状态和相机覆盖。

`capture_monitor.py` 使用只监听 `127.0.0.1` 的临时 WebSocket 和每任务随机 token 收集 `capture-events.jsonl`。Python 在发布结果前检查全部玩家的身份、第一人称开录、共同起止 tick、round_end 与完成标志。FFprobe 分别检查视频/音频的实际时长，允许最多 0.5 秒编码误差；截短视频、截短音频和不完整区间不得发布。需要 `websockets>=15,<16`，已加入根目录 requirements。

## 播放同步

`web/src/lib/povPlayback.js` 与 `ReplayPage.vue` 以回合 start tick 为全部视频的时间零点。取消旧的“回合时长减视频时长”偏移猜测：早死短视频不再被推迟到回合尾。旧截短 POV 到结尾保持末帧，不因浏览器自动 pause 而暂停其他 POV/共享回放时钟；拖回开头可重新播放。旧文件无法补回死亡后的场内画面，仍需重新导出。

批量 worker 的等待上限按玩家数、完整区间和逐次启动/收尾开销计算，至少保留 900 秒，不再以固定 15 分钟截断十人全回合导出。

## 验证

```powershell
.venv312/Scripts/python.exe -m unittest discover -s tests -p test_recording_profile.py -v
.venv312/Scripts/python.exe -m unittest discover -s tests -p test_capture_monitor.py -v
.venv312/Scripts/python.exe -m py_compile tools/pov/recording_profile.py tools/pov/hlae_wrapper.py tools/pov/capture_monitor.py
node --test tools/pov/batch_capture.test.js
```

配置隔离验证：原有 Steam CS2 配置和游戏安装目录 CFG 的 314 个文件校验值不变。POV 回归测试覆盖逐人切换、明确第一人称、错误目标/第三人称中止、死亡后录满、下名玩家重置镜头、区间/音视频时长验证和旧短片同步。不同平台/版本 Demo 仍需要对应的真实录制验收，不能把某一场的验证推广为全 Demo 兼容。

2026-10-08 真实验收：`超长加时.dem` 第 37 回合，五名玩家分别从 tick 244999 导出三秒片段，五人 SteamID/mode=2 均正确，五张视频帧 HUD/第一人称一致，音视频合并成功。独立死亡测试从 246827 开录，到 247020 确认死亡结束，未继续切队友。输出在 `.cache/pov-lock-five-confirm/` 与 `.cache/pov-death-check/`，没有替换用户的旧视频。

2026-10-08 整回合追加验收：第 1 回合从 1178 到 6084，Tw1st_zZ、不会道具就丢给我、幻想成为责任神均为 1920×1080 / 60fps 含音频视频，分别 76.661 / 76.696 / 76.661 秒。后两人在 2025 / 3294 死亡后保留本人死亡地点，仍录到共同 end tick（最多一 tick 误差），死亡后画面已检查。输出 `.cache/pov-full-round-check/`，旧视频未覆盖。浏览器验收旧的 76.66 / 13.22 / 39.88 秒 POV：同时从零点开播，短片结束后长片/回合时钟继续，拖回开头重播正常。

另补录截图中第三名 oinq，区间同为 1178–6084，死亡 tick 3731，实际时长 76.661 秒；在 `.cache/pov-full-round-oinq/`，FFprobe 发布前视频/音频时长校验通过，第 65 秒画面仍固定于本人死亡地点。22 项 Python、13 项 Node 测试和前端构建通过。

`render_single_pov.py` 是早期替代入口，不是当前正式录制链路，也不承诺采用上述隔离配置。


## 2026-10-27 已验证录制优化

- 同一次加载 Demo 后，后续玩家直接回跳到预加载起点，重新校验 SteamID、第一人称和精确开录 tick；默认预加载从 512 tick（8 秒）缩短到 128 tick（2 秒）。加载/锁定校验保持；快速锁定超时会回退到旧的 playdemo + 512 tick 路径。`CS2_POV_REUSE_DEMO=0` 可完整使用旧的逐人加载方式。
- Cache 第 3 回合五人连续录制 13119–13311：仅首次 playdemo，后四人 demo_reused，五个完整 3 秒音视频均通过身份、时段及 FFprobe 验证。第 4 回合跳过暂停后的 23317 起点再录两人也通过同样验证，输出仅在本机忽略目录 work/capture-optimization，不替换用户原视频。
- 后端只接受 Go 网络暂停元数据，将开录起点移到冻结结束 tick 减真实正常购买时长，完整保留购买阶段。记录 actual startTick；前端按每个视频自己的起点同步，历史视频仍使用旧回合起点。未确认的暂停不会按猜测裁剪，录制输出失败仍拒绝发布。
- 已有视频不重写；缩短暂停只影响新录制。暂停补采不更改比分、击杀、伤害、位置、收藏和原有视频。
