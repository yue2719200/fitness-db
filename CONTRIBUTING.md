# Contributing

欢迎提交改进。

## 开发流程

1. 从最新 `main` 创建分支。
2. 保持 `gui.html` 单文件、离线、零外部依赖。
3. 修改数据或计算逻辑时同步更新测试、README、ARCHITECTURE、KNOWN_ISSUES 和 CHANGELOG。
4. 不要提交真实健康数据、个人档案、截图、备份、密钥或 `.env`。
5. 提交前运行：

```bash
node --test energy.test.mjs nutrition.test.mjs sleep_sessions.test.mjs reconcile_xunji_body.test.mjs scores.test.mjs watch_workouts.test.mjs profile.test.mjs
node --check profile.mjs
node --check sync_energy.mjs
node --check reconcile_xunji_body.mjs
node --check gui_server.mjs
node scripts/check-public.mjs
```

6. 确认 `git diff --cached --check` 无输出，并检查暂存文件列表。

## 数据示例

如需新增演示数据，优先扩展 `scripts/generate-demo-data.mjs` 并重新生成 `demo-data/`。演示数据必须明确标记为合成，不得复制真实用户记录。
