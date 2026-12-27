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

## Delegations

Import `DelegationEventType` and `ComputerTurnEventType` from
`@opencrane/events-computers/delegation`. The first set names a child task’s
start and completion. The second marks when the Computer starts and closes
a turn. Use `nativeDelegationTask` to distinguish a child from a chat turn.
`DelegationDataClass` distinguishes a shared child (`shared`) from a private
turn (`private`). Models checks the saved value against the execution mode
of the original turn before admitting the child.

A version 1 start names the
Computer admission by event id and position. The child cannot reuse a parent
or root turn or thread. A completion records the terminal event and may link
to a saved result. Earlier starts identify a pair of Computers and earlier
completions use the outcomes `success` and `failure`.

The [parser](../../main/src/parse.ts) uses `checkDelegationEvent` to verify the
stream and system principal for versioned delegations and native Computer
turns. [Replay tests](../../../../tests/events/computers/test/delegation.test.ts) check both formats
against malformed records.

## Earlier changes of control

Import `@opencrane/events-computers/takeover` to read earlier start and end
records. [Computer events](../../main/src/bridge-events.ts) accept those records
alongside the current [lease and proof formats](../control/src/control.ts).
Successful parsing does not grant a right to control a Computer.

## Profiles

Import `BuiltInTool` and `toolsetChangedDataSchema` from
`@opencrane/events-computers/toolset`. A profile identifies the
Computer image with a SHA-256 digest, gives the Codex version and records
the inventory digest. The list contains at least one built-in tool.
Profiles accept the shell, patching, web search, image viewing and agent creation
settings. Each tool can occur only once, even if duplicate entries agree. [Profile tests](../../../../tests/events/tools/test/toolset.test.ts)
check the registered format against malformed records.
