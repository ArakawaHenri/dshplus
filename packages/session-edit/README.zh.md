# DSH Plus · 会话编辑（`@dshplus/session-edit`）

[English](./README.md)

面向 **DeepSeek Harness（DSH `>= 0.2.2-rc.5`）** 的原位会话编辑与断点继续插件。

- 支持在当前会话中就地编辑或重试历史用户消息，并保留图片与文件附件。
- 支持在手动停止或 `max_tokens` 截断后直接继续生成，无需额外发送一条用户消息。
- 写入前校验会话归属、归档状态、日志格式版本及原生写锁，原子替换历史记录。

## 安装

```bash
dsh plugin add @dshplus/session-edit
```

通过 CLI 管理 Web profile 时：

```bash
dsh plugin --profile web add @dshplus/session-edit
```

完整说明与一键安装合集见：[ArakawaHenri/dshplus](https://github.com/ArakawaHenri/dshplus/blob/main/README.zh.md)
