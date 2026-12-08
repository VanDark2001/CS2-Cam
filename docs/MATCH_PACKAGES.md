# 比赛包与收藏界面

## 使用范围

比赛列表和个人收藏夹均提供「导入比赛包」。比赛页「导出整场比赛」携带原始 Demo、整场已解析数据和所有已完成 POV；收藏页「导出本场收藏」携带当前比赛的数据、收藏名称/备注，以及收藏回合/SteamID 对应的已完成视角，不混入其他回合或玩家视频。导出完成后点击「下载比赛包」，将 `.csdemo` 文件交给其他使用同版本程序的人，再通过导入入口恢复比赛。

- 收藏夹直接显示中文地图名、地图图标和真实比赛时间。旧收藏从比赛列表补齐元数据，不需要重新收藏。
- 比赛列表显示完整日期和分钟；仅有导入时间时明确标注，不伪装成比赛开始时间。
- 收藏名称和备注平时为文本，编辑时才出现输入框；回合、玩家和打开/生成/删除操作分区排列。旧收藏默认名称为中文地图与回合。
- 已生成视角显示数量；部分完成默认只生成缺少玩家，全部完成保留「重新生成 POV」，需要二次确认，不覆盖原视频。重复同一范围打包同样保留导出按钮并二次确认，取消可继续使用原下载链接。该打包提示限当前界面会话，刷新后不承诺记住旧任务。
- 收藏仍属于当前 Electron/浏览器的本地存储。导出只携带当前运行界面中本场比赛的收藏，不读取其他浏览器配置。

## 内容与限制

版本 1 包是 ZIP 容器。`scope=match` 包含 `manifest.json`、白名单数据表的 `data.ndjson`、`demo/source.dem` 原始 Demo 和整场已完成 POV；`scope=favorites` 只包含收藏范围数据与视角，不携带原始 Demo。地图、日期、队伍、SteamID、回合和事件关联、未知坐标、收藏名称和备注均保留。`scope` 为 `match` 或 `favorites`；省略时按整场导出，导入兼容不含 Demo 的早期版本 1 包。

不包含数据库密码、个人配置、录制脚本、日志、原始帧或头像。整场包的 Demo 会在导入时恢复到接收者的 `uploads` 目录，因此接收者可继续生成 POV；收藏包仍只适合查看统计、2D 回放和已录制 POV。老版本不含 Demo 的包仍可导入，但无法仅凭已解析数据生成新的游戏画面。

单包最大 8GB，解压后总量最大 8GB。任务在后台处理，上传阶段显示进度；下载使用后端文件流，不把整个视频放入前端内存。临时包会在后续任务触发时清理超过 24 小时的目录，重启后端后旧任务下载链接不再有效，可重新导出。

导入验证版本、文件白名单、路径、数量、大小和 SHA-256；拒绝路径穿越、未知文件、损坏文件、未知数据库列及无效回合关联。SHA-256 是完整性检查，不是发布者签名，应仅导入可信来源的包。

新比赛获得本地 ID，关联的回合 ID 一并重映射。同一 Demo/数据包重复导入不覆盖已有统计，不重复相同视频；已有本地收藏及备注优先保留。数据库失败会回滚，并清理本次创建的文件，不删除原有视频。

## 代码入口

- `server/src/main/java/com/csdemo/controller/MatchPackageController.java`：请求、任务状态和下载。
- `server/src/main/java/com/csdemo/service/MatchPackageService.java`：导出、验证、文件安装和重复导入处理。
- `server/src/main/java/com/csdemo/repository/MatchPackageRepository.java`：流式数据导出和事务导入。
- `web/src/composables/useMatchPackages.js`、`components/MatchPackageControls.vue`：共享任务状态、上传进度和收藏合并。
- `web/src/pages/FavoritesPage.vue`、`MatchesPage.vue`：地图、日期和操作布局。
- `docs/design/templates/favorites.md`、`matches.md`：界面验收声明。

## 验证

```powershell
Push-Location server
mvn -q test
mvn -q -DskipTests package
Pop-Location
node --test web/src/lib/matchDisplay.test.js web/src/lib/povFavorites.test.js web/src/lib/povPlayback.test.js web/src/lib/povAvailability.test.js
Push-Location web
npm run build
Pop-Location

# 需要源码后端在 8092；脚本自动创建独立临时数据库及 8093 接收后端。
# 不向正式 csdemo 导入。结束后关闭测试后端并删除自己新建的临时数据库。
.venv312/Scripts/python.exe -u -m tools.verify_match_package --match 22
.venv312/Scripts/python.exe -u -m tools.verify_match_package --match 22 --scope favorites
```

Windows 正在运行目标 JAR 时可能锁定 Maven 输出，可用 `-Dcsdemo.build.directory=.cache/test-build` 进行测试构建；正式打包需要先停止由该目标 JAR 运行的后端。

2026-10-09 实测：Java 6 项、JS 8 项测试通过，标准 Maven 打包及前端构建成功。比赛 22 实际 547MB 包在独立 MySQL 中导入为比赛 1：714,901 条坐标、10 名玩家、全部数据表数量、统计结果、日期和地图一致；两个约 76.67 秒 POV 可加载，重复导入不增加比赛或视频。浏览器同时验证上传、收藏合并、回放和桌面/390px 收藏布局。测试并未修改正式比赛数据或 Electron 的本地收藏。

后续范围修订：Java 测试增至 10 项，增加整场与单人收藏范围、整场 Demo 携带、收藏包不携带 Demo、名称保留、缺失视角提示、同一人重复录制防护，以及单人包导入已有多人录制时不重复复制视频。新版单人收藏包真实往返保留 714,901 条坐标、10 人和统计，视频只含选定玩家；整场包大小会包含原始 Demo。
