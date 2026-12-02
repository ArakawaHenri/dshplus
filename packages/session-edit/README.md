# DSH Plus · Session Edit (`@dshplus/session-edit`)

[中文](./README.zh.md)

In-place history editing, retry, and continuation for **DeepSeek Harness (DSH `>= 0.2.2-rc.5`)**.

- Edit or retry historical user messages directly inside the same session while keeping image and file attachments.
- Continue turns directly after manual stop or `max_tokens` truncation without adding extra user messages.
- Validates session ownership, archive state, format version, and write locks before atomic history replacement.

## Install

```bash
dsh plugin add @dshplus/session-edit
```

For a CLI-managed Web profile:

```bash
dsh plugin --profile web add @dshplus/session-edit
```

Full documentation and bundle installation: [ArakawaHenri/dshplus](https://github.com/ArakawaHenri/dshplus#readme)
