# CS2 Demo Show 0.1.0 便携试用版

面向 Windows 10/11 64 位，目前在本机 Windows 11 验证。将整个程序文件夹放到可写目录，双击 `CS2 Demo Show.exe`。
首次启动自动创建 `data/csdemo.sqlite3`，使用 SQLite，无需启动数据库服务。不需要安装 Java、Python、MySQL、Node 或 Maven。

## 使用

1. 打开解析页面，选择 `.dem` 文件；解析完成后可查看统计和 2D 回放。
2. 也可以在比赛页导入 `.csdemo` 比赛包，查看统计、回放和包内已有 POV。
3. 生成新 POV 前，程序会自动扫描 Steam 注册表和 `libraryfolders.vdf` 定位 `game/bin/win64/cs2.exe`；只有本机无法识别时，才在「POV 录制设置 → 选择 CS2」手动选择。
4. 设置页会检测 CS2、HLAE、FFmpeg 和 FFprobe。软件包可以不内置录制工具：缺少时，在设置页逐项选择本机 EXE；HLAE 请选择包含 `x64/AfxHookSource2.dll` 的完整目录，FFmpeg 请选择 `ffmpeg.exe`，FFprobe 请选择同目录的 `ffprobe.exe`。启动 Steam，手动关闭普通 CS2，再在回放/收藏页选择玩家并生成 POV。
5. 录制时会打开游戏窗口，需要等待任务完成。缺失 Demo 的比赛包无法生成新游戏画面；请提供对应原 Demo。

## 数据与移动

首次运行生成的 `data` 文件夹包含数据库、Demo、视频、收藏、录制设置和日志。
软件可能在 Windows 临时目录创建兼容路径链接，以支持录制工具读取中文路径；实际数据仍位于 `data`。
关闭软件后复制整个软件文件夹即可备份或移动。请勿在运行时移动文件或复制 SQLite 文件；WAL 模式下不要单独复制数据库文件。
升级时保留 `data`，使用新版本程序文件替换旧版本。第一版不提供自动更新。旧 MySQL 数据需按源码 `docs/SQLITE_MIGRATION.md` 迁移，原数据会保留。
便携版使用自身 SQLite 文件和动态后端端口，不连接本机 MySQL。

## 故障排查

- 数据库无法启动：检查 `data` 写入权限；已有旧 MySQL 数据时先迁移，程序不会覆盖它。
- 窗口无法启动：查看 `data/logs/backend.log`。
- 录制失败：使用「POV 录制设置 → 检查录制环境」，并查看该任务输出的 `render.log`。
- 更换 HLAE/FFmpeg 时，可从设置页或菜单选择完整工具目录中的 EXE；新设置在下一任务生效。FFmpeg Windows 构建可从 [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds/releases) 获取，下载后解压即可，不需要把整个项目打进便携包。
- Steam 与 CS2 需要自行安装。HLAE 与 CS2 更新后的兼容性需要重新验证。

本版定位为本地试用：正式统计口径保持不变，数据来源已切换为 SQLite，多层雷达、历史地图版本和不同版本 Demo 的兼容限制仍在。
