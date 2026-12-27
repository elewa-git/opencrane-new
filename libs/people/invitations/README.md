# Member invitations

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [People and access](../README.md) › Member invitations

**Bringing a new colleague into an installation**

An administrator invites a colleague → **The library checks the invitation and matches it to the colleague's sign-in** → The saved membership identifies the colleague in later account lookups

Colleagues need a dependable way to join with the right account. Checking the invited address
and sign-in stops a different person from using the invitation.

## Where it fits

Server invitation and membership routes call this library when someone issues, checks or
accepts an invitation. They receive the invitation, its progress or the join result and use it
to answer the request.

### Business logic

```mermaid
flowchart TD
  decision{"Invitation and sign-in valid?"} -->|Yes| accepted["Membership is accepted"]
  decision -->|No| other["Join request is refused"]
```

- An invitation lasts seven days and can be renewed only for the same pending email address
- Joining requires the invited address and a recent verified sign-in

[Invitation source](src/README.md) · [Technical guide](README.robot.md)
