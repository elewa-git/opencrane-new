# Member state tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Authz](../../README.md) › [Access checks at the moment of action](../README.md) › Member state tests

Leaving ownership confirmation out of a member's state could make an access check rely on an
incomplete history.

## Main files

- [member-state-types.test.ts](member-state-types.test.ts) checks which changes can affect
  access, what counts as a changed permission and how soon the check must finish.

[Verification](../README.robot.md#verification)
