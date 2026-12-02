# DSH Plus · 原生搜索（`@dshplus/native-search`）

[English](./README.md)

面向 **DeepSeek Harness（DSH `>= 0.2.2-rc.5`）** 的模型原生联网搜索插件。

- 优先调用当前模型路由自带的服务端联网搜索（支持 **Anthropic Messages** 与 **OpenAI Responses**）。
- 在设置页“Agent 预设”下新增 **DSH Plus** 页面，支持按模型开关原生搜索并实时保存配置，无需重载插件。
- 当路由/模型不支持、手动关闭或原生搜索调用失败时，自动回退到 DSH 默认搜索。

## 安装

```bash
dsh plugin add @dshplus/native-search
```

通过 CLI 管理 Web profile 时：

```bash
dsh plugin --profile web add @dshplus/native-search
```

完整说明与一键安装合集见：[ArakawaHenri/dshplus](https://github.com/ArakawaHenri/dshplus/blob/main/README.zh.md)
