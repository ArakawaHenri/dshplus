# DSH Plus · Disable Telemetry (`@dshplus/no-telemetry`)

[中文](./README.zh.md)

Runtime telemetry opt-out for **DeepSeek Harness (DSH `>= 0.2.2-rc.5`)**.

- Pauses six official DSH telemetry, analytics, and DeepSeek API diagnostic upload rows once active: OTel transport, session telemetry, desktop product telemetry, desktop product analytics, DeepSeek session-log upload, and DeepSeek plugin-package inventory upload.
- For a cold-start opt-out before any provider initializes, append [`cold-start.patch.yml`](https://github.com/ArakawaHenri/dshplus/blob/main/packages/no-telemetry/cold-start.patch.yml) entries to your profile's `cordis.patch.yml` and restart DSH.
- See the [telemetry boundary notes](https://github.com/ArakawaHenri/dshplus#telemetry) for host behaviors outside those six plugin rows (desktop Electron update checks, model adapter `User-Agent`, `x-deepseek-harness-user-id` on official DeepSeek routes, and signed-in DeepSeek account notification requests).

## Install

```bash
dsh plugin add @dshplus/no-telemetry
```

For a CLI-managed Web profile:

```bash
dsh plugin --profile web add @dshplus/no-telemetry
```

Full documentation and bundle installation: [ArakawaHenri/dshplus](https://github.com/ArakawaHenri/dshplus#readme)
