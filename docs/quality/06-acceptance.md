# 验收记录

## 结论

本机演示验收通过。17 个页面在桌面和移动视口均可访问、可读、无明显遮挡、无上游品牌暴露、无 React 水合错误。

## 环境

- 时间：2026-12-01 02:10 Asia/Shanghai
- 入口：`http://localhost:4180`
- 上游：Langfuse OSS 4.79.0
- 账号：`demo@zhiwei.local`
- Compose 项目：`zhiwei`

## 通过

- 13 个核心页面全部通过。
- 4 个二级视图全部通过。
- 34 张截图均已落盘。
- 总览模型费用为 `$0.10`，不再是 `$0.00`。
- 多轮会话页至少 4 行。
- 调用链路筛选实测从 50 行变为 4 行，二次点击恢复 50 行。
- 评估器模板进入 `/evals/templates/new` 并完成名称与 Prompt 预填。
- SDK 卡可切换 TypeScript、复制代码，进入成员页后卸载。
- 页面不包含旧演示名、`probe-ds`、`probe-prompt` 或替换字符。
- 浏览器 console、page error 与 `/brand/*` 状态均为零错误。

## 证据

- `docs/quality/evidence/v2/`
- `tests/e2e/ui-shell.spec.ts`
- `docs/quality/00-project-state.md` 验证记录

## 验收边界

本验收适用于本机作品集演示。它不代表公网部署、生产容量或多用户权限验收。
