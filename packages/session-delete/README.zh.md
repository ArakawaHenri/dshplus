# DSH Plus · 永久删除（`@dshplus/session-delete`）

[English](./README.md)

面向 **DeepSeek Harness（DSH `>= 0.2.2-rc.5`）** 的已归档会话永久删除插件。

- 在已归档会话的右键菜单中增加“永久删除…”入口及二次确认弹窗。
- 删除前校验归档状态、运行态/活动状态及原生写锁，再清理会话日志、投影缓存与工作区记录。
- 仅删除会话记录本身，工作区文件与附件保持不变。

## 安装

```bash
dsh plugin add @dshplus/session-delete
```

通过 CLI 管理 Web profile 时：

```bash
dsh plugin --profile web add @dshplus/session-delete
```

完整说明与一键安装合集见：[ArakawaHenri/dshplus](https://github.com/ArakawaHenri/dshplus/blob/main/README.zh.md)
