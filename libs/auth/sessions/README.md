# Browser sessions

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Auth](../README.md) › Browser sessions

**Recognising a signed-in person across requests**

A signed-in person's browser sends a request → **The session cookie is read and validated** → The route checks membership and access

People expect to stay signed in as they move between pages. Each request still needs a valid,
current session, so an expired one cannot keep identifying someone.

## Where it fits

Server routes for assistants, audit, chat and Computers read the session for an incoming
request. They receive the person's session details and use them to identify who is asking
before making their own access checks.

### Business logic

```mermaid
flowchart TD
  decision{"Is the session valid and unexpired?"} -->|Yes| accepted["The route continues to its access checks"]
  decision -->|No| other["The session is not accepted"]
```

- A session identifies a person but does not grant permission for an operation
- A display name is never used to decide access

[Session source](src/README.md) · [Session tests](test/README.md) · [Technical guide](README.robot.md)
