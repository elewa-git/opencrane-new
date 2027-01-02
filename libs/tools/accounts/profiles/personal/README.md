# A member's own account records

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [Saved tool account profiles](../README.md) › A member's own account records

**Checking a saved account or an earlier change to it**

A member asks about their account or an earlier change → **This package matches the request to that member's history** → The server route receives the profile or original record

A member can confirm that a save, key rotation, revocation or account choice was recorded. They
can recover the original receipt without exposing the key.

## Where it fits

The server's profile routes request a member's profile, change receipt or earlier account
choice. The revocation route also reads the member's profile.

### Business logic

```mermaid
flowchart TD
  decision{"Does exactly one event match the change?"} -->|Yes| accepted["Return the original change receipt"]
  decision -->|No| other["Leave the change unconfirmed"]
```

- Every record must belong to the requesting member and the selected profile.
- A record of an earlier account choice grants no current permission.

[Personal record readers](src/README.md) · [Technical guide](README.robot.md)
