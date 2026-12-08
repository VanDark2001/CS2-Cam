# SQLite 数据存储与旧库迁移

2026-10-09 用户决定改用 SQLite。该要求替代旧交接中的 MySQL 唯一数据源约束；正式统计、SteamID、队伍分组、比分、ADR、Rating、WE 和 POV 语义不变。

## 当前入口

- 便携版：`dist/CS2 Demo Show/CS2 Demo Show.exe`，数据库为 EXE 同目录 `data/csdemo.sqlite3`。
- 开发版：`start-electron.bat`，默认根目录 `data/csdemo.sqlite3`。
- `CS2_DATABASE` 可为开发版和维护命令指定绝对文件路径。便携版强制使用自身数据目录，不继承开发数据库配置。
- 后端 JDBC 和 Python 解析器访问同一个文件。`MYSQL_*` 仅供明确执行的旧库迁移工具使用。
- `sqlite_schema.sql` 是两端共用 DDL；Maven 把它打入 JAR，便携构建把它复制到解析器旁。
- `init_mysql.py`、`demoparser2_mysql.py` 保留历史文件名以兼容已有入口，实际代码使用 SQLite。

不再启动数据库服务，也不创建数据库用户、密码或数据库端口。全量构建不再需要或包含 MySQL。刷新既有成品保留其旧运行时目录，但 SQLite 启动不使用 MySQL。

## 旧开发库迁移

在旧 MySQL 可访问时，从源码根目录执行：

```powershell
.venv312/Scripts/python.exe tools/migrate_mysql_to_sqlite.py `
  --env-file .env --output data/csdemo.sqlite3
```

`.env` 的 `MYSQL_HOST`、`MYSQL_PORT`、`MYSQL_DATABASE`、`MYSQL_USER`、`MYSQL_PASSWORD` 只用于连接源库，不会改写 `.env`。目标存在时命令直接拒绝覆盖；要保留多个数据库，可选择另一个新的目标文件并通过 `CS2_DATABASE` 使用。

迁移使用只读、一致性快照，按原 ID 复制九张业务表，保留空值、JSON、显示名称、统计字段与日期，不重新解析 Demo，也不重算比分。每张表按原主键顺序核对行数和 SHA-256，再执行外键及完整性检查。全部通过后才发布目标文件，旁边的 `.migration.json` 保存验证结果。失败仅移除本次 UUID 临时数据库，源库不变。

Demo、头像、POV、收藏、录制配置和媒体文件不存于 SQLite 表中，迁移不会移动或删除它们。便携数据搬迁仍只重定位原数据目录自身 `uploads` 内的 Demo 路径；不猜测或修改外部路径。

## 旧便携库迁移

新版发现 `data/mysql` 且没有 `data/csdemo.sqlite3` 时会停止启动并保留现场，避免把旧库误当空库。先保留旧版程序和完整 `data` 备份，在旧版运行其自有 MySQL 时，用其实际本地端口和 `data/database-credentials.json` 中应用账户配置源连接，再将上述命令的 `--output` 指向新数据目录的 `csdemo.sqlite3`。不要使用历史 PID 或端口，不要连接或终止不属于该程序的 MySQL。

这条路径需要源码环境中的迁移工具；正常 SQLite 用户无需 MySQL 或迁移依赖。迁移完成后关闭旧版，再启动新版。数据库 ID 保持不变，因此原 POV 目录及本地收藏的比赛引用仍有效。

## 并发与备份

SQLite 使用 WAL、外键检查、60 秒写锁等待和 FULL 同步。解析、坐标修复、比赛包导入及删除使用立即写事务，读请求仍读取已提交的快照。多个解析任务可以排队，但同一文件同一时刻只有一个写事务；超时失败会回滚，不发布半场统计。

正常退出后备份整个 `data` 文件夹。运行时可能有 `csdemo.sqlite3-wal` 和 `csdemo.sqlite3-shm`，不能只复制主文件；在线备份应使用 SQLite backup API。升级不删除旧 MySQL 数据，也不清理用户缓存和媒体。

## 验证入口

```powershell
.venv312/Scripts/python.exe -m unittest discover -s tests -p 'test_*.py'
node --test web/src/lib/*.test.js electron/backend-build.test.cjs electron/portable-runtime.test.cjs tools/pov/batch_capture.test.js
node electron/backend-build.cjs
```

Java 测试现使用真实 SQLite 文件覆盖比赛包去重、空值、媒体和备注、ID 重映射、回滚、外键、JSON 及 WAL 读写。Python 覆盖中文路径、共享 DDL、失败回滚和竞争写入。真实便携验收通过 `tools/verify_portable.cjs` 执行；只有显式 `--record` 才启动游戏重新录制。

当前 schema 版本 2 显式保留 MySQL 玩家主键的非空语义。版本 1 的两张小型身份表在一个事务中保留值并升级约束；不重写大型坐标表，也不重算统计。
