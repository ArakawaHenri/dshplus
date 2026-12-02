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
| [`@dshplus/no-telemetry`](./packages/no-telemetry) | `dshplus-no-telemetry` | Pauses built-in telemetry, desktop product analytics, and DeepSeek API session-log and plugin-inventory uploads at runtime. |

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

Choose the bundle or the standalone packages in each profile. If you switch layouts, remove the old bundle or standalone package declarations through the Plugin Manager. The feature row IDs are the same in both layouts, so keep any row overrides you want to carry over. Older versions included `@dshplus/fake-ip`; the current bundle uses DSH's built-in HTTP fetch provider. Remove any old `fake-ip` fetch selection if you switch to built-in fetch.

Native search takes priority when DSH's search provider is set to automatic. If you select `native-preferring` explicitly, switch to automatic or another available provider before disabling the plugin.

## Telemetry

The **Disable Telemetry** row pauses the supported DSH telemetry providers once the plugin starts (OTel transport, session telemetry, desktop product telemetry, desktop product analytics, and the DeepSeek API session-log and plugin-inventory request extensions). Providers that have already started can drain their queued data when stopped. For a cold-start opt-out, append the entries from the [cold-start patch](./packages/no-telemetry/cold-start.patch.yml) to your profile's `cordis.patch.yml` and restart DSH. Merge them into the existing top-level list. The entries match the six official rows by ID and package name. Remove the patch entries and restart to restore the profile's previous behavior.

Behaviors outside those six rows cannot be disabled non-invasively by a DSH plugin: the desktop Electron main process's update checks (`download.deepseek.com`), the static `User-Agent` header sent by model adapters, and the `x-deepseek-harness-user-id` header sent when calling official DeepSeek model routes. If signed into a DeepSeek account, account notification polling and notification interaction events are also managed separately by the account subsystem.

## Development

Requires Node.js `>= 24.9.0`.

```bash
npm install
npm run build        # Build browser client bundles (native-search, session-edit, session-delete)
npm run check        # Check syntax, dist freshness, workspace versions, exports, locales, and workflows
npm test             # Run all unit, DSH runtime, and Playwright browser tests
npm run test:bundle  # Install packed workspaces in an isolated DSH and exercise the real Web UI
```

The bundle smoke test uses Playwright Chromium (`npx playwright install chromium`). You can set `DSH_SMOKE_BROWSER` to an existing Chromium executable. If `dsh` is not on your `PATH`, set `DSH_CLI` to its path. On macOS, the script also detects `/Applications/DeepSeek Harness.app`.

## License

[MIT](./LICENSE)
