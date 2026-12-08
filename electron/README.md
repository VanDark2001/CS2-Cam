# CS2 Demo Cam Electron 单机端

## 新增便携试用版

运行 `tools/build_portable.py` 可创建带 Electron、Java 17、Python 3.12、MySQL 8.4、Go 坐标导出器、HLAE、FFmpeg 和 FFprobe 的 Windows x64 文件夹，默认不压缩。
当前固定成品在 `dist/CS2 Demo Cam`。关闭成品后，`tools/refresh_portable.py` 可重建并刷新应用文件，保留 data 与运行时。
启动不需要开发工具；SQLite 使用应用自有数据目录和动态本地端口。CS2 与 Steam 由用户安装，启动时会根据 Steam 注册表和库目录自动识别 CS2；识别失败时可在原生菜单设置 CS2/HLAE/媒体工具路径。
便携版资料见 `docs/PORTABLE_QUICK_START.md`、`docs/PORTABLE_BUILD.md`；下方原有 NSIS 路线仍是需外部环境的旧安装方式。

Electron 负责桌面窗口和本地 Spring Boot 进程生命周期，Vue 页面、Python 解析器和 MySQL 统计规则继续复用现有项目。

## 开发运行

先在项目根目录构建后端和前端：

```powershell
cd server; mvn -q -DskipTests package
cd ..\web; npm run build
cd ..\electron; npm install; npm start
```

桌面端会自动检查 `127.0.0.1:8091`；没有可用服务时启动 `server/target/*.jar`。本机仍需准备 Java、MySQL、Python 虚拟环境和 `.env` 数据库配置。

## 打包

```powershell
cd server; mvn -q -DskipTests package
cd ..\web; npm run build
cd ..\electron; npm run dist
```

当前安装包把 Spring Boot、前端静态文件和解析脚本带入安装目录；MySQL、Java 和 Python 运行时仍需由单机环境提供。后续若要做到完全免依赖，再把数据库和运行时改为随包分发。

安装后的数据库配置放在 Electron 用户数据目录的 `.env` 中（开发时也可放在项目根目录）。至少需要：

```env
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_DATABASE=csdemo
MYSQL_USER=csdemo
MYSQL_PASSWORD=
```
