# Personal tool call preparation types

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool credentials](../README.md) › Personal tool call preparation types

**Preparing a tool call that uses a member's own connected account**

A member's assistant asks to use a personal tool → **These types describe the request and what the caller needs to prepare it** → Models uses the types in its own code to prepare and dispatch the call

A personal tool call acts through one member's own account, so the account, the requester and
the recorded consent need to stay linked. A shared description helps maintainers keep that link
intact from the request through to dispatch.

## Where it fits

The personal tool dispatch code in Models imports these types. They give it a common shape for
the request, the preparation and the dispatch, which its own runtime code then fills in and
uses.

### Business logic

- A personal connection is chosen for the authenticated requester and the assistant covered by
  that member's recorded consent.

[Preparation types](src/README.md) · [Technical guide](README.robot.md)
