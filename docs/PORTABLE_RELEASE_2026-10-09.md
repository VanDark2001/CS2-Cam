# 0.1.0 Windows x64 便携试用版（2026-10-09）

按用户最新要求，当前交付为 `dist/CS2 Demo Show` 文件夹（程序约 1853 MiB）。默认构建不再压缩；此前 ZIP 是历史构建。成品不附带个人数据库、凭据、Demo、头像或实测视频。
源码继续在根项目维护，关闭便携版后运行 `tools/refresh_portable.py` 可刷新应用文件并保留 `data`，具体命令见 `PORTABLE_BUILD.md`。

用户双击 `CS2 Demo Show.exe`，首次自动建立独立 SQLite。内置 Electron、Java 17、Python 3.12、兼容坐标导出器、HLAE 2.192.5、FFmpeg 与 FFprobe。支持解析、统计、2D 回放、收藏、比赛包和 POV 录制。CS2/Steam 由用户安装，启动时自动识别 CS2，识别失败时才通过原生菜单选择；录制前启动 Steam 并关闭普通 CS2。

## 实际验收

- Java 14、JS/Electron/录制逻辑 36、Python 24 项通过；独立 Maven package 和 npm build 通过。
- 仅保留 Windows 系统 PATH：实际 EXE 自动建库，页面 API 可访问，退出正常关闭自有 MySQL。
- 独立库解析真实「超长加时.dem」：10 人、42 回合，统计/回放可读。
- Tw1st_zZ 第 1 回合实际录制：1178–6084 tick，1920×1080，视频/音频齐全，约 76.66068 秒，桌面可显示。
- 整场包导出/导入通过，重复包不增加比赛数量。中文与空格数据目录移动后重开，原 Demo 和已有 POV 可读。
- 整个程序目录改成中文与空格名称后，EXE、页面 API、已有 POV 及 localStorage 持久化通过。
- ZIP 全部 CRC 通过，关键程序与已验收目录摘要一致，无运行数据。

## 主要实现

`electron/portable-runtime.cjs` 管理独立端口、数据库、凭据与退出；资源和 `data` 分离。MySQL/HLAE 使用临时 ASCII junction 访问中文数据路径，真实数据仍在便携目录。移动后只重定位自有 uploads 内 Demo，不重算统计。
后端按环境变量定位 Python/脚本，调用系统 PowerShell 完整路径，录制开始读取原生设置。坐标导出器直接使用打包 EXE，不需要 Go。
HLAE DLL 保留 `AfxHookSource2.dll` 原名，修复短名导致的模块查找/FFmpeg 失败。单人录制也发布公共 `final.mp4`；捕获日志与后端日志分开。

## 范围与后续

已在本机 Windows 11 验证；尚未完成干净 Windows 虚拟机、多机、全部 CS2/HLAE/Demo 版本兼容、签名、自动更新或跨 MySQL 大版本升级。Windows 10 为目标，尚未实测。既有多层雷达、历史地图和旧短 POV 限制仍保留。
验收数据在 `.cache/portable-builds/<UUID>`，不带入发行包。本轮没有重启/清空正式数据库，没有提交或 PR。
构建与复验见 `PORTABLE_BUILD.md`，用户说明见 `PORTABLE_QUICK_START.md`。
