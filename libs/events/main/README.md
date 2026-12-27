# Events

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Main

**Recording and replaying system changes**

Receive a saved record → **Check event type and fields** → Return the result to the caller

## What this is

Every OpenCrane service must agree on what a saved change carries, from membership updates
to Allow, Ask or Block tool choices. This library checks each event in memory and keeps
older records readable during replay. Validation alone saves nothing, grants no access and
starts no work.

## Where it fits

```mermaid
flowchart LR
  store["libs/event-store<br/>event storage"] -.->|checks saved records| events["libs/events/main<br/>event definitions"]
  handlers["libs/handlers<br/>background jobs"] -.->|looks up subscriptions| events
  events -.-> agents["libs/events/agents<br/>assistants and personal answers"]
  events -.-> budgets["libs/events/budgets<br/>spending records"]
  events -.-> computers["Computer records<br/>lifecycle, views and reports"]
  events -.-> fields["libs/events/fields<br/>shared value checks"]
  events -.-> tools["libs/events/tools<br/>tool discovery and credential checks"]
  events -.-> audit["libs/events/audit<br/>audit records"]
  events -.-> memory["libs/events/memory<br/>memory records"]
```

### Business logic

- A reader that handles one kind of record can use its direct check without loading every
  event type.
- Older turns may lack a saved provider choice, and a provider ID alone cannot show which
  saved choice was used.
- A separate list names the jobs that follow each change, and Handlers uses it to find which
  events trigger a job.

<details>
<summary>Technical details</summary>

