# Member and group access

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [People and access](../README.md) › Member and group access

**Deciding whether a person may use the silo, charge work to a group or rely on access to a shared chat**

A person asks to read, change or pay for something → **Saved membership is compared with the permissions currently applied** → The caller continues, refuses or asks the person to wait

Someone who has left a silo or group should not keep reading its data or spending its budget.
Checking both the saved record and the applied permission catches a removal that has reached
only one of them.

## Where it fits

Server routes for assistants, chat and computers use the member check before they read or
write. They receive the confirmed membership or a refusal, which decides whether the request
goes ahead.

### Business logic

```mermaid
flowchart TD
  decision{"Are role and permission both confirmed?"} -->|Yes| accepted["Continue the request"]
  decision -->|No| other["Refuse access"]
```

- A member needs both a matching saved role and the current permission.
- Charging work to a group requires current membership of the silo and of that group.
- An invitation alone does not give access to a paying group.
- Shared chat access depends on an explicit invitation or an original join in the parent chat.

[Access check sources](src/README.md) · [Technical guide](README.robot.md)
