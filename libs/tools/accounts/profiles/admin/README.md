# Profile reviews and account lists

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [Saved tool account profiles](../README.md) › Profile reviews and account lists

**Reviewing saved accounts and administrator blocks**

A profile or account list is requested → **This package checks access and reads the saved records** → The server route receives the permitted details

An administrator can review a member's saved account without using that member's credentials.
Members can also find accounts they have saved, including ones they can no longer use.

## Where it fits

The server's profile routes request one member's profile or the record of an earlier
administrator block. The profile list, personal key and member tools code uses the account list
readers to find a member's saved accounts and servers.

### Business logic

```mermaid
flowchart TD
  decision{"Is the reader a current administrator?"} -->|Yes| accepted["Return the saved profile details"]
  decision -->|No| other["Withhold the private details"]
```

- Only a current administrator can receive another member's saved profile details.
- A member's list includes accounts awaiting verification and profiles that are no longer
  usable.

[Profile and list readers](src/README.md) · [Technical guide](README.robot.md)
