# Protocol

## What this is

Shared message shapes for the OpenCrane browser app and back end. Both sides use the same schemas, written rules for what each message must contain, to check messages before using them. The package also defines the shapes for chat, computers, integrations, add-on requests, budgets, charges under review, personal ChatGPT links and limits, approvals, model access, organisation web domains and receipts for saved changes.

## Where it fits

This shared library is used by the browser app (`apps/web`), the back end (`apps/server`), the [read-table](../../../GLOSSARY.md#read-table-projection) library (`libs/projections`) and the models library (`libs/models`). It depends on Zod for checking data and reuses record ID checks from `libs/events`. It does not store [events](../../../GLOSSARY.md#event) or decide who may act.

```mermaid
flowchart LR
  web["apps/web<br/>browser app"] -.->|chat replies and default modes, masked views, file ids, service readiness and private clearances| protocol["libs/protocol<br/>shared reply shapes"]
  server["apps/server<br/>back end"] -.->|account details, chat context, model choices, personal limits, failed replies, budgets, calls and reconnect status| protocol
  projections["libs/projections<br/>read tables"] -.->|safe history, family filters and personal tool choices| protocol
  models["libs/models<br/>AI rules and spending"] -.->|approval cards, trial results, plan limits and tool choices| protocol
  protocol -.-> zod["Zod<br/>data checks"]
  protocol -.->|record ID checks| events["libs/events<br/>event definitions"]
```

## What it is responsible for

- Define shared reply shapes and share the record ID checks used by the browser.
- Name why a chat default choice was refused so the browser can show what to do.
- Distinguish a trial from a tested plan. Include the chosen offer’s ID, the model for
  each payer and any current personal usage reading.
- Choose the default chat mode from whether its assistant is personal or shared.
- Check the optional close permission in authorised conversation list rows.
- Check the safe assistant service readiness field on chat history and live updates.
- Reject unknown fields and invalid values before callers use a reply.
- Keep saved results separate from current state and access decisions.

## Processes it handles

The server returns a reply and the browser checks it against the same shape.
Chat tool results use a separate display shape that excludes private adapter details.
Completed private reply notifications carry existing chat text fields without a saved cursor.
Both notifications are accepted by the socket message schema. Browsers deliver them
without retaining them in their recent-message cache.
A separate clearance carries only the matching chat, turn, thread and input identities.
An effect detail can include an original resolution receipt, with integer euro cents.
Older replies without that field still work. Parsing a receipt grants no access.

### Account

The browser checks the signed-in person's name, verified email, sign-in service,
role and groups. It can show the other account details while groups are updating.
An assistant assignment does not promise that a chat can start.
The reply can direct the person to the welcome survey or to their saved persona.

### Chat and tools

Chat context can include a personal assistant and the member’s own monthly budget.
Replies identify missing setup, permitted assistants, available tool choices and account
status without disclosing credentials. Activity messages use fixed labels, with a neutral
fallback for older records. The browser can also show a completed welcome and saved files.

### Change history and approvals

History can identify the affected person, a saved operation and which readers have applied
it. A parent chat link requires read access. A personal memory link requires an owner check.
Refusals omit private computer and turn details. An approval can show when takeover ended
it. A recorded tool reply gives no permission to repeat the action. Retry status includes
the attempts and their dates without disclosing tool arguments or results.

### Spending and saved outcomes

History can show who resolved a charge, when they decided and what amount they recorded.
The current charge and any remaining hold have their own observation time. Amounts use
integer euro cents. A missing amount differs from zero. A recorded resolution can remain
pending while a hold remains, and a root allowance by itself records no charge.

## How to run or test it

Run `nice -n 10 npm run typecheck -w libs/protocol/main` from the repository root.
Run `nice -n 10 npx vitest run libs/protocol/main/test/effects.test.ts` for effect reply checks.
For example, `effectDetailResponseSchema.safeParse(reply)` checks an unknown detail reply.

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [Package contracts](README.robot.md).
- [Server](../../../apps/server/README.md): the HTTP service.
- [Why NATS holds the event log](../../../docs/adr/0001-event-store-nats-jetstream.md).
