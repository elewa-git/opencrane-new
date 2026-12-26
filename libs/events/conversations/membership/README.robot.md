# Conversation membership contracts

## Starting audience

Import named checks directly from `@opencrane/events-conversations-membership`.
Use `conversationCreatedDataSchema` before calling `conversationParticipantIds`.
An assistant session starts with its creator. An earlier record can omit the mode.
A direct chat requires two distinct participants, including the creator.
Groups supply their participant list. Shared children supply initial joins.

## Later changes

Use `participantAddedDataSchema` and `participantRemovedDataSchema` to read ordinary
participant changes and child records with reviewed joins. Use
`conversationClosedDataSchema` for the conversation and the member closing it.
The surrounding event and the caller’s current access are checked separately.

## Verification

The [group](../../../../tests/events/people/test/group-mode.test.ts) and
[child](../../../../tests/events/children/test/shared-child.test.ts) examples
exercise the registered formats. The [registry tests](../../../../tests/events/registry/README.md)
also check strictness and payload examples.
