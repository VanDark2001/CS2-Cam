# CS2 Cam

[![Build](https://github.com/VanDark2001/CS2-Cam/actions/workflows/build.yml/badge.svg)](https://github.com/VanDark2001/CS2-Cam/actions/workflows/build.yml)
![Electron](https://img.shields.io/badge/Electron-38-47848F?logo=electron&logoColor=white)
![Vue](https://img.shields.io/badge/Vue-3-42B883?logo=vuedotjs&logoColor=white)
![Spring Boot](https://img.shields.io/badge/Spring%20Boot-3.3-6DB33F?logo=springboot&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-local-003B57?logo=sqlite&logoColor=white)

CS2 Cam 是一个面向 Windows 的本地 Counter-Strike 2 Demo 分析、2D 战术回放与 POV 录制工具。它把 `.dem` 文件解析为 SQLite 数据，再通过 Electron 桌面应用展示比赛、玩家、地图、武器、高光、残局和回放轨迹。

[下载最新版](https://github.com/VanDark2001/CS2-Cam/releases/latest) · [发行记录](https://github.com/VanDark2001/CS2-Cam/releases) · [反馈问题](https://github.com/VanDark2001/CS2-Cam/issues)

## 应用界面

### 比赛详情

![比赛详情](docs/screenshots/matches.png)

### 2D 回放

![2D 回放](docs/screenshots/replay.png)

### Demo 解析

![Demo 解析](docs/screenshots/parser.png)

### 项目概览

![项目概览](docs/screenshots/portfolio.png)

## 主要功能

- 导入并解析 CS2 `.dem` 文件，支持队列、进度、重复检测和失败提示。
- 查看比分、阵容、K/A/D、ADR、Rating、WE、回合时间线和高光。
- 按 SteamID 汇总跨比赛玩家表现，查看地图、武器、队友和残局能力。
- 使用 2D 雷达回放查看玩家移动、击杀、投掷物和回合事件。
- 录制多玩家 POV，进入回合后完整缓存视频，共享播放、暂停和跳转时间轴。
- 点击事件跳到发生前 3 秒；支持收藏回合与玩家组合、比赛包导入导出。
- 设置页检测录制环境、在线安装更新，支持深色、浅色与按时间自动切换。
- SQLite 本地存储，不依赖第三方统计平台或云端数据库。

## 下载与运行

1. 在 [最新发行版](https://github.com/VanDark2001/CS2-Cam/releases/latest) 下载 `CS2-Cam-<版本>-win-x64.zip` 和同名 `.sha256` 校验文件。
2. 完整解压到可写目录，运行 `CS2 Cam.exe`，不要直接在压缩包内运行。
3. 在解析页导入本地 `.dem` 文件，完成解析后进入比赛记录或 2D 回放。

发行包附带 Java 和 Python 运行环境，无需另行安装。首次启动是空数据库；不附带作者的 Demo、统计数据库、头像缓存或录制视频，也不附带 HLAE、FFmpeg/FFprobe。Electron 自带的 `ffmpeg.dll` 是桌面运行环境的一部分。

可用 PowerShell 核对下载内容：

```powershell
Get-FileHash -Algorithm SHA256 .\CS2-Cam-*-win-x64.zip
```

### 录制 POV

统计分析和已有视频查看不要求安装录制工具。需要生成新的 POV 时：

1. 在设置页在线安装 HLAE 和 FFmpeg（同时补全 FFprobe），或选择本机已有的完整工具。
2. 选择本机 CS2 游戏程序，启动 Steam，并关闭普通 CS2 游戏实例。
3. 在回放页选择需要录制的玩家与回合，启动录制任务。

工具检测失败时，查看设置页的路径与错误说明；在线安装需要能够访问工具的 GitHub 下载地址。

### 数据与在线更新

个人数据默认保存在 `resources/project/data`，也支持软件旁已有的 `data` 目录。比赛、Demo、POV、收藏与录制配置都应随软件目录一起保留；备份时请先退出软件并备份数据目录。

默认启动后自动检查 GitHub 稳定发行版，也可在设置页手动检查。点击“下载并安装”后，软件下载完整更新包并校验 SHA-256，退出后安装并重启，保留个人数据；安装失败会尝试回滚。解析或录制任务进行中时需先完成任务再更新。

## 源码开发

正式项目由 `server/` Spring Boot 后端、`web/` Vue 前端、`electron/` 桌面壳和 `tools/replay_positions/` Go Demo 解析器组成，共享本地 SQLite 数据库。队伍按 `match_players.team_number` 分组。

需要 Node.js 24、JDK 17、Maven、Python 3.12、Go 1.24+。在仓库根目录执行：

```powershell
python -m venv .venv312
.venv312\Scripts\python.exe -m pip install -r requirements.txt
cd web
npm ci
npm run build
cd ..\server
mvn -q -DskipTests package
cd ..\electron
npm ci
npm start
```

构建便携版：

```powershell
cd electron
npm run portable
```

更新功能验证与便携打包：

```powershell
node --test electron/*.test.cjs
.venv312/Scripts/python.exe tools/build_portable.py --skip-build --java-home $env:JAVA_HOME --zip
```

不指定 `--hlae-home` 即不打包录制工具。发布时同步修改 `electron/package.json` 版本号并推送对应 `vX.Y.Z` 标签。

不要提交 `.env`、Demo、数据库、日志、个人头像缓存、虚拟环境、`node_modules`、`target` 或 `dist`。

## 项目结构

```text
web/                         Vue 3 + Vite 前端
server/                      Spring Boot API
electron/                    Electron 桌面端
tools/replay_positions/      Go Demo 解析器
tools/pov/                   POV 录制与媒体工具
docs/                        快速开始、统计规则、便携版与设计文档
```

## 文档

- [快速开始](docs/CS2_CAM_QUICK_START.md)
- [统计口径](docs/STATISTICS_RULES.md)
- [解析链路迁移](docs/GO_PARSER_MIGRATION.md)
- [便携版构建](docs/PORTABLE_BUILD.md)
- [第三方声明](docs/PORTABLE_THIRD_PARTY.md)
- [游戏资源来源](docs/GAME_ASSETS.md)
- [设计说明](docs/design/spec.md)

## 许可证与声明

本项目与 Valve、Steam、Counter-Strike 或 HLTV 没有官方关联。相关商标和游戏素材归其各自权利人所有；项目中的 Rating 和 WE 是本地 Demo 分析指标。运行环境保留各组件许可证，见 [第三方声明](docs/PORTABLE_THIRD_PARTY.md)。
