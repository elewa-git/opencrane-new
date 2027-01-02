# Events

[OpenCrane](../../README.md) › [Libraries](../README.md) › Events

**Recording what happened**

Member posts a message → **Check the record's fields** → Return the format result

## What this is

Several parts of OpenCrane read the same saved change, sometimes long after it happened.
When someone posts a message, they must all agree on the conversation, the author and the
words. These shared definitions give every record one meaning.

## Where it fits

Event Store checks records against these definitions before saving them, and background
workers use the same definitions to rebuild tables and find follow-up jobs.

```mermaid
flowchart LR
  server["apps/server<br/>member requests"] -.-> events["libs/events<br/>record definitions"]
  store["libs/event-store<br/>ordered writes and reads"] -.-> events
  store -->|saves checked changes| nats["NATS JetStream<br/>event log"]
  ops["apps/ops<br/>background workers"] -.-> views["libs/projections<br/>read tables"]
  ops -.-> jobs["libs/handlers<br/>background jobs"]
  views -.-> events
  jobs -.-> events
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the record match its definition?"} -->|Yes| yesPath["Accept the record's format"]
  decision -->|No| noPath["Reject the record"]
```

- Each kind of change has set fields and belongs to a particular ordered history.
- Unknown types and records whose fields disagree with the definition are rejected,
  including a message carrying an extra copy of its text under an unknown field.
- Earlier formats remain readable, so a worker can rebuild the chat list without sending old
  messages again.
- A valid record says nothing about permission, because each business area decides when a
  change is allowed.

<details>
<summary>Technical details</summary>

