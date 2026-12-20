# Fitness DB · 本地健康日志

一个本地优先、零外部依赖的个人健康数据记录与复盘工具。它把体重、体脂、睡眠、活动、饮食与力量训练保存为可审计的 CSV/JSON，并用单文件离线网页展示趋势、热量收支、营养估算和每日复盘。

项目面向希望自己掌握健康数据的人：默认只监听 `127.0.0.1`，不包含遥测，不需要账号，也不会自动把数据上传到云端。

> 本项目用于个人记录与趋势复盘，不提供医疗诊断或治疗建议。身体指标、热量和营养数值均可能存在估算误差。

## 功能

- **47 列健康主表**：每日体重、体脂、身体成分、睡眠、步数、活动、围度与备注；缺失值保留为空，不填 0。
- **本地单文件界面**：`gui.html` 内联 CSS/JS，使用原生 SVG/Canvas，无 CDN、字体或前端框架依赖。
- **热量收支**：按日估算摄入、消耗与热量差；区分训练日、休息日和步数缺失日。
- **饮食与营养复盘**：蛋白质、碳水、脂肪、膳食纤维与钠的趋势；纤维和钠只统计完整日值。
- **力量训练复盘**：从训练记录中提取正式组，支持动作筛选、重量/次数/RPE 趋势和推拉腿结构。
- **多段睡眠**：同一天可保存主睡、午睡和其他补觉，主表保存汇总，明细保存在独立 JSON。
- **AI 每日评分层**：饮食、训练、恢复、活动四个分项与综合分独立保存；缺失分项不按 0 分处理。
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
scores.mjs                  每日 AI 评分校验、加权与保存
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

也可以把密钥文档路径写入本地 `profile.json` 的 `xunji` 字段。不要把密钥、密钥文档或 API 响应中的个人数据提交到仓库。训记身体接口的腰围类型实际拼写为 `weist`，核对脚本映射到本地 `waist_navel_cm`，仅补空值，冲突保留本地值。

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

综合分由 `scores.mjs` 按固定权重计算，缺失分项会被忽略并重新归一化。评分是分析层，不修改健康主表 47 列。

## 数据与隐私

- 所有真实数据文件默认被 `.gitignore` 排除：`health_metrics.csv`、`energy_balance.csv`、`nutrition.json`、`daily_scores.json`、`sleep_sessions.json`、`watch_workouts.json`、`activity_hourly.csv`、`profile.json` 等。
- 主健康表固定 47 列，日期为主键；缺失值保持为空，不自动填 0 或插值。
- 写入采用临时文件、回读校验、滚动备份和 `.lock` 文件锁。
- 浏览器只访问同源本地服务；服务只监听 `127.0.0.1`。
- 合成演示数据位于 `demo-data/`，每条健康记录带“合成演示数据”标记，不能当作真实健康记录使用。
- 仓库不包含遥测、外部字体、CDN 或前端依赖。

## 测试与发布前检查

```bash
node --test energy.test.mjs nutrition.test.mjs sleep_sessions.test.mjs reconcile_xunji_body.test.mjs scores.test.mjs watch_workouts.test.mjs profile.test.mjs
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
