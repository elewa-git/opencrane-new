# Codex requests and tool calls

[Codex requests and tool calls](README.md)

## Contract

- The captured call id is retained on the admission decision.
- Follow-up requests may keep a custom tool namespace, while oversized namespaces, wrong types
  and unknown fields are refused.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/codex
nice -n 10 npx vitest run tests/integration/models/codex/test
```
