# Chat Feed Technical Contract

Root import `@opencrane/protocol-chat-feed` exposes the runtime schemas in `src/feed.ts` directly.

Type-only import `@opencrane/protocol-chat-feed/types` exposes `ComputerState` and `ChatRow` from `src/feed.types.ts` directly.

## Exports

| Symbol | Contract |
| --- | --- |
| `computerStateSchema` | Root export. `ready`, `starting`, `recovering` or `not_applicable` |
| `ComputerState` | `/types` export. Type for the computer state |
| `chatSubscribeSchema` | Strict `subscribe` request for topic `conversation`, with `conversationId`, non-negative integer `since` and optional non-negative integer `generation` |
| `chatRowSchema` | Root export. Display row with rules that depend on `type` |
| `ChatRow` | `/types` export. Type for a display row |
| `chatUpdateKind` | Enum values `event`, `ready`, `resync` and `refused` |
| `chatMessageSchema` | Union of the conversation update and `budget_stop` |
| `privateReplySchema` | Strict `private_reply` message |
| `privateOutputClearedSchema` | Strict `private_output_cleared` message |
| `chatFeedSchema` | Page of rows with position and computer status |

## Row rules

The base row requires string `id`, `type` and `time`, a non-negative integer `position`, and `data`. Known data fields are optional and typed. Additional data fields must hold valid message JSON.

| Row type | Extra check on `data` |
| --- | --- |
| `ConversationEventType.Created` | `conversationCreatedDataSchema` |
| `ComputerReportType.NativeConsentRefused` | `agentNativeConsentRefusedDataSchema` |
| `ComputerReportType.CommandRan` | Optional `activityLabel` and optional `preview` of up to 16,384 characters |
| `DecisionEventType.ToolDispatchRecorded` | Strict set of dispatch display fields |
| `ComputerReportType.ToolCallStarted` and `ToolCallFinished` | Optional `status` from the finished tool call schema |
| `DecisionEventType.Recorded` | Optional `outcome` from the recorded decision schema |
| Any other type | No extra check |

An invalid creation row reports one issue, `Invalid conversation mode`, at path `data`. Other failures keep the path of the invalid field below `data`.

## Message rules

- `chatMessageSchema` members are strict and require `version` 1, topic `conversation`, `conversationId`, `type`, `position` and `generation`.
- Conversation updates may carry `row`, `computerState`, `computerRecovered`, `computerLostAt` and `dispatcherReady`.
- `budget_stop` requires `turnId` and rejects values for those five optional fields.
- `privateReplySchema` requires `conversationId`, `turnId`, `threadId`, a positive `generation`, `inputGeneration` and strict `data` containing `text` and `turnId`.
- `privateOutputClearedSchema` has the same identity fields and has no `data`.
- `chatFeedSchema` requires `rows`, `position`, `generation` and `computerState`. Its optional `before` is a positive integer or null.

## Limitations

- `chatMessageSchema` excludes both private message types. Parse those with their own schemas.
- An `event` update passes without a `row`.
- The outer `turnId` of a private reply is not compared with `data.turnId`.
- Row order and duplicate positions are not checked.
- `time` on a row is any string.
- Dispatch rows are checked for display only. Adapter evidence checks need the full stored event.
- Access, delivery and generation comparisons are decided by callers.

## Dependencies

`zod`, `protocol-json`, `events-conversations`, `events-conversations-activity`, `events-conversations-children`, `events-conversations-membership`, `events-conversations-reports`, `events-decisions` and `events-tools-calls`.

`ChildPublicationKind` from `@opencrane/events-conversations-children/publication` supplies the final and interim kinds.

Runtime importers are server, web, conversations and `protocol-connection-socket`.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/protocol/chat/feed
nice -n 10 npx vitest run libs/protocol/chat/feed
```
