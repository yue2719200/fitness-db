# Fitness DB · 本地健康日志

### v1.20.0 · 常用食品标签库、网页同步身体、总览恢复预警与源码模块化

- **本地常用食品包装标签库（`food_refs.json`）**：将常吃品牌食品每 100 g 纤维/钠标签外置到 Git 忽略的本地 `food_refs.json`（附通用示例 `food_refs.example.json`，优先级高于内置表并自动纳入快照）。支持在「热量收支 → 常用食品标签」与缺项食材芯片中一键补录、编辑和删除。
- **网页一键同步身体/围度**：新增同源只读接口 `POST /api/body/sync`（15 秒限频、只补近 7 天空缺、冲突保留本地），在页头与「热量收支」提供「同步身体」按钮。
- **总览体验升级**：新增首屏「今日精力/饥饿 3 秒快捷打卡」条（两项填完自动收起）；睡眠结构卡新增近 7 次睡眠均心率相对 14 日中位基线恢复状态微图；「体脂秤历史报告」新增「内脏脂肪」列并支持点击行原地展开 16 项全量体脂秤细项（含推算骨盐率）。
- **零依赖模块化构建与静默启停**：前端源码拆分为 `src/`（`template.html`、`styles.css`、`app-*.js`），由零依赖 `node build_gui.mjs` 拼装为单文件离线 `gui.html` 并校验语法与 ID 唯一性；`启动录入界面.bat` 支持防重与无黑窗后台启动，并配套 `停止录入界面.bat`。

### v1.19.0 · 双设备身体成分、围度与能量恢复优化

总览 → 双设备身体成分 → 录入手表，或在「数据录入 → 手表身体成分与能量」原生摘要卡打开分区弹窗。点选体脂率、骨骼肌等七项指标，切换 30 天 / 90 天 / 全部。左侧常驻双设备最近读数、同日配对差值胶囊与 7 项同日横评矩阵（点击任意行联动右侧趋势图），体脂率差值以百分点表示；右侧折线以实线显示连续读数、淡虚线桥接主表跨日缺测、紫罗兰虚线串联手表低频测点，单日样本自动标出同日垂直差值。

「体型与围度」回归统一雕塑视角与 9 项实测围度高亮，点击任意测点查看来源口径与较上次变化，展开「围度明细与左右对比」查看左右差对称条；需要补录主表项目时点「录入围度」。

「每日能量与恢复」按数据自动收放：近 7 天暂无能量得分时自动隐藏整行卡片，仅在「睡眠结构」标题栏右侧保留轻量 `+ 能量得分` 入口；录入得分后自动展开环形得分、同晨睡眠/心率/精力/前日训练联动与 7 日折线。

历史明细 → 手表成分与能量可筛选和导出。截图转成 JSON 后用 node watch_metrics.mjs --file <文件> 导入，例如 `{"date":"2025-06-10","energy_score":83,"body":{"body_water_kg":42.3}}`。缺测字段省略，能量分独立于睡眠分和 AI 评分。

一个本地优先、零外部依赖的个人健康数据记录与复盘工具。它把体重、体脂、睡眠、活动、饮食与力量训练保存为可审计的 CSV/JSON，并用单文件离线网页展示趋势、热量收支、营养估算和每日复盘。

项目面向希望自己掌握健康数据的人：默认只监听 `127.0.0.1`，不包含遥测，不需要账号，也不会自动把数据上传到云端。

> 本项目用于个人记录与趋势复盘，不提供医疗诊断或治疗建议。身体指标、热量和营养数值均可能存在估算误差。

## 功能

