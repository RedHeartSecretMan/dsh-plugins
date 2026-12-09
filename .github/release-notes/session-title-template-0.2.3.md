# session-title-template v0.2.3 — role probe budget ladder and forceRoleless mode

## English

### Summary

Session-title-template 0.2.3 makes the instruction-role probe usable on reasoning routes and adds an explicit `forceRoleless` delivery mode for endpoints that drop the system/developer role.

### Changes

- **Probe budget ladder.** The role probe now starts at 512 output tokens. Only when the finish reason proves the budget was exhausted (`max-tokens`) does it escalate to 1024 and then 2048, so reasoning models can no longer hide a dropped instruction role behind `unknown`. Transport failures, cancellation and exhausted budgets remain inconclusive.
- **Explicit `forceRoleless` switch.** Disabled by default. When enabled, every title request folds the system prompt into the user message and omits `system`, bypassing the DSH system/developer role entirely. The role probe is not started in this mode, and the request is recorded as a bounded `title-call-roleless` diagnostic rather than a `session/title-llm-request` event (whose user message must continue to represent `messageSeqs` byte-for-byte).
- **No automatic recovery.** As before, `fallbackRoute` and `retryAttempts` still handle failed calls and unusable replies. With `forceRoleless` off, the plugin does not silently retry a malformed reply in roleless mode; the probe remains observation-only and never switches routes.
- **Settings and YAML.** `forceRoleless` is available in the naming-settings Behavior tab and the plugin YAML config, defaults to `false`, and is validated as a boolean.
- **Docs and tests.** README (English/Chinese), VALIDATION, and CHANGELOG are updated. Tests cover the probe ladder, explicit roleless delivery, probe suppression, and the normal fallback path.

### Install and upgrade

```bash
dsh plugin --profile <profile> add https://github.com/RedHeartSecretMan/dsh-plugins/releases/download/session-title-template-v0.2.3/session-title-template-0.2.3.tgz
```

Upgrading from 0.2.2 keeps stored titles unchanged. The default behavior is unchanged; `forceRoleless` is opt-in. No provider configuration is modified, and the Host/Client halves reload on restart.

### Verification

409 unit tests and 36 Client checks; `npm run check`, `npm run verify:runtime`, repository link and version checks pass. The installed-Harness contract ran on DSH `0.2.3-alpha.2` with the LLM and durability listener as fixtures.

## 简体中文

### 摘要

Session-title-template 0.2.3 让指令角色探针在推理模型上可用，并新增显式的 `forceRoleless` 投递模式，用于端点丢弃 system/developer 角色的场景。

### 变更

- **探针预算阶梯**：角色探针从 512 个输出词元开始；只有 `max-tokens` 证明预算耗尽时，才升级到 1024、2048。推理模型不再把丢弃的指令角色藏在 `unknown` 里。传输失败、取消和预算耗尽仍保持未判定。
- **显式 `forceRoleless` 开关**：默认关闭。开启后所有标题请求把系统提示词拼入 user 消息并省略 `system`，完全绕过 DSH 的 system/developer 角色；该模式不启动角色探针，只写有界的 `title-call-roleless` 诊断，不写 `session/title-llm-request` 事件（该事件的 user 消息必须继续逐字节对应 `messageSeqs`）。
- **不自动恢复**：仍由 `fallbackRoute` 与 `retryAttempts` 处理调用失败和不可用回复。关闭 `forceRoleless` 时，插件不会静默改用 roleless 重试格式失败；探针保持只读，不会切换路由。
- **设置与 YAML**：命名设置的行为页与插件 YAML 均提供 `forceRoleless`，默认 `false`，仅接受布尔值。
- **文档与测试**：README（中英）、VALIDATION、CHANGELOG 已同步；测试覆盖探针预算阶梯、显式 roleless 投递、探针跳过与普通 fallback 路径。

### 安装与升级

```bash
dsh plugin --profile <profile> add https://github.com/RedHeartSecretMan/dsh-plugins/releases/download/session-title-template-v0.2.3/session-title-template-0.2.3.tgz
```

从 0.2.2 升级不会改动已保存的标题。默认行为不变，`forceRoleless` 为可选项；不会修改 provider 配置，Host 与 Client 半边在重启后重新加载。

### 验证

409 项单元测试、36 项 Client 检查；`npm run check`、`npm run verify:runtime`、仓库链接与版本检查均通过。安装版 Harness 契约在 DSH `0.2.3-alpha.2` 上运行，模型与持久化使用测试桩。

**Full Changelog**: https://github.com/RedHeartSecretMan/dsh-plugins/compare/session-title-template-v0.2.2...session-title-template-v0.2.3
