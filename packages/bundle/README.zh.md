# DSH Plus（`@dshplus/bundle`）

面向 DeepSeek Harness 的扩展合集：

- **DSH Plus · 原生搜索**（`@dshplus/native-search`）：优先使用当前模型自带的联网搜索（Anthropic Messages / OpenAI Responses），并在设置页提供 **DSH Plus** 逐模型开关；不支持或失败时自动回退到 DSH 默认搜索。
- **DSH Plus · 会话编辑**（`@dshplus/session-edit`）：在原会话中就地编辑或重试历史用户消息（保留附件），并支持中断或 `max_tokens` 截断后直接继续生成。
- **DSH Plus · 永久删除**（`@dshplus/session-delete`）：为已归档会话提供右键菜单中的删除操作。
- **DSH Plus · 关闭遥测**（`@dshplus/no-telemetry`）：在运行中停用内置遥测、埋点分析和官方 API 的上报。需要在启动前禁用这些条目时，使用[启动配置补丁](https://github.com/ArakawaHenri/dshplus/blob/main/README.zh.md#遥测)。
