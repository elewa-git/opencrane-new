# Chat Context Technical Contract

Root import `@opencrane/protocol-chat-context` exposes the runtime schemas in `src/context.ts` directly.

Type-only import `@opencrane/protocol-chat-context/types` exposes `ChatContext` and `MemoryAdmission` from `src/context.types.ts` directly.

## Exports

| Symbol | Contract |
| --- | --- |
| `chatContextSchema` | Root export. Member, assistant and optional chat details |
| `ChatContext` | `/types` export. Type for the chat context |
| `memoryAdmissionSchema` | Root export. Strict object with `state` set to `disabled` and `failing` as an array of strings |
| `MemoryAdmission` | `/types` export. Type for the disabled memory report |

## Context fields

| Field | Rule |
| --- | --- |
| `memberId` | Required string |
| `assistantId` | Required string or null |
| `displayName` | Optional string or null |
| `role` | Optional, checked by `memberRoleSchema` |
| `personalConnections` | Optional boolean |
| `chatGptPlan` | Optional plan offer |
| `chatGptTrial` | Optional plan offer |
| `personalChatIssue` | Optional `welcome`, `unassigned`, `provider`, `model_access`, `spending`, `unavailable` or `read_only` |
| `memoryAdmission` | Optional, checked by `memoryAdmissionSchema` |

## Plan offer fields

A plan offer extends `chatGptAccountSchema`. The offer schema is internal to this package.

| Field | Rule |
| --- | --- |
| `offerId` | Required string of 64 lowercase hexadecimal characters |
| `organisationLimitReached` | Required boolean |
| `personalModel` | Optional, checked by `providerModelIdSchema` |
| `organisationModel` | Optional, checked by `providerModelIdSchema` |
| `usage` | Optional, checked by `chatGptUsageSchema` |
| `refusal` | Optional, checked by `chatGptPlanRefusalSchema` |

The offer identifier and refusal schemas come from `@opencrane/protocol-models-chatgpt/plan`.

## Limitations

- `memberId` and `assistantId` accept any string.
- `memoryAdmission` can report only the disabled state. An absent field gives no memory status.
- A plan and a trial may both be present.
- The schema does not compare `personalChatIssue` with plan, role or assistant fields.
- Unknown top-level context fields are removed from parsed output. Unknown memory admission fields are rejected.
- Permissions, plan eligibility, spending and memory availability are decided elsewhere.

## Dependencies

`zod`, `protocol-models-chatgpt`, `events-models-providers` and `events-people-membership`.

Runtime importers are server, web, conversations and `protocol-connection-socket`.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/protocol/chat/context
nice -n 10 npx vitest run libs/protocol/chat/context
```
