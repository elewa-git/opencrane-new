# Event definition implementation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Main](../README.md) › Event definition implementation

**Recording and replaying system changes**

Define shared record fields → **Register each event payload** → Look up checks during replay

A saved change is only useful if the service reading it understands it in the same way as
the service that wrote it. This source folder collects the event definitions into one
registry, covering the shared record fields and the data specific to each kind of change. It
also provides a way to find a definition by its event name.

## What it is responsible for

Register event types, validate their contents and keep identifiers and digests consistent across
producers and readers.

## Main files

- [Routine records](../../routines/records/README.md) name the changes a routine can record and check their fields.
- [Ownership](../../people/ownership/src/ownership.ts) checks the initial owners, transfers and confirmations.
- [Membership](../../conversations/membership/README.md) identifies who joined and left.
- [Conversation checks](../../conversations/main/README.md) match a record to its chat or member.
- [Child work](../../conversations/children/README.md) checks requests, activation and publication.
- [Recall receipts](../../memory/recall/src/recall-receipt.ts) identify the private thread waiting for its tools.
- [File delivery](../../files/src/file-delivery.ts) names each message used to transfer a scanned upload.
- [File events](../../files/src/file-events.ts) check scanned files and the delivery receipts from a Computer.
- [Registry](registry.ts) collects entries built with [Definitions](../../definitions/README.md).
- [Audit records](../../audit/README.md) supply the audit event definitions to the registry.
- [Tool records](../../tools/records/src/mcp-events.ts) register [shared resource grants](../../grants/src/grants.ts)
  for models, integrations and other resources.
- [Computer events](../../computers/bridge/src/bridge-events.ts) register the Computer lifecycle, desktop
  views and changes of control. [Computer checks](../../computers/README.md)
  validate their fields and the profile of built-in tools.

- [Budget events](../../budgets/records/src/budget-events.ts) register the [spending checks](../../budgets/README.md).
  [Reservations](../../budgets/records/src/budget-reservations.ts) bind each model request to its
  [provider choice](../../models/providers/src/turn-binding.ts).

- [Tool catalogue](../../tools/catalogue/README.md) checks tool discovery and hosted runs.
- [Tool revisions](../../tools/revisions/README.md) checks the saved definitions in Node.
- [Hosted images](../../tools/images/src/hosted-image.ts) identify requests, claims and the four receipts for a tool image.
- [Tool requests](../../tools/requests/README.md) link a member's suggestion to the answer.
- [Tool instances](../../tools/instances/README.md) check a worker's account of a server run.
- [Approval requests](../../tools/approval-requests/README.md) check the tool and account under review.
- [Tool registration](../../tools/registration/README.md) checks tool addresses and image digests.
- [Tool credentials](../../tools/credentials/README.md) checks installation requirements and releases.
- [Fields](../../fields/README.md) checks values shared by unrelated events.

- The [event envelope](../../envelope/README.md) checks the shared fields around each change.
  Its `readEventFields` helper checks the fields a reader asks for.
- [Common event fields](../../fields/src/ids.ts) check record identifiers for the Computer, Server and shared contracts.
- [`registry.ts`](registry.ts) associates each event type with its definition.
- [Event lookup](event-lookup.ts) finds a definition by name and lists events in catalogue order.
- [Computer report names](../../conversations/reports/README.md) are shared by the registry and the bridge.
- [Chat event names](../../conversations/main/src/chat-event-type.ts) identify saved changes.
- [Memory text](../../memory/text/README.md) applies the same text limits to personas and saved facts.
- [Memory server id](../../memory/recall/src/memory-server-id.ts) lets Computer recognise its built-in tool server.
- [Memory change names](../../memory/changes/README.md) link cleanup to a saved correction or removal.
- [Memory](../../memory/records/src/memory.ts) checks saved revisions, removals and maintenance runs. It also supplies the nightly review example.
- [Memory context](../../memory/context/README.md) checks which revisions Server sent for a turn.
  It checks the writer and conversation before a reader can use those saved facts.
- [Memory catalogue](../../memory/catalogue/README.md) holds the definitions of the built-in Memory tools.
- [Connections](../../connections/main/README.md) checks personal and company profiles and their selection.
- [Recorded decisions](../../decisions/src/decision-recorded.ts) checks the outcome of a permission request.
- [Gateway routes](../../tools/gateway/README.md) track which reviewed tools the process loaded.
- [Tool dispatch](../../tools/calls/src/tool-dispatch.ts) checks admission and the evidence
  a gateway may record. [Tool activity](../../conversations/activity/src/tool-activity.ts)
  checks the separate report from a Computer.
- [Command labels](../../conversations/reports/src/command-activity-label.ts)
  list the activities a Computer can report. [Activity checks](../../conversations/activity/README.md)
  describe the saved record.
- [Onboarding](../../agents/onboarding/README.md) checks the personal stream and encrypted answers.
- [Assistant records](../../agents/main/README.md) provide the session owner and optional paying group.
- [Session configuration](../../conversations/session/src/session-configuration.ts) chooses the process and tools for each turn.
  Its [input and result types](../../conversations/session/src/session-configuration.types.ts) follow the saved chat settings.
- [Messages](../../conversations/turns/src/messages.ts) check the plan reference on a post.
  [Computer turns](../../computers/turns/src/turns.ts) check the corresponding reference when work starts.
- [Effects](../../effects/README.md) checks the outcome of a call and any later resolution.
- [Model usage](../../models/usage/README.md) checks the counts and price table on a receipt.
- [Digests](../../digest/src/digest.ts) identify file bytes and signed commands.
- [Lossless JSON](../../json/src/lossless-json.ts) preserves the numbers in tool requests.

## How it connects

The [event store](../../../event-store/README.md) persists records. The
[protocol](../../../protocol/README.md) separately defines which fields the browser can receive.

See the [events guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/events/main
```