The list of every kind of event OpenCrane records, and the exact data each one carries.
An [event](../../../GLOSSARY.md#event) is a saved record of something that happened.
This library checks the records and their data. It keeps older records readable.
It includes add-on requests and each person’s Allow, Ask or Block choices for tools.
It does not save events or decide who may act.

[Events](../README.md) defines the records shared across OpenCrane.
In the [Record domain](../../../docs/architecture/areas.md#record), this
package checks data in memory. [Event Store](../../event-store/main/src/contract.ts)
uses those checks when it saves and reads changes.

Choose the [reader for the record](README.robot.md#choose-the-event-reader) you handle.
For example, a worker claiming a scan uses `@opencrane/events-tools-images`.
The event store uses the registry because it must recognise every event type.

Use [Definitions](../definitions/README.md) to describe the records that this package collects.
Use [Digests](../digest/README.md) for signed commands and file bytes.
Use [File events](../files/README.md) for upload checks and transfer messages.
Use [Lossless JSON](../json/README.md) to compare a tool request with its approval.
Use [Assistant records](../agents/main/README.md) to check creation, grants and settings.
[Onboarding](../agents/onboarding/README.md) checks encrypted survey and welcome records.
Use [Membership](../conversations/membership/README.md) for a conversation’s audience.
Use [Computer turns](../computers/turns/README.md) for the saved start and outcome of a task.
Use [Conversation checks](../conversations/main/README.md) for subjects and preferences.
Use [Assistant turns](../conversations/turns/README.md) for messages, outcomes and stops.
Use [Conversation text](../conversations/prose/README.md) for saved messages and summaries.
Use [Approval requests](../tools/approval-requests/README.md) to read the call a member reviewed.
Use [Tool revisions](../tools/revisions/README.md) to compare the saved definitions with a review.
Use [Grants](../grants/README.md) to check who received or lost access to a resource.
Use [Budget events](../budgets/README.md) for limits and final charges.
The [reservation checks](../budgets/records/src/budget-reservations.ts) use the
[saved provider choice](../models/providers/src/turn-binding.ts) from the turn. Earlier turns
can lack that choice. A provider ID alone cannot identify the saved selection.

The registry imports [audit records](../audit/README.md), [tool records](../tools/records/README.md)
and [Computer bridge records](../computers/bridge/README.md) from their own packages.
Use [Recall](../memory/recall/README.md) to check a recall receipt or recognise the built-in Memory server.
Use [Session configuration](../conversations/session/README.md) to derive session settings and
tool choices from saved facts.
Computer can import both without the full [Memory catalogue](../memory/catalogue/README.md), which
holds the built-in Memory tool definitions used by installation and the server.

Use [the envelope](../envelope/src/envelope.ts) to read shared metadata without loading every event.
Use [the parser](src/parse.ts) to validate a record, or [look up a definition](src/event-lookup.ts)
to inspect one type. The [module guide](README.robot.md#choose-the-event-reader) lists the
direct imports.

For example, when someone accepts an invitation, the
[member record](../people/membership/src/membership.ts) defines the fields of `member.joined`.
The [list of reactions](src/handlers.ts) says which jobs follow that change.
When [Authz](../../authz/main/src/members.ts) registers its permission job,
[Handlers](../../handlers/main/src/registration.ts) looks up which events
trigger it. [Projections](../../projections/README.md)
uses the same records to build tables for readers.

</details>

## What it is responsible for

- Pair each event's own fields with the [shared record checks](../envelope/README.md).
- Match [Computer reports](../conversations/reports/README.md) to the
  [activity](../conversations/activity/README.md) saved in a conversation.
- Register [outbound connection records](../egress/README.md) checked by Egress.
- Check [Effects](../effects/README.md) for call results and decisions about uncertain charges.
- Check [model usage](../models/usage/README.md) on reported calls and settled charges.
- Register [membership checks](../people/membership/README.md) for organisation and team changes.
- Define which tool list a running gateway has confirmed it loaded.
- Check [recorded decisions](../decisions/src/decision-recorded.ts) before reading the outcome of a request.
- Check [tool dispatch evidence](../tools/calls/src/tool-dispatch.ts) before reporting how a call ended.
- Record which [connection](../connections/main/src/profiles.ts) a member selected for a tool server.
- Check [memory revisions](../memory/records/src/memory.ts) and the [references](../memory/context/README.md)
  sent to an assistant for a private turn.
- Register [requests for tools](../tools/requests/README.md) and
  [server runs](../tools/instances/README.md) with their checks.
- Check [tool credential evidence](../tools/credentials/README.md) during registration and replay.
- Share record ID checks with the apps and libraries that accept the same format.
- Keep the original [identifier conversion](../grants/src/legacy-identifier.ts) for older access records.
- Share the short failure reasons that computers report to the server.
- Share the same text checks for approved personas and saved memories.
- Reject unknown event types and badly formed records.
- Look up the right payload check for a registered event name.
- Record when the virus list was overdue for a member's attachment.
- Keep older records readable during [replay](../../../GLOSSARY.md#replay).
- Name the background jobs that follow each kind of saved change.
- Name and check [routine events](src/routines.ts), rebuild definitions and preview
  scheduled dates without starting work.
- Bound conversation prose to text PostgreSQL can store, keep memory and personal answers encrypted, and exclude credentials.

## Processes it handles

1. **A caller checks an event.** The library checks its type and data.
   The caller gets either a checked record or a reason for refusal.
2. **A developer adds an event type.** They update the registry and event catalogue
   together. The catalogue check reports any difference between their event lists.
3. **A caller rebuilds a routine.** The library reads its saved changes and returns
   its definition and run facts. It grants no access and starts no work.
4. **A caller previews a schedule.** The library returns future dates and warnings
   about clock changes. It saves nothing.

## How to run or test it

Run these commands from the repository root. The [registry tests](../../../tests/events/contracts/test/registry.test.ts)
check that event names are unique and each definition describes its data.

```sh
nice -n 10 npm run typecheck -w libs/events/main
nice -n 10 npx vitest run libs/events/main/test --maxWorkers=2
nice -n 10 npx vitest run tests/events/contracts/test --maxWorkers=2
nice -n 10 npm run check:events
```

The parser refuses an event type that has no definition.

```ts
import { parseEventByType } from '@opencrane/events/parse';

const result = parseEventByType({ type: 'not.registered' });
// Expect result.success to be false.
```

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [README.robot.md](README.robot.md): exact contracts, limits and test details.
- [Event catalogue](../../../docs/architecture/events.md): what each event means and triggers.
- [Event store](../../event-store/README.md): where events are saved.
- [Why NATS JetStream holds the event log](../../../docs/adr/0001-event-store-nats-jetstream.md).
- [Glossary](../../../GLOSSARY.md): plain meanings of shared terms.