- **47 列健康主表**：每日体重、体脂、身体成分、睡眠、步数、活动、围度与备注；缺失值保留为空，不填 0。
- **全量围度同步**：训记身体记录中的体重、体脂、腰围、胸围写入主表；颈围、臀围、左右臂围/小臂围/腿围/小腿围与肩宽保存在独立 `body_measurements.json`，总览「其他围度」卡片与历史明细可直接查看。体型与围度卡现有 9 个测点（含颈围、臀围、小臂围、小腿围），本地屈臂围、大腿围、肩围未填时用训记同步值回退显示并标注来源，体模轮廓仍按本地固定口径估算。
- **本地单文件界面**：`gui.html` 内联 CSS/JS，使用原生 SVG/Canvas，无 CDN、字体或前端框架依赖。
- **热量收支**：按日估算摄入、消耗与热量差；区分训练日、休息日和步数缺失日。
- **饮食与营养复盘**：蛋白质、碳水、脂肪、膳食纤维与钠的趋势；纤维和钠只统计完整日值。
- **力量训练复盘**：从训练记录中提取正式组，支持动作筛选、重量/次数/RPE 趋势和推拉腿结构。
- **多段睡眠**：同一天可保存主睡、午睡和其他补觉，主表保存汇总，明细保存在独立 JSON。
- **AI 每日评分层**：饮食、训练、恢复、活动四个分项与综合分独立保存；缺失分项不按 0 分处理；评分带规则版本、模型、变化原因与数据指纹，数据变更后提示待重算。
- **洞察与数据体检**：30 天核心记录完整度日历、数据新鲜度、待补录行动、7 天周报对比、训练进步与推拉腿平衡、睡眠规律与恢复关联、餐次营养、围度复测提醒。
- **目标阶段与情境标签**：按日期生效且禁止重叠的目标阶段；每日称重条件、旅行/减载/生病等情境与异常称重排除均重。
- **本地快照与导出**：本地快照、SHA-256 清单、恢复前安全快照；历史明细支持日期/状态/字段筛选并导出当前筛选 CSV。
- **手表训练记录**：按场保存网球等训练截图中的时长、热量、心率区间和备注。
- **档案配置**：身高、参考体重、评估区间、蛋白质目标、热量目标、步数基线和能量模型参数全部来自 `profile.json` 或 `profile.example.json`。
- **本地演示**：附带完全虚构的 `demo-data/`，可离线启动查看完整界面。

## 快速开始

要求 Node.js 20 或更高版本。项目没有 npm 依赖。

### 1. 启动合成演示

Windows 可双击：

```text
启动演示界面.bat
```

或手动运行：

```bash
node scripts/init-demo-data.mjs
node gui_server.mjs --port 4318 --csv .demo-data/health_metrics.csv --profile profile.example.json --today 2025-06-14 --open
```

浏览器打开 `http://127.0.0.1:4318`。`.demo-data/` 是被 `.gitignore` 忽略的本地副本，可以自由修改和重置。

### 2. 开始记录自己的数据

```bash
cp profile.example.json profile.json
# 编辑 profile.json，填入自己的目标与模型参数
node gui_server.mjs --port 4318 --open
```

默认读取项目根目录的 `health_metrics.csv`。首次运行会在保存数据时创建该文件；也可以指定其他位置：

```bash
node gui_server.mjs --port 4318 --csv /path/to/health_metrics.csv --profile profile.json --open
```

`profile.json`、真实健康数据、备份和截图都被 `.gitignore` 排除，不应提交到版本控制。

## 目录结构

```text
gui.html                    单文件离线界面
gui_server.mjs              本机 HTTP 服务（仅 127.0.0.1）
upsert_health.mjs           47 列健康主表校验、锁、备份与原子写入
sync_energy.mjs             训记只读同步与热量收支模型
nutrition.mjs               食材纤维/钠估算与人工覆盖
activity_hourly.mjs         分时活动分布读取
sleep_sessions.mjs          同日多段睡眠与主表汇总
scores.mjs                  每日 AI 评分校验、加权、审计指纹与保存
goals.mjs                   目标阶段、日期不重叠、减载周与乐观锁
day_context.mjs             每日称重条件、情境标签与均重排除
insights.mjs                数据体检、周报、训练进步、睡眠与餐次分析
snapshots.mjs               本地快照、SHA-256 清单与恢复
watch_workouts.mjs          手表训练场次记录
reconcile_xunji_body.mjs    训记身体数据只读核对
profile.mjs                 档案配置加载与校验
profile.example.json        通用示例配置
demo-data/                  合成演示数据（非真实记录）
scripts/check-public.mjs    公共仓库脱敏与文件边界检查
scripts/init-demo-data.mjs  复制演示数据到 .demo-data/
scripts/generate-demo-data.mjs 重新生成合成演示数据
```

