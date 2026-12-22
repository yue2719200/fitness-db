# Changelog

## [1.20.0] - 2026-12-22

- 新增 `food_refs.mjs` / `food_refs.test.mjs` / `food_refs.example.json`：支持本地自定义常吃食品每 100 g 纤维与钠标签（`POST /api/food-refs`，带乐观锁、`.lock`/`.bak` 与快照备份），优先级高于 `nutrition.mjs` 内置示例表；网页提供「常用食品标签」管理弹窗与缺项食材一键补录。
- 新增 `POST /api/body/sync` 与 `reconcile_xunji_body.mjs` `syncXunjiBody()`（15 秒限频、仅补近 7 天空缺、冲突保留本地），页头与「热量收支」提供「同步身体」按钮。
- 总览新增首屏「今日精力/饥饿 3 秒快捷打卡」、睡眠结构卡「睡眠均心率基线偏移」恢复预警微图，以及体脂秤历史报告「内脏脂肪」列与点击展开 16 项全量细项（含推算骨盐率）。
- 将单文件 `gui.html` 拆分为 `src/` 模块化源码与零依赖构建脚本 `build_gui.mjs`（运行时产物仍为单文件离线 `gui.html`）；升级 `启动录入界面.bat` 支持防重静默启动并新增 `停止录入界面.bat`。

## [1.19.0] - 2026-12-21

- 重构总览「双设备身体成分」卡：左侧常驻双设备紧凑读数卡、同日差值胶囊与 7 项同日横评矩阵（点击任意行即时切换右侧趋势图）；右侧采用清晰折线渲染，主表跨日缺测用淡虚线桥接，手表低频测点以紫罗兰虚线串联，单点时自动叠加水平参考线与同日垂直差值标尺；时段切换统一为 30 天 / 90 天 / 全部。
- 优化 3D 人体模型「体型与围度」：移除易误导腰围口径的「设备分区」紫/绿染色模式，回归统一雕塑质感与单色选中高亮，保留 9 项测点及「围度明细与左右对比」对称条。
- 「每日能量与恢复」智能收放：近 7 天暂无能量得分时隐藏整行卡片，收纳为「睡眠结构」卡头部的轻量 `+ 能量得分` 快捷胶囊；录入能量得分后自动展开完整恢复仪表盘与 7 日折线。
- 优化「数据录入」页与弹窗：新增原生「手表身体成分与能量」摘要折叠卡，弹窗拆分为「身体成分（手对手 BIA）」与「每日能量得分（Energy Score）」两区。

## [1.18.1] - 2026-12-21

- 总览将双设备趋势和每日能量分拆为独立卡片。七项指标可直接切换，分别标注设备读数日期，折叠表按同日配对。
- 人体图支持设备分区和围度视图，九个测点可查看围度变化与同日左右差。修复点击扩展测点时跳转到缺失录入框的问题。
- 优化窄屏指标栏、录入框、图表标签、深色主题和减少动效模式。

## [1.18.0] - 2026-12-21

新增独立手表成分与每日能量得分、录入及更新接口、双设备同日对比、上身与下肢围度、睡眠和训练对照、历史 CSV 导出与快照。修复分批补录覆盖已有字段，增加批量失败回滚测试。

本项目使用语义化版本。公共仓库从独立 Git 历史开始，不包含任何私人健康记录或私人仓库历史。

## [1.17.0] - 2026-12-20

### Added

- 体型与围度卡测点从 5 个扩展到 9 个：新增颈围、臀围、小臂围、小腿围，分别读取训记 `neck`、`bot`、`forearm_left/right`、`cav_left/right`；左右分侧围度在标注上显示均值，悬停标题列出左右原始值。
- 每个测点自带 `radius(shape, frontAmount, sideAmount)` 计算指引线位置；`syncedPairReading()` 支持按录入日期截断，历史补录页只显示不晚于当前日期的最近同步值。

### Changed

- 「围度变化」趋势图与体模轮廓仍只使用主表 5 项本地固定口径字段，不混入训记分侧围度。
- 顶部围度计数按 9 个测点统计；演示数据完整时显示 9 项，缺测处保持为空。

### Verification

- `node --test` 47 项全部通过；独立演示副本 Playwright 验证 9 个标注、正面/侧面/背面切换与 320/390/740/1280 宽度无横向溢出。

## [1.16.1] - 2026-12-20

### Fixed

- 体型与围度卡此前只显示本地固定口径字段，训记同步的臂围、腿围、肩宽虽已保存在 `body_measurements.json`，卡片仍显示为空。现新增展示层回退：本地 `arm_flexed_cm`、`thigh_cm`、`shoulder_cm` 缺失时，分别用最近一次训记臂围均值、腿围均值、肩宽显示，并标注「臂围」「腿围」「肩宽」与「训记同步」。
- 顶部围度计数纳入回退值并显示「含训记 N 项」；悬停标题列出左右原始值并说明与本地口径不同。体模轮廓仍按本地固定口径字段估算，主表仍为 47 列。

