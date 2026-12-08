# SQLite 切换验证（2026-10-09）

用户明确要求改用 SQLite。源码和固定便携成品已切换，旧 MySQL 原库与运行时保留。

- 16 项 Java、36 项 JS、28 项 Python 测试通过；独立 Maven package 通过。
- 系统 PATH 下、仅内置运行时：真实 Demo 10 人、42 回合解析，比赛包导出/重复导入、中文数据移动后的重启和回放通过。
- 刷新后的 EXE 隐藏 smoke 运行退出码 0，渲染器健康 API 返回 engine=sqlite，显示统计和回放，证据在 `.cache/sqlite-portable-acceptance/验收 数据-移动后-移动后/`。
- 旧开发 MySQL 的 11 场比赛、92 名玩家、110 条场内玩家、957 回合记录、72,359 事件、1,934 击杀、7,632 伤害、387 炸弹事件及 12,671,971 坐标逐表摘要核对通过。外键、完整性检查及最终发布均通过，证据为 `data/csdemo.migration.json`。11 场真实 API 的比分、K/A/D、ADR、Rating、WE、分析与首回合回放核对通过，跨比赛玩家武器及 CT/T/残局统计一致，证据为 `.cache/sqlite-real-regression/regression.json`。比赛 17 / 16 武器榜前 20 条边界有同击杀并列选入差异，双方条目的完整计数已独立核对一致。
- 本次未重新录制 POV；录制逻辑回归测试通过，不宣称 SQLite 新实录或多机验收。
- 当前固定目录保留旧 MySQL 程序与许可证，但启动不运行它；新全量构建不打包 MySQL。
- 源码没有前端页面改动，复用原有前端构建。原用户修改、媒体、缓存、收藏和设置保留；未提交、未建立 PR、未制作 ZIP。

干净 Windows、Win10、多机、全 Demo/游戏版本、签名、自动更新、多层雷达与 8GB 实包仍未全面验证。

SQLite schema 版本 2 明确玩家及场内玩家主键不可为空；Python / Java 的版本 1 升级、外键和事务回归通过。EXE 启动时仅启动 Java 后端，不启动 MySQL。
