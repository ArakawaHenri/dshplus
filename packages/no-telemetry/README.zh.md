# DSH Plus · 关闭遥测（`@dshplus/no-telemetry`）

[English](./README.md)

面向 **DeepSeek Harness（DSH `>= 0.2.2-rc.5`）** 的遥测停用插件。

- 启用后停用六个官方 DSH 遥测、埋点与诊断上报条目：OTel 传输、会话遥测、桌面产品遥测、桌面埋点分析，以及官方 DeepSeek API 的会话日志和插件清单上报。
- 若希望在冷启动阶段彻底阻止这些条目初始化，可将 [`cold-start.patch.yml`](https://github.com/ArakawaHenri/dshplus/blob/main/packages/no-telemetry/cold-start.patch.yml) 中的条目合并到对应 profile 的 `cordis.patch.yml` 并重启 DSH。
- 不属于这六个条目的宿主行为说明见：[遥测说明](https://github.com/ArakawaHenri/dshplus/blob/main/README.zh.md#遥测)（桌面端自动更新检查、适配器 `User-Agent`、官方 DeepSeek 路由的 `x-deepseek-harness-user-id`，以及登录 DeepSeek 账号后的账号通知请求）。

## 安装

```bash
dsh plugin add @dshplus/no-telemetry
```

通过 CLI 管理 Web profile 时：

```bash
dsh plugin --profile web add @dshplus/no-telemetry
```

完整说明与一键安装合集见：[ArakawaHenri/dshplus](https://github.com/ArakawaHenri/dshplus/blob/main/README.zh.md)
