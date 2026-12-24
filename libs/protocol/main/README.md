# Protocol

## What this is

Shared message shapes for the OpenCrane browser app and back end.
Import the checks from `@opencrane/protocol`. A schema describes what a
message must contain. Callers can check a reply before using its contents.
For example, [tool approvals](src/approvals.ts) describe the cards a person
can see, the decision they send and the reply that confirms it was recorded.
[Memory](src/memory/README.md) checks each fact and leaves out links to
source conversations the person can no longer read. Corrections and deletions
share one check for the scope and fact ids.
[Desktop viewing](src/live-view.ts) defines the ticket that opens a view and
the short period for which Web may keep showing the picture.

## Where it fits

This is the public entry point for [Protocol](../README.md).
The [website](../../../apps/web/README.md), [Server](../../../apps/server/README.md)
and other libraries import these definitions into their own processes.
The [main export list](src/index.ts) includes the checks for survey
commands, saved answers, persona review and welcome chat from [Onboarding](../agents/onboarding/README.md). All checks run
in memory. Server decides who may read the underlying records.

```mermaid
flowchart LR
  web["apps/web<br/>browser app"] -.-> protocol["protocol/main<br/>public message checks"]
  server["apps/server<br/>HTTP and live replies"] -.-> protocol
  changes["libs/memory/changes<br/>fact commands"] -.-> protocol
  projections["libs/projections<br/>read tables"] -.-> protocol
  models["libs/models<br/>model access and spending"] -.-> protocol
  people["libs/people<br/>member removal"] -.-> protocol
  protocol -.-> answers["protocol/agents/onboarding<br/>welcome checks"]
  protocol -.-> zod["Zod<br/>field checks"]
  protocol -.-> events["libs/events<br/>record IDs, event names and fields"]
```

## What it is responsible for

- Define shared reply shapes and share the record ID checks used by the browser.
- Check which details the website can use from a session, such as a suggested name.
- Recognise first-owner results and the reply to an invitation before opening the next page.
- Check the [removal command](src/member-removal.types.ts) against the fields from a departure review.
- Check the [saved file receipt](src/append-receipt.ts) for an upload or a screenshot.
- Check each [owner change](src/ownership.ts) against the event it records.
- Check the [provider command](src/providers/README.md) for the reviewed revision
  and both saved positions before an administrator starts managed calls.
- Name why a chat default choice was refused so the browser can show what to do.
- Distinguish a trial from a tested plan. Include the chosen offer’s ID, the model for
  each payer and any current personal usage reading.
- Choose the default chat mode from whether its assistant is personal or shared.
- Check the optional close permission in authorised conversation list rows.
- Check the safe assistant service readiness field on chat history and live updates.
- Check the list of shared assistants and the outcome of creating one for a group.
- Check search results, registration references and the tool list a new server offers.
- Keep a tool's saved audience separate from permission changes still being applied.
- Check that the gateway has acknowledged the exact published settings.
- Check values and keep only the fields each message permits.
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
When the person reopens the survey, the browser can reuse a saved name. If
the answer has the wrong step number, the browser leaves that name out.

### Member changes

The directory can wait for a new member's access to take effect. The
[member page](../../../apps/web/src/app/features/people/members/README.md)
checks whether a role change or a removal conflicts with a newer decision.
A recorded removal confirms when access ended. The browser can show that
result while it waits to learn whether the other records are up to date.

### Chat and tools

When a tool changes, Protocol [checks its saved definition](src/tool-definition.ts)
before [Web compares the input fields](../../../apps/web/state/tools/tool-changes.ts).
A field can contain a rule or a simple yes or no. A missing field means something
different from a rule that refuses every value.

The [socket check](src/messages.ts) keeps the original event for
[Events](../../events/main/README.md) to validate. Chat and model lists can also
carry [extra JSON fields](src/message-json.ts) from a newer server.

A member can [choose](src/tool-permissions.ts) Allow, Ask or Block for a tool.
Server gets the member from the session and the tool server from the request path.
A member can also [request an add-on](src/addon-requests.ts). The reply says
whether the change was saved and omits private failure details.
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

[Budget replies](src/budgets.ts) tell Spending which limits were saved. A specific
refusal lets an admin choose a different group or assistant without losing a draft.
[The reply checks](README.robot.md#account-links-and-spending) distinguish it from
a lost reply.

History can show who resolved a charge, when they decided and what amount they recorded.
The current charge and any remaining hold have their own observation time. Amounts use
integer euro cents. A missing amount differs from zero. A recorded resolution can remain
pending while a hold remains, and a root allowance by itself records no charge.

## How to run or test it

Run `nice -n 10 npm run typecheck -w libs/protocol/main` from the repository root.
Run `nice -n 10 npx vitest run libs/protocol/main/test/survey.test.ts` for the
[answer checks](test/survey.test.ts). A person can leave the custom task blank.

```ts
import { savedTasks } from '@opencrane/protocol';

const answer = savedTasks.safeParse({ step: 4, tasks: ['draft_documents'], ownTask: null });
```

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [Package contracts](README.robot.md) lists message fields and supported values.
- [The domain map](../../../docs/architecture/areas.md) explains which code makes each decision.
- [Server](../../../apps/server/README.md): the HTTP service.
- [Why NATS holds the event log](../../../docs/adr/0001-event-store-nats-jetstream.md).
