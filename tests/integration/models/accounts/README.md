# Company account choices

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Company account choices

**Letting a member use a verified company account for a connected tool**

An administrator opts a registered company connection in → **These tests examine opt-in, saved account checks, member selection and staging locks** → Developers review any scenario that breaks the expected account boundary

Choosing a shared account decides whose identity a tool will use. A stale opt-in or mistaken
selection could send a member's work through an account the company had withdrawn.

## Where it fits

The test runner invokes this suite for a developer changing company connections. Scenario
results show whether opt-in, selection and custody checks still agree.

### Business logic

- Company opt-in records an administrator's decision and grants no access by itself.
- Registering a connection again invalidates its earlier opt-in, even if the connection id is
  reused.

[Company account tests](test/README.md) · [Technical guide](README.robot.md)
