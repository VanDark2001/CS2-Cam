# 回放坐标缺失诊断与修复（2026-10-08）

## 已证实的根因

`超长加时.dem` 是 289,438,955 字节的 SourceTV Demo，数据库对应比赛 22，共 42 回合。
本机安装的 `demoparser2 0.42.0` 将实体句柄索引截为 11 位；此 Demo 中九名玩家的实体索引超过 2047，导致坐标、血量、护甲和玩家实体装备全部缺失。

例如 tick 85000，Tw1st_zZ 的 `m_hPlayerPawn=16533536`：旧索引为 `handle & 2047 = 32`，真实索引为 `handle & 16383 = 2080`。唯一能解析的玩家索引是 601，旧掩码恰好没有截断它。
原始 `parse_ticks` 就返回九人的 NaN，因此此次缺失发生在解析器内部；MySQL 和 Vue 接收到的本来就是不完整数据。

上游已有 [14 位实体句柄修复](https://github.com/LaihoE/demoparser/pull/363)，实现见 [entity_handle.rs](https://github.com/LaihoE/demoparser/blob/main/src/parser/src/entity_handle.rs)。本次查询 PyPI 最新仍为 0.42.0，本机实际安装包仍复现旧索引行为，不能只靠重装同一版本解决。

## 当前实现

- `replay_positions.py` 在正式开始后的三个采样 tick 对比真实句柄索引与解析器 `entity_id`，并对完整原生流继续检查，以覆盖加时后期才出现的大索引。
- 检测到错误索引或正式阵容缺少坐标时，调用 `tools/replay_positions/replay_positions.exe`，使用锁定的 `demoinfocs-golang/v5 v5.2.0` 读取真实玩家实体。
- 兼容流按四 tick 采样，使用 Demo 的 tick，与现有回放时间轴对齐。原先可解析玩家在 tick 18530、85000、262143 的位置与独立解析完全一致；数据库任意 tick 查询使用最近已保存采样，不取未来位置。
- 读取真实坐标、朝向、生命、护甲、经济、当前武器和库存；未知属性保留 null。保留刀具 item definition 对应的变体名称。
- NDJSON 临时文件逐行读取，数据库批量写入；不构造整场 Python 字典列表。临时文件自动清理。
- 导入前后均校验全部正式阵容的坐标覆盖。仍缺失时明确失败，事务不提交，避免再把只有一人的回放标为成功。
- 正式统计继续使用原有 Python 解析流程。队伍仍按 `match_players.team_number` 分组，不能按实时 T/CT 重组。
- `electron/package.json` 已包含 `replay_positions.py`；现有 `tools` 打包资源包含坐标导出器。

## 构建与单场修复

首次构建需要 Go 1.24+。本机已构建 `tools/replay_positions/replay_positions.exe`，后续运行不需要重新下载依赖。二进制受 Git 忽略；源码与 `go.mod`、`go.sum` 应保留。

```powershell
Push-Location tools/replay_positions
go build -o replay_positions.exe .
go vet ./...
Pop-Location

.venv312\Scripts\python.exe -X utf8 replay_positions.py --match 22 --demo 'C:\Users\10903\Desktop\超长加时.dem'
.venv312\Scripts\python.exe -m unittest discover -s tests -p 'test_replay*.py'
```

兼容导出器缺失或源码较新时，Python 自动尝试构建；没有 Go 会提示明确错误。原生解析仍正常的 Demo 不需要调用 Go 导出器。
单场修复只事务替换该场 `player_positions`，不重新导入比赛，不修改比分、阵容、击杀、伤害或事件。使用与完整导入相同的数据库连接锁；失败回滚。

## 本次验收结果

- 比赛 22 从 1 人、286,801 条旧位置，恢复为 10 人、714,901 条四 tick 采样；各人约 71,500 条，较少的行数是采样间隔变化，不是坐标缺失。
- 42 个正式回合全部覆盖 10 名玩家，已保存行的坐标与血量均无 null；玩家退服后不伪造实体快照。
- 比赛、阵容、击杀、伤害、事件、回合与炸弹事件七张表修复前后的逐行 SHA-256 一致。
- 正常比赛 21 的采样实体索引无错误，继续使用原解析路径。
- 真实后端比赛 22、第 39 回合、tick 262143 返回 10 人坐标、血量、装备与 K/D/A。
- 真实 Vue 页面第 12 回合、tick 69128 显示完整十人地图与卡片；页面错误日志为空。保存的整页截图为第 9 回合购买阶段：`.cache/replay-coordinates-fixed.png`。
- Python 回放测试 8 项通过；Python 语法、Go 构建与 vet、Maven package 通过。此次未修改 Vue 页面代码。

后端有内存回放缓存，旧桌面进程需重开。数据已修复，不需要删除比赛或再次上传 Demo。
此修复针对玩家快照；已有独立视觉事件与 POV 录制问题不在本次修复范围内。
