# 架构说明

## 1. 数据流

```text
手动录入 / 本地脚本 / 截图整理 / 只读 API
                 │
                 ▼
        health_metrics.csv  (47 列主表)
                 │
     ┌───────────┼────────────┬──────────────┬─────────────┐
     ▼           ▼            ▼              ▼             ▼
energy_balance  nutrition   sleep_sessions  activity_hourly  watch_workouts  body_measurements
     │           │            │              │             │
     └───────────┴────────────┴──────────────┴─────────────┘
                 │
                 ▼
          gui_server.mjs  ──►  gui.html（离线单文件）
                 │
                 ▼
          daily_scores.json（AI 分析层）
          goals.json / day_context.json（目标与情境）
          snapshots/（本地快照）
```

- `health_metrics.csv` 是健康指标的唯一主表，固定 47 列，日期 `YYYY-MM-DD` 为主键。
- 其余文件均为按日期关联的派生或明细数据，不改变主表列数。
- `body_measurements.json` 保存训记同步的分侧围度与肩宽；胸围 `chest_cm`、体重、体脂与腰围仍写入主表对应列。
- `profile.json` 提供目标与模型参数；浏览器只接收脱敏后的目标参数。
- `food_refs.json`（可选，Git 忽略）保存个人常吃食品的每 100 g 纤维/钠标签，优先级高于 `nutrition.mjs` 内置示例表，并通过 `POST /api/food-refs` 在线维护。
- 前端源码位于 `src/`，通过零依赖 `node build_gui.mjs` 拼装为单文件离线 `gui.html` 并校验内联 JS 语法与静态 ID 唯一性。
- 浏览器只访问同源 `127.0.0.1` 服务，不直接访问外部分析服务。

## 2. 模块职责

| 模块 | 职责 |
|---|---|
| `gui_server.mjs` | 本地 HTTP 服务、静态页面、同源写入接口、读取派生数据 |
| `upsert_health.mjs` | 主表字段校验、跨字段逻辑、文件锁、滚动备份、原子替换 |
| `profile.mjs` | 读取、合并和校验档案配置；向浏览器隐藏本地密钥路径 |
| `sync_energy.mjs` | 训记只读同步、训练正式组提取、每日热量收支估算 |
| `nutrition.mjs` | 按食材记录估算纤维和钠；人工覆盖与复核失效 |
| `sleep_sessions.mjs` | 同日多段睡眠校验、汇总与主表回写 |
| `activity_hourly.mjs` | 读取分时活动分布 CSV |
| `scores.mjs` | 每日 AI 评分校验、加权、审计指纹与原子保存 |
| `goals.mjs` | 目标阶段日期不重叠、减载周与乐观锁 |
| `day_context.mjs` | 称重条件、情境标签与均重排除 |
| `insights.mjs` | 只读洞察分析：数据体检、周报、训练进步、睡眠、餐次与围度提醒 |
| `snapshots.mjs` | 本地快照、SHA-256 清单、恢复前安全快照与损坏拒绝 |
| `watch_workouts.mjs` | 手表训练场次校验与保存 |
| `reconcile_xunji_body.mjs` | 训记身体数据只读核对；体重/体脂/腰围/胸围写入主表，其余围度写入 `body_measurements.json` |

## 3. 主表 Schema 1.1（47 列）

| 分组 | 列 |
|---|---|
| 基础与活动（9） | `date`, `steps`, `active_min`, `active_km`, `watch_active_kcal`, `watch_total_kcal`, `resting_hr_bpm`, `energy_subjective`, `hunger_subjective` |
| 睡眠（14） | `sleep_score`, `sleep_start`, `sleep_end`, `sleep_total_min`, `sleep_actual_min`, `sleep_latency_min`, `sleep_awake_min`, `sleep_rem_min`, `sleep_light_min`, `sleep_deep_min`, `sleep_spo2_avg_pct`, `sleep_skin_temp_diff_c`, `sleep_hr_avg_bpm`, `sleep_resp_avg` |
| 身体成分（18，兼容字段前缀 `s400_`） | `weight_kg`, `bodyfat_pct`, `s400_bmi`, `s400_score`, `s400_fat_kg`, `s400_lbm_kg`, `s400_muscle_kg`, `s400_muscle_pct`, `s400_skeletal_muscle_kg`, `s400_water_kg`, `s400_water_pct`, `s400_protein_kg`, `s400_protein_pct`, `s400_bone_kg`, `s400_visceral_fat`, `s400_bmr_kcal`, `s400_whr`, `s400_body_type` |
| 围度与备注（6） | `waist_navel_cm`, `shoulder_cm`, `chest_cm`, `arm_flexed_cm`, `thigh_cm`, `notes` |

缺失值保持为空字符串。`upsertMany` 不接受 0 代替缺失；只有显式 `clear_fields` 才能清空已有值。日期按本地自然日对齐：睡眠记在醒来日期，步数与活动记在记录日期，晨起体重和围度记在测量日期。

## 4. 持久化与并发

