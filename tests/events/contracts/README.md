# Event contract tests

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Event registry tests](../README.md) › Event contract tests

**Checking that shared event definitions stay consistent as domain packages change**

Domain packages define their events and the registry assembles them → **These suites check the assembled bindings, stream names and sample event data** → Maintainers use the results to correct mismatched definitions

Many features record their history through the same set of events. A mismatched name or check
could reject a valid record or let a malformed one into that history.

## Where it fits

A maintainer or an automated test run starts these suites. Each case reports whether a
definition still meets its contract, which shows the maintainer where to look.

### Business logic

- Every event needs a type that the registry recognises
- A tool server's saved ID must match its stream at registration and at later discovery

[Parsing and registry checks](test/README.md) · [Technical guide](README.robot.md)
