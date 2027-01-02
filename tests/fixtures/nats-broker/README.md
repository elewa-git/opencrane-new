# Disposable event store for tests

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Disposable event store for tests

**Checking event handling against a real but temporary NATS server**

A test or local check asks for an event store → **The fixture starts an isolated server and supplies helpers for events, connections and time** → The caller exercises its own code and checks the result

Developers need to see how their code treats saved events before users depend on it. Separate
histories stop one test's events from distorting another test's result.

## Where it fits

Integration tests and local infrastructure checks, such as the wake latency script, request a
temporary store. They use the returned test server to save events and observe how the code
under test responds.

### Business logic

```mermaid
flowchart TD
  decision{"Is stream creation disabled?"} -->|Yes| accepted["Server returned without the stream"]
  decision -->|No| other["Events stream created first"]
```

- Each concurrent fixture keeps its own files and event history, even when credentials are
  reused
- A refused append fails the calling test

[Event store fixture and its checks](test/README.md) · [Technical guide](README.robot.md)
