# Windows 便携试用版构建

当前构建使用 SQLite 为唯一统计来源；数据库引擎变更不改变统计口径。旧 MySQL 数据迁移见 `SQLITE_MIGRATION.md`。

## 构建机器

需要当前项目的 Maven/Node 依赖、Python 3.12 虚拟环境、JDK 17（含 jlink）和完整 HLAE 2.192.5 目录。
FFprobe 从构建机查找或以 `--ffprobe` 指定。Go 1.24+ 用于构建正式 Demo 解析器；每次构建都会更新该程序。
这些是制作包时的依赖，用户运行成品不需要安装开发工具。

```powershell
.venv312/Scripts/python.exe tools/build_portable.py `
  --hlae-home 'G:/hlae_2_192_5'
```

如果不希望把 HLAE/FFmpeg 录制运行时放进成品，可省略 `--hlae-home` 构建统计版；用户之后在设置页选择本机的 HLAE、FFmpeg 和 FFprobe。这样成品不包含体积较大的 FFmpeg 压缩包。

默认只生成 `.cache/portable-builds/<UUID>/CS2 Demo Show` 文件夹，最近成功路径记录在 `.cache/portable-build-latest.json`。当前可运行成品已放到 `dist/CS2 Demo Show`，双击其中的 EXE。
明确传入 `--zip` 才生成 ZIP；`--no-zip` 保留兼容。`--skip-build --jar <已验证的 Boot JAR>` 可使用独立构建结果。
构建器不复制 `.env`、开发数据库、虚拟环境启动器、Demo、头像或 POV；Python 仅保留 POV 监控所需 websockets 和标准库，运行时使用官方嵌入式 Python。新包不携带 Python Demo 解析引擎。
ZIP 不包含软件根目录的 `data`。发布前检查第三方许可证、实际依赖版本和游戏资源的分发条件。

## 继续修改与更新成品文件夹

在根项目的 `web/`、`server/`、`electron/` 和 Python 文件中修改源码。`dist/CS2 Demo Show` 是运行成品，直接改其中的副本会在下次刷新时被覆盖。
关闭便携版及录制任务后，在项目根目录运行：

```powershell
.venv312/Scripts/python.exe tools/refresh_portable.py
```

命令独立构建后端、构建前端，再更新成品中的应用文件；保留 `data` 和已内置的运行时，不压缩。发现该成品的进程仍在运行时会停止更新，不主动杀进程。
`--app '<其他便携文件夹>'` 指定目标；`--skip-build --jar '<已验证的 Boot JAR>'` 用于复用已构建结果。
如果修改了 Python 依赖、Electron/Java/HLAE 版本，使用上方完整构建命令生成新文件夹，再关闭程序并备份/迁移 `data`；刷新脚本不升级这些运行时。

## 验收

```powershell
node --test electron/portable-runtime.test.cjs

node tools/verify_portable.cjs `
  --app '<便携文件夹>' --demo '<真实 Demo 文件>' `
  --record --cs2 '<CS2 游戏 EXE>'
```

验收脚本创建独立数据库，测试 Demo 解析、十人回放、单人完整回合录制、比赛包往返及移动中文数据目录后的重启。
`--record` 会实际打开录制用 CS2；需要 Steam 运行、普通 CS2 已退出。省略该参数只验收数据链路。
失败时保留诊断和该次数据；可用 `--data <该次数据目录>` 继续测试，不重复解析已成功的数据。

Electron 的 `CS2_DESKTOP_SMOKE=1` 测试模式隐藏窗口，输出页面截图、渲染器实际 API 访问、存储持久性和数据库状态后正常退出。
`CS2_PORTABLE_DATA` 仅用于指定隔离验收目录；用户正常运行使用 EXE 同目录的 `data`。

## 边界

- 窗口仍以 1440×960 为基准整体缩放，前端结构和统计语义保持不变。
- 启动时优先读取已保存路径；路径失效时自动扫描 Steam 注册表和 `libraryfolders.vdf` 定位 CS2。原生菜单保存路径后，Java 在每次录制开始时读取设置，不需要重启服务。
- 用户退出时检查解析、上传、比赛包和录制任务；取消退出保留窗口和任务。
- SQLite 直接访问中文路径；录制工具仍使用临时 ASCII junction 别名。关闭后只移除别名，不删除目标数据。
- 第一版没有自动更新、签名、干净 Windows 虚拟机的全面兼容验收。
- HLAE/CS2 版本变化、历史地图/多层雷达与旧短 POV 的既有限制仍在。

SQLite 表结构由根目录 `sqlite_schema.sql` 同时提供给 Python 和后端 JAR。刷新旧成品会保留其未使用的 MySQL 运行时；新全量构建不再打包 MySQL。
