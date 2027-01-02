# Memory access and policy tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Memory access and policy tests

**Deciding whether an assistant may use personal Memory tools**

A Memory request arrives with signed context and a time limit → **These tests vary its claims, timing, saved access and installed policy** → A developer reviews which requests and policy changes were accepted or refused

Personal memory needs a reliable match between the request and its signed context. Accepting
altered claims could expose or change the wrong person's memories.

## Where it fits

Changes to Memory checks or tool installation give a developer reason to run this suite. The
assertions identify a broken deadline, claim check, saved access check or policy upgrade.

### Business logic

```mermaid
flowchart TD
  decision{"Is the installed Recall policy untouched?"} -->|Yes| accepted["Upgrade it once"]
  decision -->|No| other["Keep the administrator's choice"]
```

- An administrator's later policy choice survives installation replay and upgrade.
- Installing the personal Memory tools grants nobody access.

[Memory integration tests](test/README.md) · [Technical guide](README.robot.md)
