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
| [`@dshplus/no-telemetry`](./packages/no-telemetry) | `dshplus-no-telemetry` | 在运行中停用内置遥测、桌面端埋点分析和官方 API 的会话日志及插件清单上报。 |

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

每个 profile 可选择安装合集或单独安装所需插件。切换时，在插件管理器移除旧的合集或单包声明。两种安装方式使用相同的插件行 ID，可以保留仍需使用的行配置。旧版自带的 `@dshplus/fake-ip` 已移除，现版合集使用 DSH 内置 HTTP 抓取。切换到内置抓取时，请移除旧的 `fake-ip` 抓取源选择。

DSH 的搜索源设为自动时，插件会优先使用原生搜索。如果手动选过 `native-preferring`，请在停用插件前切回自动或另一可用搜索源。

## 遥测

**关闭遥测**插件在自身启动后停用所支持的 DSH 遥测条目（OTel 传输、会话遥测、桌面产品遥测、桌面埋点分析，以及官方 DeepSeek API 请求附带的会话日志与插件清单）。已经启动的条目在停用时可能发送排队的数据。要在冷启动时阻止这些条目初始化，将[启动配置补丁](./packages/no-telemetry/cold-start.patch.yml)中的条目合并到 profile 的 `cordis.patch.yml` 顶层列表，然后重启 DSH。补丁按 ID 和包名匹配六个官方条目。移除这些补丁条目并重启，即可恢复该 profile 原有行为。

以下行为不属于这六个遥测条目、且无法由 DSH 插件无侵入关闭：桌面端 Electron 主进程的自动更新检查（`download.deepseek.com`）、所有模型适配器固定的静态 `User-Agent` 标识，以及使用官方 DeepSeek 适配器发请求时附带的 `x-deepseek-harness-user-id`（仅在调用官方 DeepSeek 路由时发送）；若登录了 DeepSeek 账号，账号通知轮询与通知交互事件同样由账号体系独立负责。

## 本地开发与验证

需要 Node.js `>= 24.9.0`。

```bash
npm install
npm run build        # 构建浏览器客户端产物（native-search、session-edit、session-delete）
npm run check        # 校验语法、产物一致性、workspace 版本同步、exports、多语言与发布工作流
npm test             # 运行全部单元测试、DSH 运行时测试与 Playwright 浏览器测试
npm run test:bundle  # 在隔离 DSH profile 中安装打包产物，验证真实 Web 界面交互
```

合集冒烟测试使用 Playwright Chromium（`npx playwright install chromium`）。也可以用 `DSH_SMOKE_BROWSER` 指定已有的 Chromium 可执行文件。如果 `dsh` 不在 `PATH` 中，可通过 `DSH_CLI` 指定其路径。macOS 下会自动探测 `/Applications/DeepSeek Harness.app`。

## 许可证

[MIT](./LICENSE)
