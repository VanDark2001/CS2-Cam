# 便携试用版第三方组件

发行文件夹保留各组件附带的许可证与声明。以下链接为原始项目和源码入口。

- Electron：MIT；Chromium 及其他声明在 EXE 同目录的 LICENSE / LICENSES.chromium.html。https://github.com/electron/electron
- Java：从构建机器的 JDK 17 通过 jlink 生成；GPLv2 + Classpath Exception，运行时 legal 目录保留许可证。https://github.com/microsoft/openjdk
- Python 3.12.10：PSF License，runtime/python/LICENSE.txt。https://www.python.org/downloads/release/python-31210/
- SQLite：公共领域；Python 自带 SQLite，后端通过 Xerial sqlite-jdbc 3.46.1.0 访问。https://www.sqlite.org/copyright.html
- Xerial sqlite-jdbc：Apache-2.0 / BSD-2-Clause；JAR 内保留许可证。https://github.com/xerial/sqlite-jdbc
- 从旧 MySQL 成品刷新的目录可能仍保留未使用的 runtime/mysql，及其原许可证；SQLite 启动不运行它。
- HLAE 2.192.5：许可证在 runtime/hlae/LICENSES 及 readme.txt；随包 DLL/工具遵循各自声明。https://github.com/advancedfx/advancedfx/tree/v2.192.5
- FFmpeg / FFprobe：构建许可证及说明随工具保留。FFprobe 构建来源 https://www.gyan.dev/ffmpeg/builds/ ，源码 https://ffmpeg.org/download.html 。
- demoparser2 / demoinfocs：https://github.com/LaihoE/demoparser ，https://github.com/markus-wa/demoinfocs-golang 。
- 正式 Go 导入器使用 demoinfocs v5.2.0（MIT）和 modernc.org/sqlite v1.36.3（BSD-3-Clause，含 SQLite 公共领域代码）；Python demoparser2 仅保留作历史维护。Go 模块及传递依赖声明见 `resources/licenses/go/`。
- Python 库：随 runtime/python/Lib/site-packages 保留 dist-info、licenses 等组件声明。
- 游戏地图、武器及 HUD 资源来源见项目 docs/GAME_ASSETS.md；游戏内容权利属于原权利方。

本包用于用户要求的本地试用，不包含用户数据库、凭据、Demo、头像、录制视频或个人 Steam/CS2 配置。