- 主表写入：同目录临时文件 → `fsync` → 回读解析校验 → 滚动备份（默认 5 份）→ 原子替换。
- 并发保护：`.lock` 独占文件锁，过期锁可恢复；批量输入先全部校验，任一条失败整批不写。
- 派生 JSON/CSV 写入：临时文件 + 备份 + 原子替换；文件损坏时只读降级并报告错误，不覆盖原文件。
- `body_measurements.json` 结构为 `{ version, updated, days: { "YYYY-MM-DD": { date, source, syncedAt, metrics: { key: { value, label, sourceType } } } } }`；写入使用 `.lock`、临时文件、`.bak` 与原子替换，只补缺失项，冲突保留原值。`GET /api/data` 返回 `measurements`，快照包含该文件。
- `gui.html` 的体型与围度卡有 9 个测点：主表 5 项（肩围、胸围、屈臂围、肚脐腰围、大腿围）加训记同步的颈围、臀围、小臂围、小腿围。对 `shoulder_cm`、`arm_flexed_cm`、`thigh_cm` 采用展示层回退：本地主表字段缺失时分别读取 `shoulder_width_cm`、左右臂围均值、左右腿围均值；`neck_cm`、`hip_cm`、`forearm_cm`、`calf_cm` 直接读取训记同步值。均标注实际口径与「训记同步」，不写入主表，也不参与体模轮廓计算。
- 备份、锁、真实数据文件均在 `.gitignore` 中排除。

## 5. 档案配置与热量模型

`profile.example.json` 给出通用示例值。真实使用时复制为 `profile.json` 并修改。`sync_energy.mjs` 从档案读取：

- `energy.maintenanceKcal`：日常维持热量起点。
- `energy.averageTrainingKcal`、`energy.averageTennisKcal`：已包含在维持热量中的平均运动消耗。
- `energy.stepsKcalPer1000`：相对步数基线的每千步调整。
- `energy.fallbackMassKg`：缺体重时的参考体重。
- `energy.tennisMet`：网球净 MET 参数。

净训练消耗：

```text
非网球净消耗 = max(0, 训练总热量 - 训练分钟 × 体重 / 60)
网球净消耗   = 网球分钟 × tennisMet × 体重 / 60
估算消耗     = 维持热量 - 平均训练 - 平均网球
             + (步数 - 步数基线) × stepsKcalPer1000 / 1000
             + 净训练消耗
热量差       = 估算消耗 - 记录摄入
```

当天、隔夜待复核、少于两类餐次、缺饮食或训练状态不明的日期暂缓计算。缺步数时按基线试算并标记“步数估算”；实录 0 步照常计入。该模型是回顾性估算，不是实测 TDEE。

## 6. 饮食、纤维与钠

- `nutrition.json` 保存每日自动小计、人工覆盖和复核状态。
- 纤维优先使用记录中的 `ntr.fiber`；钠按本地参考表或包装标签依据换算。
- 单位不是克、份量无效或缺少依据的食材进入 `missing`，整日结果标记为“部分小计”。
- 日均值只统计完整日值；部分小计、预填餐和未确认全天不参与历史均值。
- 预填是按日期和餐次生效的临时核对状态，跨日自动失效。

## 7. 力量训练与逐组明细

`sync_energy.mjs` 从训记训练响应中提取主训模板（推/拉/腿 A、B），过滤独立热身、拉伸、未完成组和热身组，保留：

```json
{
  "title": "腿A",
  "minutes": 48,
  "moves": [
    { "name": "杠铃深蹲", "sets": [{ "kg": 80, "reps": 6, "rpe": 8 }] }
  ]
}
```

`strength` 以 base64 JSON 存入 `energy_balance.csv` 的最后一列，避免 CSV 逗号冲突。哑铃重量沿用原始记录，不自动乘 2；自重或辅助动作的重量为 0 或空，不作为越重越强的依据。

## 8. 多段睡眠

`sleep_sessions.json` 保存逐段起止、类型、评分、总窗口、实睡、分期、血氧、皮温、心率和呼吸。主表 14 个睡眠字段保存当日汇总：

- 总窗口、实睡、清醒和分期：求和。
- 评分、起止、潜伏：主睡或首段。
- 血氧、皮温、心率、呼吸：按实睡分钟加权。
- 单段允许 ±3 分钟舍入容差；多段汇总容差按 `3 × 段数` 放宽。

## 9. 每日 AI 评分

`daily_scores.json` 为独立分析层，不修改主表。分项与权重：

| 分项 | 权重 |
|---|---:|
| 饮食 | 35% |
| 训练 | 25% |
| 恢复 | 25% |
| 活动 | 15% |

缺失分项不按 0 分处理，综合分按剩余权重重新归一化。`scores.mjs` 校验分数为 0–100 整数、文本长度、置信度和时间格式，并覆盖 AI 传入的总分。

评分记录可包含 `rubricVersion`、`model` 与 `deltaReasons`，保存时自动生成 `evidenceHash`，覆盖当天主表行、收支原始行、营养、多段睡眠、手表训练与情境标签。读取时若指纹不匹配标 `stale=true`；旧评分无指纹时兼容为 `legacy` 且 `stale=null`。