Events belongs to the [Record domain](../../docs/architecture/areas.md#record).
[Agent events](agents/README.md) cover [assistant grants and settings](agents/main/README.md)
and [survey, persona and welcome records](agents/onboarding/README.md).
[Budget events](budgets/README.md) cover [limits, stops and charges](budgets/main/README.md)
and [model reservations and registration](budgets/records/README.md).
[Computer events](computers/README.md) include
[lifecycle records, profiles and delegated work](computers/main/README.md),
[desktop views](computers/viewing/README.md) and
[control leases and stop receipts](computers/control/README.md).
[Computer bridge records](computers/bridge/README.md) define the lifecycle, desktop view and
control events that the registry collects.
Use [Connection events](connections/README.md) for saved tool accounts, profile choices and the
[secret reference check](connections/main/README.md) shared by accounts and providers.
Use [Conversation membership](conversations/membership/README.md) for the initial audience and
later changes. [Computer turns](computers/turns/README.md) checks the work admitted on a Computer.
Use [Conversation events](conversations/README.md) to follow an assistant's reply.
[Private turn records](memory/context/README.md) identify the revisions an assistant received.
[Memory changes](memory/changes/README.md) names saved facts, replacements, removals and cleanup receipts.
[Memory text](memory/text/README.md) checks personal answers, approved personas and saved facts.
[Memory records](memory/records/README.md) checks saved revisions, removals and maintenance runs.
[Recall](memory/recall/README.md) checks recall receipts and names the built-in Memory server.
[Memory catalogue](memory/catalogue/README.md) holds the definitions of the built-in Memory tools.
The [conversation checks](conversations/main/README.md) cover identifiers, subjects and
each member’s read position and archive setting.
[Child work](conversations/children/README.md) connects a request to its child and any reviewed update.
[Message text](conversations/prose/README.md) checks the words a participant sent.
The [report package](conversations/reports/README.md) gives the Computer journal
and Server the same report names, failure reasons and command labels.
[Conversation activity](conversations/activity/README.md) checks command records
and describes lost replies and private processes exiting.
The [turn package](conversations/turns/README.md) describes when a reply starts and stops.
[Session configuration](conversations/session/README.md) derives the settings and tools for a turn
from saved facts.
Use [Decisions](decisions/README.md) to tell permission and dispatch records apart.
Use [Egress](egress/README.md) to check an outbound connection and its saved destination.
Use [Grants](grants/README.md) for records that give or withdraw access to a resource.
Use [Model providers](models/providers/README.md) to check connections, verification results
and the provider selected for a turn.
Use [Effects](effects/README.md) to check external calls, uncertain costs and their resolution.
Use [Model usage](models/usage/README.md) to check token counts and the price table for a call.
Use the [People guide](people/README.md) to find the
[membership checks](people/membership/README.md) for members and teams.
[Ownership records](people/ownership/README.md) link requests to appoint an owner
with the confirmation on the member stream.
Use [Approval requests](tools/approval-requests/README.md) to read what a person reviewed.
Use [Tool approvals](tools/approvals/README.md) for decisions and cancellation records.
Use [Personal tool choices](tools/permissions/README.md) to apply the stricter rule.
Use [Tool calls](tools/calls/README.md) for call identifiers and dispatch evidence.
Use [Tool catalogue](tools/catalogue/README.md) for discovered tools and inspection dates.
Use [Tool revisions](tools/revisions/README.md) to match the saved tool list to its definitions.
Use [Gateway](tools/gateway/README.md) for publication requests and the running gateway’s replies.
Use [Tool requests](tools/requests/README.md) for a member's suggestion and the recorded answer.
Use [Hosted images](tools/images/README.md) for scan claims and receipts.
Use [Tool instances](tools/instances/README.md) for a server run and the worker's observations.
Use [Tool registration](tools/registration/README.md) for remote addresses and hosted images.
Use [Tool credentials](tools/credentials/README.md) for startup requirements and call records.
Use [Tool records](tools/records/README.md) for the tool event definitions that the registry collects.
Use [Definitions](definitions/README.md) to pair an event with its data check and example.
Use [Fields](fields/README.md) for money, identifiers, digests, reason codes and text checks.
Use [File events](files/README.md) for uploads, file reports and Computer receipts.
Use [Digests](digest/README.md) to identify file bytes or a signed command in Node.
Use [Routine records](routines/README.md) to read saved routines while new scheduling is switched off.
Use [Lossless JSON](json/README.md) to compare tool arguments without rounding their numbers.
Use [Audit records](audit/README.md) for the audit event definitions that the registry collects.
Use [Envelope](envelope/README.md) to check the fields shared by every record.
The [main package](main/README.md) combines them with each event's own checks in
memory. Each business domain decides when a change is allowed.
[Event Store](../event-store/README.md) checks the record with Events and
saves it in NATS JetStream.

[Projections](../projections/README.md) uses the same definitions to build read
tables. [Handlers](../handlers/README.md) looks up which background jobs should
run after a change. Both run inside [Ops](../../apps/ops/src/worker.ts).

</details>

## What it is responsible for

- Define what each saved change means and which fields it must contain.
- Identify the stream, or ordered history, that each kind of change belongs to.
- Reject unknown types and records whose fields disagree with the definition.
- Keep previous formats readable when a worker rebuilds a table from saved events.

## Processes it handles

1. **A member posts a message.** [Conversations](../conversations/README.md)
   prepares a `message.posted` record. The event definition accepts the message
   text in its expected field. An extra copy under an unknown field fails the check.
2. **A worker rebuilds the chat list.** The worker reads saved records in order.
   The same definitions let it recognise earlier messages without sending them again.

## How to run or test it

Run from the repository root. The [parser tests](../../tests/events/contracts/test/parse.test.ts)
check both a valid message and the unexpected extra field.

```sh
nice -n 10 npm run typecheck -w @opencrane/events
nice -n 10 npx vitest run tests/events/contracts/test/parse.test.ts
```

Look up the kind of history that holds a posted message. The result is `conversation`.

```ts
import { getEventDefinition } from '@opencrane/events/event-lookup';

const stream = getEventDefinition('message.posted')?.stream;
```

## Where to read more

- [Event catalogue](../../docs/architecture/events.md) lists each change and the work it triggers.
- [Registry](main/src/registry.ts) connects event names to their checks.
- [Package contracts](main/README.robot.md) explain field limits and older formats.
