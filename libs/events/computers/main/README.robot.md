# Computer record contracts

## Lifecycle

Import `@opencrane/events-computers/lifecycle`. Use `computerClaimed` and
`computerReady` to recognise a claim and the later confirmation that the
Computer is ready for work. Claims require an assistant,
Computer, positive generation and token reference. A reference starts with
`token:` and contains only letters, digits, underscores and hyphens after it.
Readiness and resumption can omit the generation on earlier records.
Suspension and resumption can identify a snapshot. Loss and retirement require
only the assistant and Computer identifiers. Use `computerRetired` to
recognise `computer.retired` when checking a Computer's history.

Use `isComputerLifecycle` from the same module to select those six event
names before rebuilding state. Pass `containsLifecycleEvent` directly to
`filter` or `findLast` for rows containing an event. The [independent examples](test/lifecycle.test.ts)
include chat, viewing and control activity that must leave the selection alone.

## Desktop access

Import `@opencrane/events-computers/views` for the read-only session, stop
and refusal checks. Use `ViewStop` for a session that has started and
`ViewRefusal` for a failed attempt. Import `ViewStopReason` and
`ViewRefusalReason` from `@opencrane/events-computers/views.types`.
A session has an expiry with a time zone. A refusal
identifies the attempt and can omit the conversation.

Import `@opencrane/events-computers/takeover` to read earlier start and end
records. [Computer events](../../main/src/bridge-events.ts) accept those records
alongside the current [lease and proof formats](../../main/src/takeover.ts).
Successful parsing does not grant a right to control a Computer.

## Profiles

Import `@opencrane/events-computers/toolset`. A profile identifies the
Computer image with a SHA-256 digest, gives the Codex version and records
the inventory digest. The list contains at least one built-in tool.
Each tool can occur only once. [Profile tests](../../main/test/toolset.test.ts)
check the registered format against malformed records.
