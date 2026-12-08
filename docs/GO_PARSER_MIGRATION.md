# Go 正式解析入口

2026-10-25：正式上传从 Python / demoparser2 切换到现有 Go / demoinfocs v5.2.0 工具，使用 `-parse -demo PATH` 直接导入原 SQLite 表。未添加第二个 Demo 解析引擎；新增的 modernc.org/sqlite 仅负责 SQLite 存储。

## 保留的能力

- Header、正式边界、最终固定队伍、真实队名、回合与 MR3 比分映射。
- 击杀、助攻、伤害、炸弹事件、计分板累计伤害与网络闪光致盲。
- 每四 tick 的位置、状态变化补点、武器/道具/经济/护甲、枪口事件、真实弹体轨迹。
- 烟雾网络体素重建、实际活动燃烧火点、实体生命周期和 Nuke 分层。
- 原 SQLite schema v2、SteamID 身份与 Java 统计口径。

导入在单个 `BEGIN IMMEDIATE` 事务内执行；失败回滚。旧比赛可用 `-shapes-match ID -database PATH` 只补烟火空间事件；不重写统计、位置、POV 或收藏。

Python 仍用于 POV 控制、头像、数据库维护与历史解析回归，正式上传不再调用 Python Demo 库。新便携包不携带第二个 Python Demo 引擎；旧便携端中闲置的 Python 依赖不主动删除。

## 本次真实 Demo 回归

- Nuke：10 名玩家、24 回合、13:11；157 条击杀及助攻归属、636 条伤害、202 次致盲与原数据库完全一致。
- Dust2：10 名玩家、20 回合；139 条击杀及助攻归属、482 条伤害、226 次致盲与原数据库完全一致。
- 两场的元数据、阵容、累计伤害、队名、胜方、冻结结束、回合正式结束与炸弹记录均逐项一致。
- Nuke 后端分析 JSON 完全一致，包括武器、回合、高光与残局。
- 隔离后端将 Python 路径设为不存在，真实上传 Dust2 成功，日志为 `engine demoinfocs-v5.2.0`；同一文件再次上传正确跳过。
- Go 测试覆盖损坏 Demo 导入/补采的事务回滚、Source2 玩家 ID 类型、武器归一化、换边与体素解码；前端测试覆盖无未来快照、实体重用、空火场与上下层。

详细对照、上传响应与统计表哈希保存在本机忽略目录 `work/utility-shapes/`，不提交 Demo、数据库或构建产物。

## 开发验证

在 `tools/replay_positions` 执行 `go test ./...` 与 `go build -o replay_positions.exe .`；后端执行 `mvn -q test`、`mvn -q -DskipTests package`；前端执行 `node --test src/lib/*.test.js` 和 `npm run build`。

本次验证覆盖现有两份 Demo；其他游戏补丁和特殊录制格式仍需真实样本回归。烟雾为网络采样重建投影，燃烧边缘为活动火点近似足迹，不能宣称游戏引擎逐像素可见性或精确伤害边界。未知格式保留明确的近似显示。

## 本场昵称修复（0.1.5）

Demo 玩家控制器 `m_iszPlayerName` 优先于 demoinfocs 的账户 `Player.Name`，用于新导入阵容和事件姓名。`-names-match ID -database PATH` 重新扫描原 Demo，只在事务中修复 `match_players.display_name`、击杀/伤害/炸弹/通用事件中的姓名；保留 SteamID、match ID、队伍、统计、时刻、空间采样和 POV。JSON 使用 UseNumber 保留 64 位标识及空间数值。后端单场阵容优先使用本场 display_name，全局名称仅为缺失回退。

## 手雷网络半径（2026-10-27）

正式 Go 导入读取 HE 实体的 `m_DmgRadius` 和可用的 `m_flDamage`，以爆炸 tick、实体 ID、序列号和采样 tick 保存 `grenade_blast_params`。实体移除后只接受最多 8 tick 的最近采样。`-blast-params-match ID -database PATH` 完整解析成功后，以短事务只更新这类元数据；损坏 Demo 不会删除原有事件。

现有 Ancient、Inferno、Mirage、Dust2、Nuke、Anubis、Cache 七场补采 632 条，半径均为 350 游戏单位；补采前后所有原有表和非新增事件逐行哈希一致，SQLite quick_check 通过。Cache 新旧 Go 导入的比赛元数据、阵容、104 条击杀、367 条伤害、20 条炸弹记录、回合和 321184 条正式位置语义行一致（忽略导入时间及无序遍历生成的行 ID）。验证记录位于本机忽略目录 `work/he-radius-validation/`。

该字段是爆炸半径参数，不能据此宣称已重放墙体遮挡、护甲或逐点伤害，也不是引擎烟尘流体采样。

## 暂停时间补采（2026-10-27）

正式 Go 从 CCSGameRulesProxy 的冻结阶段、技术/战术暂停及恢复标志读取暂停证据，结合真实 m_iFreezeTime 和冻结结束 tick 生成 replay_pause_skip；保留完整正常购买阶段。无确认暂停、正常时长缺失或无超额等待时不生成跳过区间。`-pause-timing-match ID -database PATH` 事务补采这类事件，不改变原有统计和位置。7 场已补采 31 段，原表及非新增事件哈希与 SQLite quick_check 一致；Cache 第 4 回合为 20798→23317，23317→24597 保留完整 20 秒购买时间。
