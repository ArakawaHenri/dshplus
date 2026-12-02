# DSH Plus · Native Search (`@dshplus/native-search`)

[中文](./README.zh.md)

Model-native web search provider for **DeepSeek Harness (DSH `>= 0.2.2-rc.5`)**.

- Prefers the active model route's built-in web search on **Anthropic Messages** and **OpenAI Responses** endpoints.
- Adds a **DSH Plus** section in Settings (under **Agent Presets**) with per-model native search switches persisted cleanly without reloading plugins.
- Automatically falls back to DSH's ordinary search provider when a route or model is unsupported, disabled, or fails.

## Install

```bash
dsh plugin add @dshplus/native-search
```

For a CLI-managed Web profile:

```bash
dsh plugin --profile web add @dshplus/native-search
```

Full documentation and bundle installation: [ArakawaHenri/dshplus](https://github.com/ArakawaHenri/dshplus#readme)
