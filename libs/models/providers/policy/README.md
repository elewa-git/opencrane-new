# Provider and model availability

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model Provider Operations](../README.md) › Provider and model availability

**Deciding whether a model call may use a provider**

A call names a provider and model → **Saved provider changes and model availability are checked** → The caller uses the result in its decision

An administrator may remove a model while someone is still using it. Without a fresh check, a
new call could use a provider the organisation has already withdrawn.

## Where it fits

Personal chat, memory maintenance and model decision code use this library. They receive
availability or provider details and use them to decide how to handle the request.

### Business logic

```mermaid
flowchart TD
  decision{"Is the chosen model still available?"} -->|Yes| accepted["Continue the remaining call checks"]
  decision -->|No| other["Do not use that model"]
```

- The chosen model must still be enabled for the saved provider.
- Removing and restoring a model still counts as an interruption to a call in progress.

[Provider policy](src/README.md) · [Technical guide](README.robot.md)
