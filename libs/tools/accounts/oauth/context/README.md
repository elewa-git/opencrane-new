# Personal OAuth context

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [OAuth Tool Accounts](../README.md) › Personal OAuth context

**Connecting and renewing personal tool accounts**

Server prepares sign-in context → **Validate handoff and share shapes** → Consent and renewal flows run

Sign-in handoffs and later account renewals pass across server routes, consent actions and
renewal code, so every boundary relies on one agreed data shape. Requiring a saved membership
revision and matching saved handoff details stops incomplete or mismatched sign-in data from
reaching account setup or renewal.

## Where it fits

Server personal OAuth context assembly uses the handoff validator to check saved attempt fields
and obtain validated handoff data. Server personal OAuth routes, consent actions and OAuth
renewal modules import the context and session shapes to pass sign-in, callback and renewal
details consistently.

### Business logic

- An absent member stream carries no saved revision and must fail session validation.
- A consent handoff accepts only the saved account, session and selection details for that
  attempt.

[Context types and handoff validation](src/README.md) · [Technical guide](README.robot.md)
