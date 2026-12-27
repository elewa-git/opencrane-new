# Event definition tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Main](../README.md) › Event definition tests

**Recording and replaying system changes**

Update an event definition → **Run the routine, registry and payload tests** → Verify storage compatibility separately

The three test files in this folder check routines. The other packages listed below exercise
the shared envelope and individual event definitions with valid and malformed examples across
chats, tools, budgets and memory. A failure in those packages can mean a producer could write a
record another service cannot read, round a revision, or let private text enter restricted records.

## What it is responsible for

Keep the routine checks in this folder. Help readers find the packages that test shared fields,
individual event definitions and the rules that keep private text out of records that must omit it.

## Main files

- [`routines.test.ts`](routines.test.ts), [`routine-fold.test.ts`](routine-fold.test.ts) and
  [`routine-schedule.test.ts`](routine-schedule.test.ts) are the routine checks in this folder.
  Routine scheduling is parked.
- [Registry and parser tests](../../../../tests/events/contracts/README.md) check how domain
  packages and stream names bind to the registry, and which events the parser accepts or refuses.
- [Child conversation tests](../../../../tests/events/children/README.md) compare the
  registry with the direct checks on a request, retry and activation.
- [Budget receipts](../../../../tests/events/budgets/README.md) compare the registered reservation and
  settlement checks with their direct imports. [Stop examples](../../budgets/main/test/README.md)
  check refused turns and the event that stopped a root.

- [Registered servers](../../../../tests/events/contracts/test/registry.test.ts) keep a registration and later discovery on the
  stream named by the saved server ID.
- [Tool registry tests](../../../../tests/events/tools/README.md) compare requests,
  Computer profiles, service starts, credential releases and dispatches with their checks.

- [MCP revisions](../../tools/revisions/test/mcp-revision.test.ts) check the recorded revision without rounding it.

- [Memory registry tests](../../../../tests/events/memory/README.md) check corrections,
  forgotten facts, cleanup, saved context and the review cap. The
  [maintenance checks](../../memory/records/test/memory-maintenance.test.ts) test the allowance validator directly.

- [Envelope tests](../../envelope/test/README.md) check common fields and payload readers.
- [Conversation tests](../../conversations/main/test/README.md) check the author and subject.
- [Session configuration tests](../../conversations/session/test/session-configuration.test.ts) check
  the settings and tools derived from saved facts.
- [`generated-examples.test.ts`](../../../../tests/events/registry/test/generated-examples.test.ts) checks examples of registered events.
- [Computers](../../../../tests/events/computers/README.md) checks delegated turns,
  control refusals and the administrator who changed the permitted websites.
- [People](../../../../tests/events/people/README.md) checks group membership,
  assistant choices, survey records and references to earlier grants.
- [`conversation-plaintext.test.ts`](../../../../tests/events/registry/test/conversation-plaintext.test.ts) covers restrictions on plain text in chat events.
- [Digest tests](../../digest/test/digest.test.ts) check byte ranges and saved identifiers.
- [JSON tests](../../json/test/lossless-json.test.ts) check tool arguments without rounding.

## How it connects

These checks exercise the [implementation](../src/README.md). How the log stores a valid record is
covered by the [storage tests](../../../../tests/integration/event-store/README.md).

See the [events guide](../README.md) for the wider context.

## How to run or test it

Run the parser checks from the repository root. The [events guide](../README.md#how-to-run-or-test-it)
lists the command for the routine checks in this folder.

```sh
nice -n 10 npm test -- tests/events/contracts/test/parse.test.ts
```
