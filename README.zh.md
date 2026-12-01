# DSH Plus（`@dshplus/bundle`）

[English](./README.md)

面向 **DeepSeek Harness（DSH `>= 0.2.2-rc.5`）** 的扩展合集。

## 包含模块

| 包名 | Cordis 插件行 ID | 功能说明 |
| --- | --- | --- |
| [`@dshplus/bundle`](./packages/bundle) | — | 一键安装以下四个模块，保留内置 HTTP 网页抓取。 |
| [`@dshplus/native-search`](./packages/native-search) | `dshplus-native-search` | 优先使用当前模型自带的联网搜索（Anthropic Messages / OpenAI Responses），并在设置页提供 **DSH Plus** 逐模型开关；不支持或失败时自动回退到 DSH 默认搜索。 |
| [`@dshplus/session-edit`](./packages/session-edit) | `dshplus-session-edit` | 在原会话中就地编辑或重试历史用户消息（保留附件），并支持中断或 `max_tokens` 截断后直接继续生成。 |
| [`@dshplus/session-delete`](./packages/session-delete) | `dshplus-session-delete` | 为已归档会话提供右键菜单中的永久删除操作，附带确认弹窗与写入锁校验。 |
| [`@dshplus/no-telemetry`](./packages/no-telemetry) | `dshplus-no-telemetry` | 关闭 DSH 的全部遥测、桌面端埋点分析及官方 API 附带的会话日志与插件清单上报，不改写配置文件且可随时开关恢复。 |

四个功能均为独立包，各自拥有独立的清单、元信息与按需自带的浏览器 `dsh.client` 产物，可在 DSH 插件管理页中完全独立开关，也支持单独安装。

## 安装

在 DSH 插件管理器中安装 `@dshplus/bundle` 或按需选择单个插件。通过 CLI 管理 Web profile 时，用下面的命令安装合集。

```bash
dsh plugin --profile web add @dshplus/bundle
```

也可以按需单独安装。

```bash
dsh plugin --profile web add @dshplus/native-search
dsh plugin --profile web add @dshplus/session-edit
dsh plugin --profile web add @dshplus/session-delete
dsh plugin --profile web add @dshplus/no-telemetry
```

DSH 的搜索源设为自动时，插件会优先使用原生搜索。如果手动选过 `native-preferring`，请在停用插件前切回自动。

## 本地开发与验证

需要 Node.js `>= 24.9.0`。

```bash
npm install
npm run build        # 构建浏览器客户端产物（native-search、session-edit、session-delete）
npm run check        # 校验语法、产物一致性、workspace 版本同步、exports、多语言与发布工作流
npm test             # 运行全部单元测试、DSH 运行时测试与 Playwright 浏览器测试
npm run test:bundle  # 打包全部 5 个包并在隔离 DSH 0.2.2+ profile 中执行实机冒烟测试
```

如果 `dsh` 不在 `PATH` 中，可通过 `DSH_CLI=/path/to/dsh npm run test:bundle` 指定（macOS 下会自动探测 `/Applications/DeepSeek Harness.app` 内置 CLI）。

## 许可证

[MIT](./LICENSE)
