# AGENTS.md · 公共仓库维护约定

本文件约束在公共仓库中工作的 AI 与开发者。公共仓库只包含脱敏源码、通用配置、合成演示数据和开源文档。

## 开始前

1. 阅读 `README.md`、`ARCHITECTURE.md`、`KNOWN_ISSUES.md`、`CHANGELOG.md` 和本文件。
2. 运行现有测试，确认工作区状态。
3. 如果改动涉及数据字段、热量模型或持久化，先阅读对应模块和测试。

## 硬性边界

- **不提交真实数据**：`health_metrics.csv`、`energy_balance.csv`、`nutrition.json`、`daily_scores.json`、`sleep_sessions.json`、`watch_workouts.json`、`activity_hourly.csv`、`profile.json`、`goals.json`、`day_context.json`、备份、快照、截图和导出不得进入公共仓库。
- **不提交密钥**：API Key、Bearer 令牌、Cookie、`.env`、本地密钥文档路径都不得提交。凭据只通过环境变量或本地被忽略的 `profile.json` 提供。
- **不把私人历史推到公共仓库**：公共仓库必须保持独立、干净的 Git 历史。
- **主表固定 47 列**：不新增主表字段；派生信息写入独立 JSON/CSV。
- **缺失值不填 0**：不插值、不用 0 表示缺测。
- **界面单文件离线**：`gui.html` 保持 CSS/JS 内联，使用原生 SVG/Canvas；不得引入 CDN、外部字体、前端框架或外部动画库。
- **训记只读**：任何同步脚本只读接口，禁止向云端写回。
- **浏览器只访问同源本地服务**：不得在浏览器中直接调用外部 AI 或第三方接口。
- **不输出密钥**：日志、错误信息和测试输出不得回显密钥。

## 测试

```bash
node --test energy.test.mjs nutrition.test.mjs sleep_sessions.test.mjs reconcile_xunji_body.test.mjs scores.test.mjs watch_workouts.test.mjs watch_metrics.test.mjs profile.test.mjs goals.test.mjs day_context.test.mjs insights.test.mjs snapshots.test.mjs
node --check profile.mjs
node --check sync_energy.mjs
node --check reconcile_xunji_body.mjs
node --check gui_server.mjs
node scripts/check-public.mjs
```

新增模块或测试时同步更新 README、ARCHITECTURE、KNOWN_ISSUES 和 CHANGELOG。

## 版本与发布

- 应用版本由 `sync_energy.mjs` 的 `APP_VERSION` 提供；修复升补丁，兼容新增升次版本，破坏兼容升主版本。
- 公共仓库提交前必须通过全部测试和 `scripts/check-public.mjs`。
- 发布前检查 `git diff --cached --check`，确认没有真实数据、截图、备份、密钥或私人路径。
- 公共仓库的标签与发布只针对脱敏版本；私人数据继续留在本地。
- 如果同步来自私人仓库的通用代码改动，只复制允许公开的源码与通用测试，不复制私人文档、真实数据或配置。

## 公共与私人双轨

私人版本与公共版本分别发布：

1. 私人版本：在本地仓库更新、测试、提交并打本地版本标签；不配置公共远端，不推送私人数据。
2. 公共版本：移植通用代码、更新通用示例配置和合成演示数据、重写脱敏文档、运行测试与脱敏检查，再提交并推送 GitHub。
3. 每次更新都要检查公共版是否意外带入了私人参数、日期、路径、截图或数据文件。

### v1.18.0 · 手表身体成分与能量得分

手表指标统一使用 watch_metrics.mjs 与独立 watch_metrics.json。分别校验截图日期、体水分 kg、能量得分与等级。只写截图有值的字段，禁止按部位拆分全身指标或用手表填主表。发布前运行 watch_metrics.test.mjs，公开样例仅使用合成记录。