## 配置说明

复制 `profile.example.json` 为 `profile.json` 后按需修改。示例值全部为虚构默认值，不代表任何真实用户。

| 字段 | 说明 |
|---|---|
| `body.heightCm` | 体型模型参考身高，100–240 cm |
| `body.referenceMassKg` | 体型模型参考体重，30–250 kg |
| `body.assessmentRangeKg` | 体重曲线上的阶段评估区间 `[下限, 上限]` |
| `nutrition.proteinTargetG` | 每日蛋白质目标，g |
| `nutrition.trainingDayCalories` | 训练日摄入目标区间 `[下限, 上限]`，kcal |
| `nutrition.restDayCalories` | 休息日摄入目标区间 `[下限, 上限]`，kcal |
| `activity.baselineSteps` | 日常步数基线 |
| `activity.sleepTargetMin` | 每日实睡目标，分钟 |
| `energy.maintenanceKcal` | 日常维持热量起点，kcal |
| `energy.averageTrainingKcal` | 已包含在维持热量中的平均训练消耗，kcal |
| `energy.averageTennisKcal` | 已包含在维持热量中的平均网球消耗，kcal |
| `energy.stepsKcalPer1000` | 相对步数基线每 1000 步的估算调整，kcal |
| `energy.fallbackMassKg` | 当日缺体重时用于净运动消耗估算的参考体重 |
| `energy.tennisMet` | 网球净 MET 估算参数 |
| `xunji.*KeyDoc` | 可选的本地密钥文档路径；公共仓库示例为空，建议优先使用环境变量 |

浏览器只接收目标与模型参数，不接收 `xunji` 本地密钥路径。

## 可选集成

### 训记只读接口

`sync_energy.mjs` 和 `reconcile_xunji_body.mjs` 只读调用接口，不会写回云端。凭据可通过环境变量提供：

```bash
XUNJI_DIET_KEY=... XUNJI_TRAIN_KEY=... node sync_energy.mjs 7 0
XUNJI_BODY_KEY=... node reconcile_xunji_body.mjs --start 2025-06-01 --end 2025-06-30
```

也可以把密钥文档路径写入本地 `profile.json` 的 `xunji` 字段。不要把密钥、密钥文档或 API 响应中的个人数据提交到仓库。训记身体接口的腰围类型实际拼写为 `weist`，核对脚本映射到本地 `waist_navel_cm`，仅补空值，冲突保留本地值。其余围度按原始记录分侧写入 `body_measurements.json`：颈围 `neck_cm`、臀围 `hip_cm`、左右臂围 `arm_left_cm`/`arm_right_cm`、左右小臂围 `forearm_left_cm`/`forearm_right_cm`、左右腿围 `thigh_left_cm`/`thigh_right_cm`、左右小腿围 `calf_left_cm`/`calf_right_cm` 与肩宽 `shoulder_width_cm`。训记 `shoulder` 是肩宽，与本地肩围 `shoulder_cm` 分开保存；训记臂围、腿围也不覆盖本地屈臂围 `arm_flexed_cm` 与大腿围 `thigh_cm`。

### 手表训练截图

`watch_workouts.mjs` 可按场保存手表训练记录：

```bash
node watch_workouts.mjs --file workout.json
```

