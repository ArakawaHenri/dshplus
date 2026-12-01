# DSH Plus (`@dshplus/bundle`)

[中文](./README.zh.md)

An extension bundle for **DeepSeek Harness (DSH `>= 0.2.2-rc.5`)**.

## Packages

| Package | Cordis Row ID | Description |
| --- | --- | --- |
| [`@dshplus/bundle`](./packages/bundle) | — | Installs all four modules and keeps built-in HTTP fetch. |
| [`@dshplus/native-search`](./packages/native-search) | `dshplus-native-search` | Prefers the current model's native web search on Anthropic Messages and OpenAI Responses routes, with per-model toggles on the **DSH Plus** settings page and ordinary search as a fallback. |
| [`@dshplus/session-edit`](./packages/session-edit) | `dshplus-session-edit` | Edit or retry historical user messages in place (preserving attachments) and continue stopped or `max_tokens`-truncated conversations. |
| [`@dshplus/session-delete`](./packages/session-delete) | `dshplus-session-delete` | Adds **Delete permanently** to the context menu for archived sessions with confirmation and write-lock checks. |
| [`@dshplus/no-telemetry`](./packages/no-telemetry) | `dshplus-no-telemetry` | Disables all DSH telemetry, desktop product analytics, and DeepSeek API session-log / plugin-inventory uploads reversibly without modifying profile config. |

Each feature package owns its own manifest, metadata, and optional browser bundle (`dsh.client`), so every row can be toggled independently in DSH's Plugin Manager or installed standalone.

## Install

In the DSH Plugin Manager, install `@dshplus/bundle` or the individual packages you want. For a CLI-managed Web profile, install the bundle with the following command.

```bash
dsh plugin --profile web add @dshplus/bundle
```

You can also install individual modules.

```bash
dsh plugin --profile web add @dshplus/native-search
dsh plugin --profile web add @dshplus/session-edit
dsh plugin --profile web add @dshplus/session-delete
dsh plugin --profile web add @dshplus/no-telemetry
```

Native search takes priority when DSH's search provider is set to automatic. If you select `native-preferring` explicitly, switch back to automatic before disabling the plugin.

## Development

Requires Node.js `>= 24.9.0`.

```bash
npm install
npm run build        # Build browser client bundles (native-search, session-edit, session-delete)
npm run check        # Check syntax, dist freshness, workspace versions, exports, locales, and workflows
npm test             # Run all unit, DSH runtime, and Playwright browser tests
npm run test:bundle  # Pack all 5 workspaces and run an isolated DSH 0.2.2+ live smoke test
```

If `dsh` is not on your `PATH`, pass `DSH_CLI=/path/to/dsh npm run test:bundle` (on macOS, `/Applications/DeepSeek Harness.app` is detected automatically).

## License

[MIT](./LICENSE)
