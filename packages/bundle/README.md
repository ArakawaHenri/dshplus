# DSH Plus (`@dshplus/bundle`)

Extension bundle for DeepSeek Harness:

- **DSH Plus · Native Search** (`@dshplus/native-search`): Prefers the current model's built-in web search (Anthropic Messages / OpenAI Responses), provides per-model toggles on the **DSH Plus** settings page, and automatically falls back to DSH's default search when unsupported or unavailable.
- **DSH Plus · Session Edit** (`@dshplus/session-edit`): Edit or retry historical user messages in place (preserving attachments) and continue stopped or `max_tokens`-truncated turns.
- **DSH Plus · Session Delete** (`@dshplus/session-delete`): Adds a delete action for archived sessions in the context menu.
- **DSH Plus · Disable Telemetry** (`@dshplus/no-telemetry`): Pauses built-in telemetry, analytics, and DeepSeek API uploads at runtime. To disable those entries before startup, see the [cold-start profile patch](https://github.com/ArakawaHenri/dshplus#telemetry).
