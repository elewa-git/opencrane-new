# Chat change contracts

## Entry point

The root import `@opencrane/protocol-chat-changes` exposes `src/changes.ts` directly.

| Export | Purpose |
| --- | --- |
| `chatChangeSchema` | Full receipt for an appended change |
| `chatMessageRefusalSchema` | Refusal of a message |
| `savedChatMessageSchema` | Short confirmation of the original message after a lost response |

All three exports are Zod schemas. The package exports no named TypeScript types.

## Contracts

### `chatChangeSchema`

Every field is required. The outer object and `projection` are both strict, so unknown fields fail validation.

`status` uses `appendStatusSchema` and `projection` uses the strict form of `projectionProgressSchema`. Both come from `@opencrane/protocol-record-receipts/progress`.

| Field | Accepted value |
| --- | --- |
| `status` | `appended` |
| `conversationId` | String |
| `commandId` | String |
| `type` | String |
| `sequence` | Positive integer |
| `projection.content` | `current` or `applying` |
| `projection.iam` | `current` or `applying` |

### `chatMessageRefusalSchema`

Both fields are required. The object is strict.

| Field | Accepted value |
| --- | --- |
| `status` | `refused` |
| `reason` | `WelcomeRefusal.Required` or `personal_plan_refused` |

`WelcomeRefusal` comes from `@opencrane/protocol-agents-welcome/types`, which owns the value of `Required`.

### `savedChatMessageSchema`

Both fields are required. Their definitions are reused from `chatChangeSchema`.

| Field | Accepted value |
| --- | --- |
| `status` | `appended` |
| `commandId` | String |

This object is not strict. Unknown fields are accepted and removed from the parsed output. A full change receipt therefore passes and is reduced to these two fields, whatever its `projection` contains.

## Dependencies and callers

- Runtime dependencies are `zod`, `@opencrane/protocol-agents-welcome` and `@opencrane/protocol-record-receipts`.
- Runtime importers are the server, Web and `conversations-preferences`.
- The package has no dependency cycle.

## Limitations

- `conversationId`, `commandId` and `type` accept any string, including an empty one. The schemas do not check ID format or known event types.
- The schemas do not compare `commandId` with the request that was sent. The caller must do this.
- Parsing does not prove that a change is stored or that a member has access. Those decisions are made elsewhere.
- The package has no combined schema for receipts and refusals. The caller selects which schema to apply.
- `applying` reports progress only. The package does not wait, poll or retry.

## Verification

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/protocol/chat/changes
```

The package has no tests of its own, so this command checks types without exercising the validation rules.

## Related guides

- [Package overview](README.md)
- [Source guide](src/README.md)
