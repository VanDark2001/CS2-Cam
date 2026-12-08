# 回放数据库存储优化（2026-10-13）

## 新解析

replay_positions.py 写入前以每玩家 4 tick 间隔采样（64 tick/s 对应 16 Hz），保留血量、护甲、存活、阵营、经济、武器、背包状态变化及每玩家首尾帧。原始击杀、伤害、投掷、炸弹和回合事件完全保留。

sqlite_schema.sql 的新建数据库仅保留 idx_positions_match_tick 和 idx_positions_player_tick；移除两条额外坐标索引。已有数据库不会自动删索引或抽样。

## 已有数据库

工具 tools/compact_replay_database.py 使用一致性只读快照，写入全新输出文件，不覆盖源数据库。非位置数据逐表 SHA-256 核对，保留位置行 ID、数据库版本及序列，进行 integrity_check 和 foreign_key_check。

示例：

```powershell
python tools/compact_replay_database.py --source "旧数据库路径" --output "新的目录/csdemo.sqlite3"
```

输出必须是尚不存在的文件。执行前后会有两份数据库占用磁盘。

## 本机结果

来源：dist/CS2 Demo Show - No Recording Tools/resources/project/data/csdemo.sqlite3。
副本：.cache/optimized-database-2026-10-13/csdemo.sqlite3。
报告同目录 csdemo.report.json。

- 3,230,072,832 字节 → 535,875,584 字节（约 3.01 GiB → 511 MiB，减少 83.4%）。
- 10,529,990 条位置记录 → 2,665,475 条。
- 6 场比赛，60 条玩家时间线首尾 tick 均一致。
- 非位置表哈希一致；完整性检查通过；播放器查最近 tick 使用 idx_positions_player_tick。
- 9 项位置解析单元测试及 Maven package 通过。

干净测试包已同步新采样代码及新建库索引策略。原有个人数据库尚未替换；替换前关闭便携程序及录制/解析任务，保留旧文件备份，再将副本复制到该版本实际 data/csdemo.sqlite3。不能在应用运行期间直接覆盖 SQLite 文件，尤其存在 WAL 时。

## 限制

移动坐标由逐 tick 降为 4 tick 间隔，会损失部分空间采样精度；HUD 状态变化额外保留。当前未进行实际视频/地图回放视觉验收，不承诺完全无差异。原生解析器仍会解析所有 tick，此次降低的是数据库落盘体积，不是解析器峰值内存。
