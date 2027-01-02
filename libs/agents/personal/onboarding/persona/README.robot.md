# Personal assistant instructions

Read execution mode and the shared-only restriction from
`@opencrane/events-conversations-turns/fields` so persona lookup follows the saved turn.

## Drafts

`renderPersona` needs the four saved steps in order. `checkedPersona` uses the shared
[Memory text rules](../../../../events/memory/text/README.md). Building a draft
does not approve it or grant the assistant any tools.

## Reading an approval

`approvedPersonaReader` checks the expected personal assistant and membership.
Keep the access check after the point read and before decryption. See the
[removal and ownership tests](../../../../../apps/server/test/identity/welcome/approved-persona.test.ts).
