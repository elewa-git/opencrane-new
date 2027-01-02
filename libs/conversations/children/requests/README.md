# Side conversation requests and activation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Side conversations](../README.md) › Side conversation requests and activation

**Previewing, recording, provisioning and activating a new side conversation from a parent message**

A member proposes a side chat on their message → **Request, creation, first input, activation and root checks run** → The activated side conversation is ready for turns

Launching a side conversation touches message ownership, audience access, computer state and
payer allowances that can shift mid-flight. Checking each stage against the saved history
prevents unauthorised sharing, duplicate starts and conflicting retries.

## Where it fits

Server chat child routes, routine preparation, computer lifecycle startup and recovery runners
call these functions to preview a request, advance start stages, allocate the root allowance or
record a start failure. Returned previews, saved stage events and typed refusals tell callers
whether to proceed, wait for retry or stop.

### Business logic

```mermaid
flowchart TD
  decision{"Has activation already been saved?"} -->|Yes| accepted["Return the active event and refuse failure writes"]
  decision -->|No| other["Advance remaining start stages or record a failure"]
```

- Only the author of the parent human message may start a side conversation, and the assistant,
  paying group and every proposed member must pass access checks.
- Refusals withhold which parent record was missing, and closures in conversation or
  participation history halt progress.
- A side conversation cannot request maintenance work, and its restricted thread must be
  server-prepared and unused by another request.
- Once activation is saved, later failure records are refused, and recording a start failure
  grants no permission to restart.

[Request stages, failures and root allowance](src/README.md) · [Technical guide](README.robot.md)
