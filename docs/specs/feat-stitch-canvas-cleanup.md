# 专项 Spec：Stitch 画布 73 屏盘点收口（19 屏归位 + 54 屏软隐藏）

- **目标项目**：Stitch `projects/1016090618862587923`（`02-个人作品｜tree_eval 国产化AI评测工作台`），冻结设计系统 `assets/37aa066512374808890d99e6d0b83b13`（`Tree Eval Precision Workbench`）
- **协作与安全基准**：严格遵守 `AGENTS.md` 第 `1.1` 节无状态协作门禁与 `docs/quality/stitch-maintenance-runbook.md`（通过 `gh variable get STITCH_MCP_URL -R "$TARGET_REPO"` 纯内存加载端点，严禁回显或落盘 URL / Token）
- **允许改动范围（白名单）**：
  - 云端 Stitch：仅调用 `get_project`、`list_screens`、`get_screen`、`download_file` 与 **`update_project`（仅更新画布 `screenInstances` 挂载、坐标、`label` 与 `hidden` 状态）**；**严禁调用** `delete_project`、`edit_screens`、`generate_screen_from_text` 或删除任何底层画面资源
  - 本地仓库：`docs/design/stitch/manifest.json`、`docs/design/stitch/INDEX.md`、`docs/design/stitch/screens/{01b-login-normal,13b-traces-filter-list,13c-traces-score-rationale}.png`、`docs/design/stitch/html/{01b-login-normal,13b-traces-filter-list,13c-traces-score-rationale}.html`、`docs/quality/00-project-state.md`

---

## 1. 背景与源码级盘点结论

经全量 73 份 HTML 源码级核查，主项目当前画布存在 72 张可见画面 + 1 张从画布脱落的封版定稿：
1. **`01-login` 真定稿脱落**：`manifest.json` 记录的 `93232534090c479b9d21efde11852090`（400px 单卡密码报错校验态）云端资源完好，仅从画布 `screenInstances` 脱落；画布上的 `e1c82882c2a84903b6807b3785d5d2ec` 为带右侧安全卡与底部延迟条的 760px 双栏旧稿。
2. **新确认 3 张真独立交互态（A 类补充稿）**：除 16 张封版主稿外，云端另有 3 张具备独立交互价值的画面，应予保留并补入仓库台账。
3. **54 张实锤同态重试废稿（B 类淘汰稿）**：其余 54 张均处于与定稿相同的 Tab / 抽屉闭合状态（含 17 字节空稿 `cfa580800a4c4bfd84b52bc3fef2627c`），应统一设 `hidden: true` 软隐藏。

---

## 2. 云端画布 `update_project` 收口契约

1. **完整保留设计系统卡片实例**：原样保留 `Tree Eval Precision Workbench`（`assets/37aa066512374808890d99e6d0b83b13`）画布实例处于顶部可见态（如 `(0, -900)` 或既有不重叠坐标，`hidden: false`）。
2. **19 张可见有效画面白名单与网格排布（`hidden: false`）**：
   - 按 `4 列` 规整网格排布（建议列间距 `1600px`、行间距 `1600px`，保留各画面原始宽高，避免长屏如 `05-experiments-compare` 纵向重叠）：
   - **第 1–4 行（16 张 Wave 1–4 封版主稿，含重新挂载回 `screenInstances` 的 `01-login`）**：
     - `01` `93232534090c479b9d21efde11852090` -> `label`: `"01 登录工作台（报错校验态）"`
     - `02` `21a134575b7f4a9795794ec496412a69` -> `label`: `"02 组织与项目空间"`
     - `03` `e538aafeb2e74a19872e6259683c6a08` -> `label`: `"03 数据集管理空态"`
     - `04` `5d531a2596144c32b82f4fda02d7fa4c` -> `label`: `"04 数据集详情与样本抽检"`
     - `05` `db3aa77a3b6e41a49be664fb5edcd8f9` -> `label`: `"05 评测实验与多版本对比"`
     - `06` `4347c0ac979f477baf33e799e9c56802` -> `label`: `"06 自动评估器"`
     - `07` `87fecb4d5f7d4812955366e61decc1b9` -> `label`: `"07 自动评估器配置抽屉"`
     - `08` `320e38c1a0ae4d12b529ed356a9fc8ab` -> `label`: `"08 人工标注工作台"`
     - `09` `1424b83914ad47d19cd41ea1bc24ef1a` -> `label`: `"09 提示词管理"`
     - `10` `b05db3578a8d43f181236b48da8b1601` -> `label`: `"10 提示词版本 Diff"`
     - `11` `14d350c3a78e4070847c4d887bf84a3b` -> `label`: `"11 在线调试"`
     - `12` `ed64ecd83dd24224ba15bcbc327c77a0` -> `label`: `"12 总览看板"`
     - `13` `77abf66a5be24b9588f76eac7fc2589d` -> `label`: `"13 调用链路与抽屉（输入 Tab）"`
     - `14a` `1ec42a76f7a6487da6ff7fc253d99734` -> `label`: `"14a 多轮会话回放"`
     - `14b` `22e15fd88e424eb2a5da034b33891294` -> `label`: `"14b 评分记录"`
     - `15` `3dff7281598244bf8c0d6e2f1a003af4` -> `label`: `"15 项目设置与密钥管理"`
   - **第 5 行（3 张 A 类独立交互补充稿，`hidden: false`）**：
     - `01b` `b8e73ba6664949da875d70eaa2c4a5af` -> `label`: `"01b 登录工作台（正常初始态）"`
     - `13b` `5d1fffa64e3445f286df2c9cd73fa157` -> `label`: `"13b 调用链路（纯列表与筛选树展开态）"`
     - `13c` `db300d685bc14522b4c3875d4eaa7a3a` -> `label`: `"13c 调用链路抽屉（评测分理由 Tab）"`
   - **第 6 行以下空白区**：预留给后续 **Plan 1.5（`/workbench/*`）** 新增交互稿。
3. **54 张同态废稿软隐藏（`hidden: true`）**：
   - 先调用 `get_project` 读取完整原始 `screenInstances` 结构并备份至内存变量（核对 `tools/list` 中 `update_project` 的精确 schema 字段名）；
   - 对不属于上述 19 个 `screenId` 且非设计系统资产的其余 **54 个画面实例**，保留其实例记录并将 `hidden` 设为 `true`（严禁丢失字段导致实例被误清空）。

---

## 3. 本地资产补齐与验收门禁

1. **导出 3 张补充独立交互稿**：通过 MCP `download_file` 导出 `01b-login-normal`、`13b-traces-filter-list`、`13c-traces-score-rationale` 的 PNG 与 HTML 至 `docs/design/stitch/{screens,html}/`，更新 `manifest.json`（由 16 屏扩充至 19 屏）与 `INDEX.md`。
2. **HTML 静态去痕清零门禁**：运行 `! grep -rnEi 'langfuse|youtube|cal\.com|github\.com/langfuse|Configure Tracing|v4\.79\.0|pk-lf-|sk-lf-' docs/design/stitch/html/` 确认命中数为 `0`（若补充稿 HTML 含 `<title>Authentication</title>` 等英文标题，可在落盘 HTML 中同步规范为中文标题以保持静态门禁一致，不动云端源画面）。
3. **云端回读核验与推送**：调用只读 `get_project` 复核画布实例中 `hidden != true` 的画面数精确等于 `19`（含 `93232534090c479b9d21efde11852090`），设计系统实例完好；脱敏扫描暂存区零明文凭据后提交推送 `origin/main`。
