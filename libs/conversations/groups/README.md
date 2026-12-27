# Groups and participants

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Groups and participants

**Choosing a group and managing who takes part in a chat**

A member looks for a group or opens the participant list → **This package checks saved membership and the requested change** → The chat uses the reviewed group or updated participant list

Membership can change while someone is setting up a group chat. Asking for another review keeps
them from starting it with a list of people they have not seen.

## Where it fits

The server's chat routes use these functions for group choices and participant changes. Desktop
takeover also checks a saved group join before allowing control.

### Business logic

```mermaid
flowchart TD
  decision{"Has the group changed since review?"} -->|Yes| accepted["Ask for another review"]
  decision -->|No| other["Continue with the reviewed group"]
```

- A member may leave, but only the creator may change other people's participation.
- Inviting someone to a side chat requires agreement to share its earlier messages.
- Invitations are limited to group and shared side conversations.

[Groups source](src/README.md) · [Technical guide](README.robot.md)
