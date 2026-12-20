# Security Policy

## 数据边界

本项目是本地优先工具。真实健康数据、个人档案、截图、备份和 API 凭据应只保存在本机，并被 `.gitignore` 排除。

- 不要通过 Issue、Pull Request、讨论区或日志提交真实健康记录、API Key、Cookie 或本地密钥文档。
- 不要将本地服务暴露到公网或不可信局域网。
- 如果怀疑密钥泄露，立即在对应服务撤销并重新生成，不要只在仓库中删除字符串。

## 报告问题

发现安全问题时，请使用 GitHub 仓库的私密漏洞报告功能（若已启用）或只发送不含敏感数据的最小复现。不要在公开 Issue 中粘贴真实数据或令牌。

## 发布前检查

```bash
node --test energy.test.mjs nutrition.test.mjs sleep_sessions.test.mjs reconcile_xunji_body.test.mjs scores.test.mjs watch_workouts.test.mjs profile.test.mjs
node scripts/check-public.mjs
```

`check-public.mjs` 会拦截常见的私人配置、真实数据文件、截图、备份、本地用户目录路径和疑似令牌模式。它不能替代人工审阅，提交前仍需检查差异。