## 10. 洞察、目标阶段、情境与快照

`goals.json` 保存按日期生效的目标阶段，字段包含类型、起止日期、体重/体脂/腰围目标、蛋白质、训练日/休息日热量区间、每周力量/网球次数、减载周与备注。阶段日期不得重叠；保存采用 `.lock`、临时文件、`.bak` 和 `revision` 乐观锁，冲突返回 409。减载周从所给日期起连续 7 天。

`day_context.json` 按日期保存称重条件、标签、异常称重排除与备注。称重条件与标签枚举固定，清空全部字段时删除当天记录，按日版本号防止并发覆盖。总览均重计算跳过 `excludeWeight=true` 的日期。

`insights.mjs` 是纯函数只读分析层，不写文件。输出 30 天数据体检、7 天周报对比、训练进步、睡眠规律、餐次营养与 14 天围度提醒。推拉腿平衡直接读取近 28 天收支训练明细，腹肌等核心动作单独归类；辅助引体按辅助重量下降、自重按总次数判断；`buildInsights` 不包含随时间变化的生成时间，避免自动刷新误判。

`nutrition.mjs` 的 `mealBreakdown(row)` 按已确认餐次拆分基础营养，纤维与钠仅用通用参考值估算，覆盖不足标记 `partial`，不写入 `nutrition.json`。

`snapshots.mjs` 在 `snapshots/` 保存健康主表与运行时数据文件，附带 `manifest.json` 和 SHA-256。恢复前自动创建 `pre-restore` 快照并校验大小、哈希与 JSON；检测到 `.lock` 时拒绝。快照不包含 `profile.json`、源码、缓存、旧备份和截图。

新增同源接口：`POST /api/goals`、`POST /api/day-context`、`POST /api/backup`、`GET /api/snapshots`、`POST /api/snapshots/restore`、`GET /api/export.csv`。导出只输出健康主表字段，虚拟列只在界面显示。

## 11. 隐私边界

- 公共仓库只保留源码、通用配置、合成演示数据和开源文档。
- 真实健康数据、`profile.json`、备份、截图、导出和密钥留在本地，均被 `.gitignore` 排除。
- 服务不监听公网，不发送遥测；外部同步仅在用户显式执行时发生。
- `scripts/check-public.mjs` 在公共提交前检查数据文件、私人配置、路径和令牌模式。

### v1.19.0 · 双设备趋势图与恢复区交互优化

`renderWatchMetrics()` 支持 30 天 / 90 天 / 全部时段，左侧常驻双设备摘要卡、同日差值胶囊及 7 项同日横评表；`drawWatchSeries()` 主表连续日实线绘制、跨日缺测用淡虚线桥接，手表使用紫罗兰虚线串联低频测点，单日样本自动叠加水平参考线与同日垂直差值标尺。`renderRecovery()` 在近 7 天无能量分且无错误时隐藏 `#wmRecovery` 并在睡眠卡标题栏显示 `#wmSleepAddScore` 快捷按钮，有数据时自动展开完整恢复面板。`paintScene()` 移除人体图设备双色分区，保持统一雕塑渲染与 9 项测点高亮，`renderWatchEntryCard()` 随录入页日期切换同步展示当前日手表摘要芯片。

### v1.18.1 · 总览展示逻辑

`renderWatchMetrics()` 按指标构建主表与手表序列。两张读数卡各用所选时段内该来源最近两次有效值。差值摘要取最近的同日同指标配对，表格优先用该日期，缺配对时可显示其他指标的最近配对日并标注日期。`drawWatchSeries()` 按连续日期分段，孤立测量只画点。`renderRecovery()` 使用独立的近七日窗口。

`paintScene()` 将分区模式纳入画面缓存。总览用两色表示参考设备，试调和编辑使用原模型。`regionDetail()` 按字段和侧别找上次值，左右差须同日两侧都有记录。局部围度来自主表与围度侧表，设备的全身成分只进入双设备图。

### v1.18.0 · 手表身体成分与能量得分

watch_metrics.mjs 按日期管理 watch_metrics.json（version、updated、days）。GET /api/data → watchMetrics，同源 POST /api/watch-metrics 提交 date、version（新建 0）、source、body、energy_score、energy_grade、notes。body 键为 weight_kg、bodyfat_pct、skeletal_muscle_kg、fat_mass_kg、body_water_kg、bmi、bmr_kcal。部分字段合并，显式 null 清字段，clear:true 清整日手表指标。CLI 数组在一个锁内校验、备份和原子提交，重复相同数据跳过。快照包含此侧表。

主表 47 列。体重、体脂取主表（可含手动及训练应用同步数据），其他对比取 s400_*，水分使用质量。分设备按日断线，仅同日同字段算差，至少两对才显示平均差。能量得分按记录日对照睡眠、精力与前一日训练，不参与收支和 AI 权重。