### Verification

- `node --test` 47 项全部通过；独立演示副本 Playwright 验证体型卡标注、计数与窄屏无横向溢出。

## [1.16.0] - 2026-12-20

### Added

- `reconcile_xunji_body.mjs` 补全训记围度映射：胸围 `chest`→`chest_cm` 写入主表；新增 `body_measurements.json` 保存 `neck`、`bot`、`arm_left/right`、`forearm_left/right`、`leg_left/right`、`cav_left/right` 与 `shoulder`（肩宽 `shoulder_width_cm`）。
- 新增 `saveMeasurements()`、`readMeasurements()`、`readMeasurementFile()`、`measurementsFileFor()`：分侧保存数值、标签与原始字段名，使用 `.lock`、`.bak` 与原子替换，只补缺失项。`reconcile()` 返回 `missingMeasurements`、`matchedMeasurementCount`，CLI `--write-missing` 同时补主表与独立围度。
- 总览新增「其他围度」卡片，显示各项最近一次同步记录与日期；历史明细「身体与围度」「全部主表字段」分组和 CSV 导出包含新字段；`GET /api/data` 返回 `measurements`。快照同步包含 `body_measurements.json`。
- `upsert_health.mjs` 导出 `withFileLock`，`upsertMany` 支持 `onlyMissing` 仅补空值。合成演示数据新增 `demo-data/body_measurements.json` 与对应围度生成。

### Changed

- 训记 `shoulder`（肩宽）与本地 `shoulder_cm`（肩围）明确分开；训记 `arm_*`、`leg_*` 不覆盖本地固定口径 `arm_flexed_cm`、`thigh_cm`。
- 主表仍为 47 列 Schema 1.1；围度缺失时保持为空。`APP_VERSION` 升至 `1.16.0`。
- `scripts/check-public.mjs` 将 `body_measurements.json` 列为必须留在本地的数据文件。

### Verification

- `node --test` 47 项全部通过，含新增围度映射、左右分侧、冲突不覆盖、备份与损坏文件测试；`node scripts/check-public.mjs` 通过。

## [1.15.0] - 2026-12-20

### Added

- 新增「洞察」页：30 天数据体检日历、数据新鲜度、待补录行动、近 7 天周报、目标阶段、训练进步、睡眠规律、餐次营养、围度提醒、本地快照与评分审计。
- 新增 `goals.mjs` / `goals.json` 与 `day_context.mjs` / `day_context.json`：目标阶段按日期生效且禁止重叠；每日称重条件、情境标签与异常称重排除均重。
- 新增 `insights.mjs` 与 `snapshots.mjs`：只读派生分析、SHA-256 快照、`pre-restore` 安全快照和损坏拒绝。
- 历史明细新增日期、状态、字段分组筛选与当前筛选 CSV 导出。
- 新增同源接口 `POST /api/goals`、`POST /api/day-context`、`POST /api/backup`、`GET /api/snapshots`、`POST /api/snapshots/restore`、`GET /api/export.csv`。
- AI 评分新增规则版本、模型、变化原因与证据指纹；评分后数据变更提示「待重算」。
- 餐次营养新增 `mealBreakdown`，按已确认餐次估算蛋白、热量、纤维与钠，覆盖不足标记 `partial`。

### Changed

- 总览新增目标阶段、数据体检、7 日均重与围度摘要卡；评分卡显示审计信息和待重算提示。
- 录入页新增今日情境面板；历史筛选不再受旧输入宽度规则影响。
- 合成演示数据新增 `goals.json` 与 `day_context.json`，并生成带审计字段的评分。

### Verification

- 公共版 43 项 Node 回归通过，`scripts/check-public.mjs` 通过；演示数据均由合成脚本生成。

## [1.14.0] - 2026-12-20

### Added

- 新增 `profile.mjs` 与 `profile.example.json`，把身高、参考体重、评估区间、蛋白质目标、热量目标、步数基线和能量模型参数从源码中分离。
- 新增合成演示数据生成器 `scripts/generate-demo-data.mjs` 与初始化脚本 `scripts/init-demo-data.mjs`，公共仓库可完全离线启动。
- 新增 `scripts/check-public.mjs`，发布前检查真实数据文件、私人配置、备份、截图、路径和疑似令牌。
- 新增公共仓库说明、架构、故障清单、安全策略和发布前本地测试流程。
- 界面支持从档案配置读取评估区间、蛋白质目标、训练/休息日热量区间、步数基线、睡眠目标和能量模型说明。

### Included capabilities

- 47 列本地健康主表，带校验、文件锁、滚动备份和原子写入。
- 单文件离线 `gui.html`，包含总览、热量收支、饮食与运动复盘、数据录入和历史明细。
- 训记只读同步、热量收支模型、纤维/钠估算与人工覆盖。
- 同日多段睡眠、力量训练逐组明细、手表网球记录和每日 AI 评分独立层。