记录格式见 `ARCHITECTURE.md`。截图中的心率区间柱只保存相对等级；设备热量仅作对照，不替代热量收支模型。

### 每日 AI 评分

`gui.html` 只读取本地 `daily_scores.json`，不会在浏览器里调用外部 AI。外部分析任务可以把结构化结果交给：

```bash
node scores.mjs --file score.json
```

综合分由 `scores.mjs` 按固定权重计算，缺失分项会被忽略并重新归一化。评分 JSON 可包含 `rubricVersion`、`model` 与 `deltaReasons`；保存时自动写入覆盖当天主表、收支、营养、睡眠、手表与情境标签的 `evidenceHash`，数据后再被修改时界面显示「待重算」。评分是分析层，不修改健康主表 47 列。

## 洞察、目标阶段与数据体检

「洞察」页提供 30 天数据体检、7 天周报、目标阶段管理、训练进步、睡眠规律、餐次营养、围度提醒、本地快照与评分审计。目标阶段保存到独立 `goals.json`，按日期生效且禁止重叠；未命中时回退 `profile` 默认值。每日情境保存到 `day_context.json`，可把条件不同的称重排除出 7 日均重。

历史明细支持起止日期、记录状态与字段分组筛选，并可导出当前筛选的健康主表列。快照保存在 `snapshots/`，只包含健康主表与运行时数据文件，不包含 `profile.json`、源码、缓存和截图。

API 在同源下新增：`POST /api/goals`、`POST /api/day-context`、`POST /api/backup`、`GET /api/snapshots`、`POST /api/snapshots/restore` 与 `GET /api/export.csv`。`GET /api/data` 增加 `goals`、`dayContext`、`insights` 与 `snapshots`。所有接口只接受本机同源请求。

## 数据与隐私

- 所有真实数据文件默认被 `.gitignore` 排除：`health_metrics.csv`、`energy_balance.csv`、`nutrition.json`、`daily_scores.json`、`sleep_sessions.json`、`watch_workouts.json`、`body_measurements.json`、`activity_hourly.csv`、`profile.json`、`goals.json`、`day_context.json`、`snapshots/` 等。
- 主健康表固定 47 列，日期为主键；缺失值保持为空，不自动填 0 或插值。
- 写入采用临时文件、回读校验、滚动备份和 `.lock` 文件锁。
- 浏览器只访问同源本地服务；服务只监听 `127.0.0.1`。
- 合成演示数据位于 `demo-data/`，每条健康记录带“合成演示数据”标记，不能当作真实健康记录使用。
- 仓库不包含遥测、外部字体、CDN 或前端依赖。

## 测试与发布前检查

```bash
node --test energy.test.mjs nutrition.test.mjs sleep_sessions.test.mjs reconcile_xunji_body.test.mjs scores.test.mjs watch_workouts.test.mjs watch_metrics.test.mjs profile.test.mjs goals.test.mjs day_context.test.mjs insights.test.mjs snapshots.test.mjs
node --check profile.mjs
node --check sync_energy.mjs
node --check reconcile_xunji_body.mjs
node --check gui_server.mjs
node scripts/check-public.mjs
```

`scripts/check-public.mjs` 会检查真实数据文件、私人配置、截图/备份、疑似令牌、本地用户目录路径和演示数据标记。任何一项失败都不得发布。

## 公共仓库与私人数据

本仓库是脱敏后的公共版本，使用独立 Git 历史。个人真实数据、个人档案和本地发布记录不进入公共仓库。维护自己的私人分支时，应保持：

- 私人仓库只在本机提交和打标签，不配置公共远端。
- 公共仓库只接收脱敏源码、通用配置、合成演示数据和开源文档。
- 每次功能更新分别完成私人本地发布与公共 GitHub 发布，公共发布前必须通过全部测试和 `check-public.mjs`。
- 不把私人 Git 历史直接推送到公共仓库。

## 许可证

MIT，详见 [LICENSE](LICENSE)。
