# DSH Plus · Session Delete (`@dshplus/session-delete`)

[中文](./README.zh.md)

Permanent deletion for archived sessions in **DeepSeek Harness (DSH `>= 0.2.2-rc.5`)**.

- Adds a **Delete permanently…** action with a confirmation dialog to the context menu of archived sessions.
- Verifies archive status, idle state, activity hooks, and write lock before deleting session logs and projection cache entries.
- Keeps workspace files and attachments untouched.

## Install

```bash
dsh plugin add @dshplus/session-delete
```

For a CLI-managed Web profile:

```bash
dsh plugin --profile web add @dshplus/session-delete
```

Full documentation and bundle installation: [ArakawaHenri/dshplus](https://github.com/ArakawaHenri/dshplus#readme)
