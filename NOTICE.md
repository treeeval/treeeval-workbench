# Open-Source Compliance & Attribution Notice / 开源合规与归属声明

## English

**TreeEval Workbench (`treeeval/treeeval-workbench`)** is released under the [MIT License](LICENSE).

1. **Zero-Fork Sidecar Architecture on Upstream OSS Container Images**:
   - This repository implements an independent reverse-proxy gateway (`apps/gateway/`), localization dictionary, and Agent Evaluation & Release-Gate Workbench (`/workbench/*`) running alongside the **unmodified official `langfuse/langfuse:4.79.0` and `langfuse/langfuse-worker:4.79.0` open-source container images** ([Langfuse](https://github.com/langfuse/langfuse), licensed under the MIT License).
   - This repository does **not** fork, vendor, or modify upstream Langfuse source code, database schemas, or container binaries.
2. **Strict Exclusion of `/ee` Commercial Code**:
   - Zero files, modules, or assets from any upstream `/ee` (Enterprise / Commercial) directory or proprietary license tier are included, referenced, or required by this repository.
3. **Localization Terminology**:
   - The UI localization dictionary (`apps/gateway/public/i18n/dictionary.json`) adapts general observability and evaluation terminology for Chinese engineering teams while preserving user trace payloads, prompts, and code blocks untouched.

---

## 简体中文

**TreeEval Workbench（`treeeval/treeeval-workbench`）** 基于 [MIT 许可证](LICENSE) 开源发布。

1. **基于未修改官方 OSS 容器镜像的零侵入 Sidecar 架构**：
   - 本仓库实现的反向代理网关（`apps/gateway/`）、界面汉化词典及 Agent 评测与发版门禁工作台（`/workbench/*`），作为独立 Sidecar 服务运行在**未经任何修改的官方 `langfuse/langfuse:4.79.0` 与 `langfuse/langfuse-worker:4.79.0` 开源容器镜像**（[Langfuse](https://github.com/langfuse/langfuse)，遵循 MIT 许可证）之上。
   - 本仓库**不拷贝、不衍生修改**上游源码、数据库表结构或容器镜像产物。
2. **严格不含任何 `/ee` 商业专有代码**：
   - 本仓库不包含、不引用、亦不依赖上游任何 `/ee`（Enterprise 商业授权目录）下的代码、模块或专有特性。
3. **界面汉化与术语说明**：
   - 网关界面词典（`apps/gateway/public/i18n/dictionary.json`）面向中文大模型与 Agent 研发团队整理通用观测与评测术语，且严格保持业务调用链输入输出、提示词正文及代码片段原样零篡改。
